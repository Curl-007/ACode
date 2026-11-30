// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；MCP App 卡片的 React 入口（上游 plugin-ui/adapters/usePluginUiToolCallModel
// 的最小面，spec: docs/upstream-v4-feature-parity-2026-11-23.md §9.1）。
//
// 只接「工具声明了 ui:// 资源」的 MCP 工具行：读 display.ui → 取资源 HTML → 承载页面 → 投喂入参与结果。
// 页面回调（tools/call、resources/*、updateModelContext）宿主面首版不代理，能力也不声明，
// 页面据此降级为只读展示；插件 UI 桥（pluginUiBridgeService）落地后再开回调面。
import { useEffect, useState, useSyncExternalStore } from "react";
import type { McpToolDisplayUi } from "@acode/shared/mcp-apps";
import { useOptionalPlatform } from "@/hooks/usePlatform.js";
import {
  useOptionalBaseWorkspaceServices,
  useWorkspaceServicesResolution,
} from "@/hooks/useWorkspaceServices.js";
import { logger } from "@/logger.js";
import {
  acquireMcpAppCardPage,
  type McpAppCardPage,
  type McpAppCardSnapshot,
} from "@/plugin-ui/adapters/pluginUiCardPage.js";
import { parseJsonText } from "@/plugin-ui/domain/readPluginUiPresentation.js";

export interface McpAppCardModel {
  pageKey: string;
  snapshot: McpAppCardSnapshot;
  bind(node: HTMLElement): () => void;
}

/**
 * 一个工具行的 MCP App 卡片模型。没有平台沙箱端口（Web）、没有 Gen UI 服务或没有会话时返回 null，
 * 调用方回退普通 MCP 卡片。页面 owner 按「会话 + server + 资源」键控，重挂不重建。
 */
export function useMcpAppCard(input: {
  presentation: (McpToolDisplayUi & { serverName: string }) | null;
  toolCallId: string;
  sessionId: string | null | undefined;
  workspacePath: string;
  workspaceIdentity?: string;
  toolInput?: unknown;
  toolOutput?: unknown;
}): McpAppCardModel | null {
  const platformService = useOptionalPlatform();
  const platform = platformService?.pluginSandbox;
  const services = useOptionalBaseWorkspaceServices();
  const resolution = useWorkspaceServicesResolution(
    input.workspacePath,
    undefined,
    input.workspaceIdentity,
  );
  const state = services?.genUiService;
  const files = resolution.services.genUiService;
  const [page, setPage] = useState<{ key: string; page: McpAppCardPage | null }>({
    key: "",
    page: null,
  });
  const presentation = input.presentation;
  const key =
    input.sessionId && state && presentation
      ? JSON.stringify([
          input.workspaceIdentity?.trim() || input.workspacePath,
          input.sessionId,
          presentation.serverName,
          presentation.resourceUri,
        ])
      : "";
  const agentService = services?.acodeAgentService;

  useEffect(() => {
    if (!platformService || !platform || !state || !files || !agentService || !key) {
      setPage({ key, page: null });
      return;
    }
    if (!presentation) return;
    let cancelled = false;
    void acquireMcpAppCardPage({
      target: {
        key,
        task: input.sessionId!,
        workspacePath: input.workspacePath,
        ...(input.workspaceIdentity ? { workspaceIdentity: input.workspaceIdentity } : {}),
        sessionId: input.sessionId!,
        serverName: presentation.serverName,
        resourceUri: presentation.resourceUri,
      },
      state,
      platform,
      openExternal: (url) => platformService.openExternal(url),
      readResource: async ({ serverName, uri }) => {
        const result = await agentService.readMcpAppResource({
          workspacePath: input.workspacePath,
          ...(input.workspaceIdentity ? { workspaceIdentity: input.workspaceIdentity } : {}),
          sessionId: input.sessionId!,
          serverName,
          uri,
        });
        const first = result.contents[0];
        return typeof first?.text === "string" ? first.text : "";
      },
    }).then(
      (owner) => {
        if (!cancelled) setPage({ key, page: owner });
      },
      (error: unknown) => {
        logger.lifecycle.warn("[plugin-ui] MCP App card acquire failed", {
          message: error instanceof Error ? error.message : String(error),
        });
        if (!cancelled) setPage({ key, page: null });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [
    agentService,
    files,
    input.sessionId,
    input.workspaceIdentity,
    input.workspacePath,
    key,
    platform,
    platformService,
    presentation,
    state,
  ]);

  const active = page.key === key ? page.page : null;
  // 工具入参 / 结果到达时投喂；display.ui 里持久化的是 JSON 文本，恢复成对象再发。
  const toolInput = input.toolInput;
  const toolOutput = input.toolOutput;
  useEffect(() => {
    if (!active) return;
    if (toolInput && typeof toolInput === "object" && !Array.isArray(toolInput)) {
      active.feed({ arguments: toolInput as Record<string, unknown> });
    }
  }, [active, toolInput]);
  useEffect(() => {
    if (!active || !presentation) return;
    const structured = parseJsonText(presentation.structuredContent);
    const meta = parseJsonText(presentation.widgetMeta);
    const rawContent = parseJsonText(presentation.content);
    const content = Array.isArray(rawContent)
      ? (rawContent.filter(
          (block): block is Record<string, unknown> => typeof block === "object" && block !== null,
        ) as Array<Record<string, unknown>>)
      : typeof toolOutput === "string"
        ? [{ type: "text", text: toolOutput }]
        : [];
    // SDK 的 tool-result 载荷要求 content 数组；没有内容块时给空数组（页面按 structuredContent 渲染）。
    active.feedResult({
      content: content as never,
      ...(structured !== undefined ? { structuredContent: structured } : {}),
      ...(presentation.isError ? { isError: true } : {}),
      ...(meta && typeof meta === "object" && !Array.isArray(meta)
        ? { _meta: meta as Record<string, unknown> }
        : {}),
    });
  }, [active, presentation, toolOutput]);

  const snapshot = useSyncExternalStore(
    active ? active.subscribe.bind(active) : () => () => undefined,
    active ? active.getSnapshot : () => EMPTY_CARD_SNAPSHOT,
    () => EMPTY_CARD_SNAPSHOT,
  );
  const bind = (node: HTMLElement) => active?.bind(node, true) ?? (() => undefined);
  return active ? { pageKey: key, snapshot, bind } : null;
}

const EMPTY_CARD_SNAPSHOT: McpAppCardSnapshot = { phase: "loading", height: 240 };
