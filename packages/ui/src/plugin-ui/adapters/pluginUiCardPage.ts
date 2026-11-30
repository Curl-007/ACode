// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；MCP App 卡片页（上游 plugin-ui/adapters/pluginUiManagedPage.ts
// 的最小面，spec: docs/upstream-v4-feature-parity-2026-11-23.md §9.1）。
//
// 与 Gen UI 页共用同一份沙箱承载面（plugin-ui/adapters/pluginUiPagePlane）与页面 owner 注册表，
// 区别只在内容来源与协议：这里按工具行声明取 `ui://` 资源 HTML，握手后投喂 tool-input/tool-result。
// 页面发起的 tools/call、resources/*、openLink 一律拒绝——宿主面首版不代理插件 server 调用，
// 页面据此降级为只读展示（工具回调面随 pluginUiBridge 后续批）。
import { AppBridge } from "@modelcontextprotocol/ext-apps/app-bridge";
import type { McpUiHostContext } from "@modelcontextprotocol/ext-apps/app-bridge";
import type { IGenUiService } from "@acode/services";
import type { PluginSandboxHandle, PluginSandboxPlatformPort } from "@acode/shared/mcp-apps";
import { createPluginUiMessagePortTransport } from "@/plugin-ui/hostPrimitives.js";
import { sandboxPages, type SandboxPageOwner } from "@/plugin-ui/adapters/sandboxPageOwners.js";
import { createPluginUiPagePlane } from "@/plugin-ui/adapters/pluginUiPagePlane.js";
import { logger } from "@/logger.js";

export interface McpAppCardTarget {
  /** 页面 owner 键：同一工具调用 + 资源只保留一个活页面。 */
  key: string;
  task: string;
  workspacePath: string;
  workspaceIdentity?: string;
  sessionId: string;
  serverName: string;
  resourceUri: string;
  /** 卡片高度上限（宿主上限）。 */
  maxHeight?: number;
}

export interface McpAppCardSnapshot {
  phase: "loading" | "ready" | "error";
  height: number;
  error?: string;
}

export interface McpAppCardPage extends SandboxPageOwner {
  dispose(): Promise<void>;
  subscribe(listener: () => void): () => void;
  getSnapshot(): McpAppCardSnapshot;
  bind(node: HTMLElement, visible?: boolean): () => void;
  /** 工具入参 / 结果到达时投喂给页面（页面握手完成后才发）。 */
  feed(input: { arguments?: Record<string, unknown> }): void;
  feedResult(result: Parameters<AppBridge["sendToolResult"]>[0]): void;
}

export interface McpAppCardPageInput {
  target: McpAppCardTarget;
  state: IGenUiService;
  platform: PluginSandboxPlatformPort;
  openExternal(url: string): void | Promise<void>;
  /** 读取 `ui://` 资源 HTML（宿主经 v4 mcp/readResource）；空串表示资源不可用。 */
  readResource(input: { serverName: string; uri: string }): Promise<string>;
  onVisibility?(visible: boolean): void;
  onSettled?(): void;
}

const HANDSHAKE_TIMEOUT_MS = 15_000;
const EMPTY_SNAPSHOT: McpAppCardSnapshot = { phase: "loading", height: 240 };

/**
 * MCP App 卡片页：取资源 HTML → 登记沙箱 → 挂承载面 → 握手 → 投喂工具入参与结果。
 * 资源读取失败、握手超时、页面崩溃都落 error 态；卡片只显示错误与重试，不伪造内容。
 */
