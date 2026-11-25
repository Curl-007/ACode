// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename; 线协议收进 @acode/shared/app-control/navigation，
// 本文件只保留 Electron 侧接线（窗口 surface / IPC / host 绑定）。
import {
  APP_NAVIGATION_CHANNEL,
  appNavigationHostMessageSchema,
  appNavigationRendererIpcSchema,
  type AppNavigationRendererMessage,
  type AppNavigationResult,
  type AppNavigationResultMessage,
  type AppNavigationTarget,
} from "@acode/shared/app-control/navigation";
import type { BrowserWindow, UtilityProcess } from "electron";
import type { PlatformIpcRegistry } from "./platformIpcRegistry.js";

/** 一次导航请求的等待者：只持有回传通道，不持有 session/项目/命令状态。 */
export interface AppNavigationSource {
  reply(message: AppNavigationResultMessage): void;
}

export interface AppNavigationOpenMessage {
  type: "app-navigation-open";
  requestId: string;
  uiTarget?: string;
  target: AppNavigationTarget;
}

/**
 * 单个 BrowserWindow 生命周期内的在途导航关联。
 * 不持有 session、项目或已接纳命令状态；窗口/renderer 换代即整体失效。
 */
export interface AppControlNavigationWindow {
  register(generation: string): void;
  unregister(generation: string): void;
  open(source: AppNavigationSource, message: AppNavigationOpenMessage): void;
  cancel(source: AppNavigationSource, requestId: string): void;
  complete(message: {
    requestId: string;
    generation: string;
    result: AppNavigationResult;
  }): void;
  detach(source: AppNavigationSource): void;
  invalidate(): void;
  dispose(): void;
}

export function createAppControlNavigationWindow(deps: {
  uiTarget: string;
  send(message: AppNavigationRendererMessage): void;
}): AppControlNavigationWindow {
  let generation: string | undefined;
  let disposed = false;
  const pending = new Map<string, { source: AppNavigationSource; generation: string }>();
  const finish = (requestId: string, result: AppNavigationResult, cancel = false) => {
    const entry = pending.get(requestId);
    if (!entry) return;
    pending.delete(requestId);
    if (cancel) {
      try {
        deps.send({ type: "cancel", requestId, generation: entry.generation });
      } catch {
        // renderer 已销毁时只能结束 Host 等待。
      }
    }
    try {
      entry.source.reply({
        type: "app-navigation-result",
        requestId,
        result: result.status === "opened" ? { status: "opened", uiTarget: deps.uiTarget } : result,
      });
    } catch {
      // Host 已退出，不再保留无法交付的等待者。
    }
  };
  const invalidate = (reason: string) => {
    generation = undefined;
    // Map 迭代器允许在遍历中删除当前项，不必先复制键集合。
    for (const requestId of pending.keys())
      finish(requestId, { status: "unavailable", reason }, true);
  };
  return {
    register(next) {
      if (disposed || generation === next) return;
      invalidate("renderer-replaced");
      generation = next;
    },
    unregister(current) {
      if (generation === current) invalidate("renderer-unavailable");
    },
    open(source, message) {
      const reject = (reason: string) =>
        source.reply({
          type: "app-navigation-result",
          requestId: message.requestId,
          result: { status: "unavailable", reason },
        });
      if (message.uiTarget && message.uiTarget !== deps.uiTarget) {
        reject("ui-target-unavailable");
        return;
      }
      if (disposed || !generation) {
        reject("renderer-unavailable");
        return;
      }
      if (pending.has(message.requestId)) {
        reject("duplicate-request");
        return;
      }
      pending.set(message.requestId, { source, generation });
      try {
        deps.send({
          type: "open",
          requestId: message.requestId,
          generation,
          target: message.target,
        });
      } catch {
        finish(message.requestId, { status: "unavailable", reason: "renderer-unavailable" });
      }
    },
    cancel(source, requestId) {
      if (pending.get(requestId)?.source === source)
        finish(requestId, { status: "unavailable", reason: "cancelled" }, true);
    },
    complete(message) {
      const entry = pending.get(message.requestId);
      // 旧 renderer 即使重用了同一 requestId，也不能为新 generation 提交回执。
      if (!entry || entry.generation !== message.generation || generation !== message.generation)
        return;
      finish(message.requestId, message.result);
    },
    detach(source) {
      for (const [requestId, entry] of pending) {
        if (entry.source === source)
          finish(requestId, { status: "unavailable", reason: "host-unavailable" }, true);
      }
    },
    invalidate() {
      invalidate("renderer-unavailable");
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      invalidate("window-closed");
    },
  };
}

