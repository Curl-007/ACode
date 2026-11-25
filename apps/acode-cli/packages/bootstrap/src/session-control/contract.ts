// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename（@acode/*）。
import type { AppSessionControl, AppSessionTrustedContext } from "@acode/session-control/contracts";
import type { ACodeProtocolAgentServerContext } from "../acode-protocol-v4/server-types.js";

export interface AppSessionControlBindingOptions {
  requestClient: ACodeProtocolAgentServerContext["requestClient"];
  sessionId: string;
  workspacePath: string;
  workspaceIdentity?: string;
  sourceServerId?: string;
}
export interface AppSessionControlBinding {
  kind: "app";
  control: AppSessionControl;
  /** 模型工具是会话类调用方：上下文总带根会话。 */
  context(): AppSessionTrustedContext;
}