export function createMcpAppCardPage(input: McpAppCardPageInput): McpAppCardPage {
  const { target, platform } = input;
  const listeners = new Set<() => void>();
  let snapshot: McpAppCardSnapshot = { ...EMPTY_SNAPSHOT };
  let disposed = false;
  let handle: PluginSandboxHandle | null = null;
  let bridge: AppBridge | null = null;
  let handshake: ReturnType<typeof setTimeout> | undefined;
  let offPorts: (() => void) | undefined;
  let ready = false;
  let pendingInput: { arguments?: Record<string, unknown> } | undefined;
  let pendingResult: Parameters<McpAppCardPage["feedResult"]>[0] | undefined;

  const update = (next: Partial<McpAppCardSnapshot>) => {
    if (disposed) return;
    snapshot = { ...snapshot, ...next };
    for (const listener of listeners) listener();
  };
  const fail = (error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    logger.lifecycle.warn("[plugin-ui] MCP App card failed", { key: target.key, message });
    update({ phase: "error", error: message });
  };

  const plane = createPluginUiPagePlane({
    onVisibility: (visible) => input.onVisibility?.(visible),
    onCrash: () => fail(new Error("MCP App page stopped")),
  });

  const context: McpUiHostContext = {
    displayMode: "inline",
    theme:
      typeof document !== "undefined" && document.documentElement.classList.contains("dark")
        ? "dark"
        : "light",
    locale: typeof navigator !== "undefined" ? navigator.language : "en-US",
    availableDisplayModes: ["inline"],
    containerDimensions: { width: 0, maxHeight: input.target.maxHeight ?? 1200 },
    safeAreaInsets: { top: 0, right: 0, bottom: 0, left: 0 },
    platform: "desktop",
    userAgent: "acode",
    deviceCapabilities: { hover: true, touch: false },
  };

  const deliver = () => {
    if (!bridge || !ready) return;
    if (pendingInput) {
      bridge.sendToolInput(pendingInput).catch(fail);
      pendingInput = undefined;
    }
    if (pendingResult) {
      bridge.sendToolResult(pendingResult).catch(fail);
      pendingResult = undefined;
    }
  };

  const onPorts = platform.onPorts((event) => {
    if (disposed || event.sandboxId !== handle?.sandboxId || event.initId !== handle.initId) return;
    void bridge?.close();
    const active = new AppBridge(
      null,
      { name: "acode-plugin-ui", version: "1" },
      // 宿主面首版：只声明外链与日志；tools/resources/sampling 不声明，页面按能力降级。
      { openLinks: {}, logging: {} },
      { hostContext: { ...context } },
    );
    bridge = active;
    active.onerror = fail;
    active.oninitialized = () => {
      clearTimeout(handshake);
      ready = true;
      update({ phase: "ready" });
      deliver();
    };
    active.onsizechange = ({ height }) => {
      if (typeof height === "number" && Number.isFinite(height)) {
        update({ height: Math.max(0, Math.min(10_000, Math.ceil(height))) });
      }
    };
    active.onopenlink = async ({ url }) => {
      if (disposed) throw new Error("MCP App page was closed");
      const link = new URL(url);
      if (link.protocol !== "https:" && link.protocol !== "http:") {
        throw new Error("External links require an absolute HTTP(S) URL");
      }
      if (!(await platform.consumeUserGesture(handle!.sandboxId))) {
        throw new Error("External links require a user gesture");
      }
      await input.openExternal(link.href);
      return {};
    };
    clearTimeout(handshake);
    handshake = setTimeout(() => fail(new Error("MCP App handshake timed out")), HANDSHAKE_TIMEOUT_MS);
    void active.connect(createPluginUiMessagePortTransport(event.port)).catch(fail);
  });

  const preparation = (async () => {
    const html = await input.readResource({
      serverName: target.serverName,
      uri: target.resourceUri,
    });
    if (disposed) return;
    if (!html.trim()) throw new Error("MCP App resource is unavailable");
    const prepared = await input.state.prepareSandbox({
      workspacePath: target.workspacePath,
      ...(target.workspaceIdentity ? { workspaceIdentity: target.workspaceIdentity } : {}),
      sessionId: target.sessionId,
      path: target.resourceUri,
      html,
      instanceKey: target.key,
      ownerWebContentsId: await platform.getOwnerWebContentsId(),
    });
    if (disposed) {
      await platform.disposeSandbox(prepared.sandboxId, prepared.initId);
      return;
    }
    handle = prepared;
    offPorts = onPorts;
    plane.mount(prepared);
  })()
    .catch(fail)
    .finally(() => input.onSettled?.());

  const page: McpAppCardPage = {
    kind: "mcp",
    key: target.key,
    task: target.task,
    visible: false,
    busy: () => snapshot.phase === "loading",
    running: () => snapshot.phase === "loading",
    suspend: () => undefined,
    destroy: () => void page.dispose(),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => snapshot,
    bind(node, visible = true) {
      const release = plane.bind({ node, kind: "flow" });
      page.visible = visible;
      return release;
    },
    feed(next) {
      pendingInput = next;
      deliver();
    },
    feedResult(result) {
      pendingResult = result;
      deliver();
    },
    async dispose() {
      disposed = true;
      clearTimeout(handshake);
      offPorts?.();
      plane.prepareUnmount();
      await bridge?.close();
      await preparation;
      listeners.clear();
      try {
        if (handle) await platform.disposeSandbox(handle.sandboxId, handle.initId);
      } finally {
        plane.dispose();
      }
    },
  };
  return page;
}

/** 页面 owner 注册表的入口：同一键复用同一个 owner（卡片重挂不重建沙箱）。 */
export async function acquireMcpAppCardPage(input: McpAppCardPageInput): Promise<McpAppCardPage> {
  const existing = sandboxPages.get(input.target.key);
  if (existing?.kind === "mcp") return existing as McpAppCardPage;
  const page = createMcpAppCardPage(input);
  await sandboxPages.add(page);
  return page;
}
