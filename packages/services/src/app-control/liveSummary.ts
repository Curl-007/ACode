// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: 从 observation.ts 拆出只读实时摘要（400 行门）。
import type { AppSessionRef } from "@acode/session-control/contracts";
import { acodeProtocolErrorCodes, acodeTurnStartedEventPayloadSchema } from "@acode/shared";
import {
  ACODE_AGENT_RUNTIME_UNAVAILABLE_CODE,
  type IACodeAgentService,
} from "#src/acode-agent/acodeAgent.js";

/** 只读已活跃 session；缺 runtime 是明确未知，不订阅/恢复历史。 */
export async function readAppLiveSummary(
  agent: IACodeAgentService,
  session: AppSessionRef,
): Promise<
  { status: "unknown" | "idle" | "running" | "needs_attention"; executionId?: string } | undefined
> {
  const target = {
    workspacePath: session.workspacePath,
    workspaceIdentity: session.workspaceIdentity,
    sessionId: session.sessionId,
    runtimePolicy: "existing-only" as const,
  };
  try {
    const snapshot = await agent.readSession({
      ...target,
      messageLimit: 1,
    });
    const turnId = snapshot.runtime.activeTurnId;
    const status =
      snapshot.projection.pendingPermissions.length > 0 ||
      snapshot.runtime.pendingRequestIds?.length > 0 ||
      snapshot.projection.status === "waiting"
        ? ("needs_attention" as const)
        : turnId || snapshot.projection.status === "running"
          ? ("running" as const)
          : snapshot.projection.status === "idle" || snapshot.projection.status === "completed"
            ? ("idle" as const)
            : ("unknown" as const);
    if (!turnId) return { status };
    // 旧事件接口只支持 tail limit，不能把 afterSeq 当成向前分页。逐级扩大有界窗口，
    // 长轮超过保留窗口时保持无 executionId，禁止把 turnId/lease runId 充当停止凭据。
    for (const limit of [200, 1_000, 5_000]) {
      const events = await agent.readSessionEvents({ ...target, limit });
      const started = events.findLast(
        (event) =>
          event.sessionId === session.sessionId &&
          event.turnId === turnId &&
          event.type === "turn.started",
      );
      const payload = started
        ? acodeTurnStartedEventPayloadSchema.safeParse(started.payload)
        : undefined;
      if (payload?.success && payload.data.foregroundExecutionId)
        return { status, executionId: payload.data.foregroundExecutionId };
      if (events.length < limit) break;
    }
    return { status };
  } catch (error) {
    const code = (error as { code?: unknown })?.code;
    if (
      code === ACODE_AGENT_RUNTIME_UNAVAILABLE_CODE ||
      code === acodeProtocolErrorCodes.sessionUnavailable
    )
      return undefined;
    throw error;
  }
}