// ── 窗口 surface 注册表（同一窗口只创建一次，reload 只失效 generation） ──────

const surfaces = new WeakMap<BrowserWindow, AppControlNavigationWindow>();

function windowSurface(win: BrowserWindow): AppControlNavigationWindow {
  const current = surfaces.get(win);
  if (current) return current;
  const surface = createAppControlNavigationWindow({
    uiTarget: `window:${win.id}`,
    send: (message) => {
      if (win.isDestroyed() || win.webContents.isDestroyed()) throw new Error("window-closed");
      win.webContents.send(APP_NAVIGATION_CHANNEL, message);
    },
  });
  surfaces.set(win, surface);
  // 同一窗口只创建一次 surface 与监听器。reload 只失效 renderer generation，不替换 owner。
  const invalidate = () => surface.invalidate();
  win.webContents.on("render-process-gone", invalidate);
  // 以主框架导航提交为准，不用 did-start-navigation：Electron 对被 will-navigate 拦截的
  // 导航（主窗口导航守卫，如点击外链）仍先发 did-start-navigation，页面却没有替换，
  // 当前 renderer 不会重新登记，之后的 App 控制导航会一直返回 renderer-unavailable。
  win.webContents.on("did-navigate", invalidate);
  win.once("closed", () => {
    surface.dispose();
    surfaces.delete(win);
  });
  return surface;
}

/**
 * IPC sender 决定窗口，payload 不接受自报 windowId；手机没有这条 Electron 通道。
 * 注册过 platformIpcRegistry 工厂（specs/ipc-registration-factory.md）：sender 门控 =
 * "app-renderer"（受信顶层帧 + 窗口身份解析），载荷按 shared 导航 schema 校验。
 */
export function registerAppControlNavigationIpc(
  registry: Pick<PlatformIpcRegistry, "on">,
): void {
  registry.on(APP_NAVIGATION_CHANNEL, {
    sender: "app-renderer",
    validate: appNavigationRendererIpcSchema,
    handler: ({ window }, message) => {
      if (!window) return;
      const surface = windowSurface(window);
      if (message.type === "register") surface.register(message.generation);
      else if (message.type === "unregister") surface.unregister(message.generation);
      else surface.complete(message);
    },
  });
}

/** 缺省使用可信 Host→window 绑定；显式目标只从 Main 当前窗口注册表解析。 */
export function bindAppControlNavigationHost(
  win: BrowserWindow,
  host: UtilityProcess,
  findWindow: (id: number) => BrowserWindow | null = (id) => (id === win.id ? win : null),
): () => void {
  const pending = new Map<string, AppControlNavigationWindow>();
  const source: AppNavigationSource = {
    reply: (message) => {
      pending.delete(message.requestId);
      host.postMessage(message);
    },
  };
  const receive = (payload: unknown) => {
    const parsed = appNavigationHostMessageSchema.safeParse(payload);
    if (!parsed.success) return;
    const message = parsed.data;
    if (message.type === "app-navigation-cancel") {
      pending.get(message.requestId)?.cancel(source, message.requestId);
      return;
    }
    const explicit = message.uiTarget?.match(/^window:([1-9][0-9]*)$/u);
    const target = message.uiTarget ? (explicit ? findWindow(Number(explicit[1])) : null) : win;
    if (!target || target.isDestroyed()) {
      source.reply({
        type: "app-navigation-result",
        requestId: message.requestId,
        result: { status: "unavailable", reason: "ui-target-unavailable" },
      });
      return;
    }
    const surface = windowSurface(target);
    pending.set(message.requestId, surface);
    surface.open(source, message);
  };
  host.on("message", receive);
  return () => {
    host.removeListener("message", receive);
    for (const surface of new Set(pending.values())) surface.detach(source);
    pending.clear();
  };
}
