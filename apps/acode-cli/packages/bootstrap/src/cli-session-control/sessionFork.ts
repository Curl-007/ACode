// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: 从 module.ts 拆出 stable fork（400 行门）；沿用 ACode 原子 fork 端口。
import { createSessionId, SessionEventType, type TurnCompletePayload } from "@acode/contracts";
import type {
  AccessGrant,
  CliScope,
  CliSessionRef,
  CliTrustedContext,
  ForkSessionResult,
} from "@acode/session-control/contracts";
import { SessionControlError } from "@acode/session-control/contracts";
import { resolveStableForkTargetFromTranscript } from "../acode-protocol-v4/stable-fork-target.js";
import { commandId, type CliSessionControlOwner } from "./owner.js";

interface ForkInput {
  requestId: string;
  session: CliSessionRef;
  atMessage: string;
}

export async function forkCliSession(
  host: CliSessionControlOwner,
  ctx: CliTrustedContext,
  input: ForkInput,
  grant: AccessGrant<CliScope>,
): Promise<ForkSessionResult<CliSessionRef>> {
  const rejected = (reason: string) =>
    ({ requestId: input.requestId, status: "rejected", reason }) as const;
  const source = host.writable(input.session);
  const leaseId = commandId(ctx, input.requestId);
  const lease = source.app.runtime.acquireForegroundPromotionLease({
    leaseId,
    mode: "idle-only",
    promotedInputId: leaseId,
  });
  if (lease.kind !== "acquired")
    return rejected("Fork requires an idle owner to validate independent permissions");
  try {
    const stored = await host.options.sessionStore.getSession(source.app.sessionId);
    // 原子 fork 会复制 permission；只允许无持久权限规则、无后台写者的 idle build 来源。
    if (
      !stored ||
      source.app.runtime.hasRunningBackgroundTasks() ||
      Object.keys(stored.permission ?? {}).some((key) => key !== "mode") ||
      (stored.permission?.mode && stored.permission.mode !== "build")
    )
      return rejected("Stable fork cannot copy session permission rules into an independent root");
    const messages = await host.options.sessionStore.messages({ sessionID: source.app.sessionId });
    const boundary = messages.find((message) => message.info.id === input.atMessage);
    if (
      !boundary ||
      boundary.info.role !== "assistant" ||
      boundary.info.error ||
      !boundary.info.anchor?.turnId
    )
      return rejected("Message has no verifiable stable assistant boundary");
    if (boundary.info.mode !== "build")
      return rejected("Stable fork cannot copy historical permission mode into an independent root");
    const turnId = boundary.info.anchor.turnId;
    const events = await source.app.runtime
      .getSessionEventStore()
      .getEvents(source.app.sessionId);
    const complete = events.find(
      (event) =>
        event.turnId === turnId &&
        event.type === SessionEventType.TurnComplete &&
        (event.payload as TurnCompletePayload).resultType === "success",
    );
    const laterAssistant = messages
      .slice(messages.indexOf(boundary) + 1)
      .some(
        (message) => message.info.role === "assistant" && message.info.anchor?.turnId === turnId,
      );
    if (!complete || laterAssistant)
      return rejected("Target turn is not a completed stable assistant boundary");
    const resolution = await resolveStableForkTargetFromTranscript({
      candidate: {
        productTurnId: boundary.info.anchor.productTurnId ?? turnId,
        transcriptTurnId: turnId,
        boundaryMessageId: input.atMessage,
        startMessageId: boundary.info.parentID,
      },
      messages,
      store: host.options.sessionStore,
    });
    if (!resolution.ok) return rejected(resolution.reasonCode);
    host.validate(ctx, grant);
    host.reserveRoot();
    const childId = createSessionId();
    let committed = false;
    try {
      await source.app.runtime.forkStableConversationAtMessage({
        forkedSessionId: childId,
        target: resolution.target,
        goalBoundary: resolution.goalBoundary,
        sourceCommandId: commandId(ctx, input.requestId),
        traceContext: host.trace(ctx, source.app.sessionId),
      });
      committed = true;
      const app = await host.options.createRootApp({
        sessionId: childId,
        cwd: host.workspace.workspacePath,
        resume: true,
        traceContext: host.trace(ctx, childId),
      });
      if (app.sessionId !== childId) {
        await app.close?.();
        throw new SessionControlError("conflict", "Factory returned a different fork session");
      }
      const root = host.attach(app, true);
      host.assertOpen();
      await app.resume({ traceContext: host.trace(ctx, childId) });
      // 历史模型属于 fork 点；权限模式不沿 actor/fork 的旧 yolo 扩散。
      await app.setMode("build");
      root.prepared = true;
      return { requestId: input.requestId, status: "created", session: host.ref(childId) };
    } catch (error) {
      const root = host.roots.get(childId);
      if (root) root.failure = error instanceof Error ? error.message : String(error);
      return {
        requestId: input.requestId,
        status: committed ? "created" : "unknown",
        session: host.ref(childId),
        reason: error instanceof Error ? error.message : String(error),
      };
    } finally {
      host.releaseRootReservation();
    }
  } finally {
    source.app.runtime.releaseForegroundPromotionLease(leaseId);
  }
}
