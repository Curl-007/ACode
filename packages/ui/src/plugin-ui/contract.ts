// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；B5-b 插件 UI 宿主契约（本批只带 Gen UI 需要的最小面）。
import type { ConversationInputSource } from "@acode/shared/acode-protocol-v4";

/** 卡片高度上下限（规范 containerDimensions.maxHeight）。 */
export const PLUGIN_UI_CARD_MIN_HEIGHT_PX = 80;
export const PLUGIN_UI_CARD_MAX_HEIGHT_PX = 1200;

/** 沙箱页面的承载位置：正文流内、内联卡片、侧栏面板。 */
export interface SandboxPagePlacement {
  node: HTMLElement;
  kind: "flow" | "inline" | "sidebar";
  container?: HTMLElement;
  layer?: number;
}

export interface PluginUiSessionScope {
  workspacePath: string;
  workspaceIdentity?: string;
  remoteSessionId?: string | null;
  sessionId: string;
}

/** SessionPane 登记给插件 UI 的会话动作。只有发送后续消息。 */
export interface PluginUiSessionActions {
  sendFollowUp(input: {
    prompt: string;
    source: ConversationInputSource;
  }): Promise<void>;
}

export function buildPluginUiSessionKey(target: PluginUiSessionScope): string {
  return JSON.stringify([
    // 身份 key 统一为 workspaceIdentity?.trim() || workspacePath（AGENTS.md Workspace Identity）。
    target.workspaceIdentity?.trim() || target.workspacePath,
    target.sessionId,
  ]);
}
