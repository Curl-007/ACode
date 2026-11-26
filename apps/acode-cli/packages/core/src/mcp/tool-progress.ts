// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: 从上游 core/src/mcp/index.ts 内联函数拆成独立模块（400 行门禁），
// 改用本仓 ToolExecutionContext 类型；语义逐字保留。
//
// MCP 进度通知 → ToolCallProgress 事件（spec: apps/acode-cli/specs/mcp-tool-progress.md）。
// 纯铸造：不读时钟以外的事实、不改工具状态；进度事件只喂 UI 的进度条与超时重置。
import {
  SessionEventType,
  createEventId,
  type McpToolProgressNotification,
  type SessionEvent,
  type ToolCallProgressPayload,
} from "@acode/contracts";
import type { ToolExecutionContext } from "../tool/types.js";

/**
 * 把一条 MCP 进度通知包成 `ToolCallProgress` 事件。
 *
 * `total` / `message` 只在服务端给了才带：缺 `total` 时 UI 画不确定态，
 * 补一个假的 0 会让进度条显示成「0%」而不是「进行中」。
 */
export function createMcpProgressEvent(
  context: Pick<
    ToolExecutionContext,
    "toolCallId" | "sessionId" | "turnId" | "traceId"
  >,
  toolName: string,
  startedAt: number,
  progress: McpToolProgressNotification,
): SessionEvent {
  const payload: ToolCallProgressPayload = {
    toolCallId: context.toolCallId as ToolCallProgressPayload["toolCallId"],
    toolName,
    elapsedMs: Math.max(0, Date.now() - startedAt),
    progress: progress.progress,
    ...(progress.total !== undefined ? { total: progress.total } : {}),
    ...(progress.message !== undefined ? { message: progress.message } : {}),
  };
  return {
    id: createEventId() as SessionEvent["id"],
    sessionId: context.sessionId,
    turnId: context.turnId,
    type: SessionEventType.ToolCallProgress,
    timestamp: new Date(),
    traceId: context.traceId,
    sequenceNumber: 0,
    payload,
  };
}
