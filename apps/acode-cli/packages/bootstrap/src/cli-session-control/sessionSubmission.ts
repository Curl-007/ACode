// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: 从 module.ts 拆出提交与创建（400 行门），不改变 Core FIFO 准入。
import { createSessionId } from "@acode/contracts";
import type {
  AccessGrant,
  CliScope,
  CliSessionRef,
  CliTrustedContext,
  CreateSessionResult,
  SendToSessionResult,
} from "@acode/session-control/contracts";
import { SessionControlError } from "@acode/session-control/contracts";
import type { ACodeApp } from "../app/types.js";
import { commandId, type CliSessionControlOwner, type Root } from "./owner.js";

export async function submitCliSessionInput(
  host: CliSessionControlOwner,
  ctx: CliTrustedContext,
  root: Root,
  prompt: string,
  requestId: string,
  grant: AccessGrant<CliScope>,
): Promise<SendToSessionResult<CliSessionRef>> {
  const session = host.ref(root.app.sessionId);
  const operation = { session, sessionId: session.sessionId, commandId: commandId(ctx, requestId) };
  const observed = host.observations.register(operation);
  const executionOptions = {
    inputId: operation.commandId,
    abortSignal: root.signal.signal,
    traceContext: host.trace(ctx, root.app.sessionId),
  };
  const watch = (completion: ReturnType<ACodeApp["submitPrompt"]>): void => {
    host.track(
      root,
      completion.then(
        (result) => {
          for (const event of result.events) host.observations.onEvent(event);
          if (!["completed", "interrupted", "failed"].includes(observed.snapshot.status))
            host.observations.update(observed, "unknown", {
              reason: "Runtime completed without a correlated terminal event",
            });
        },
        (error: unknown) =>
          host.observations.update(observed, root.signal.signal.aborted ? "interrupted" : "failed", {
            reason: error instanceof Error ? error.message : String(error),
          }),
      ),
    );
  };
  try {
    if (!root.owned && root.app.runtime.getActiveForegroundExecutionId()) root.prepared = true;
    if (root.preparation) await root.preparation;
    host.validate(ctx, grant);
    if (root.failure) throw new SessionControlError("unavailable", root.failure);
    if (root.prepared) {
      // 已初始化的独立根直接进入 Core 原有 command FIFO；同步调用之间无 await，无第二队列。
      const queued = root.app.runtime.hasActiveOrQueuedTurnWork();
      const completion = root.app.runtime.executeTurn(prompt, undefined, executionOptions);
      if (queued) host.observations.update(observed, "queued");
      watch(completion);
      return {
        session,
        operation,
        requestId,
        admission: "accepted",
        delivery: queued ? "queued" : "start_now",
      };
    }
    const prepare = (async () => {
      const admission = await root.app.sendInput(prompt, { ...executionOptions, requireIdle: true });
      if (admission.kind !== "started_turn") return admission;
      root.prepared = true;
      observed.turnId = admission.turnId;
      watch(admission.completion);
      return admission;
    })();
    root.preparation = prepare.then(
      () => undefined,
      () => undefined,
    );
    const admission = await prepare;
    if (admission.kind !== "started_turn") {
      host.observations.update(observed, "failed", { reason: "Initial execution was not admitted" });
      return {
        session,
        operation,
        requestId,
        admission: "rejected",
        delivery: "none",
        reason: "Initial execution was not admitted",
      };
    }
    return { requestId, session, operation, admission: "accepted", delivery: "start_now" };
  } catch (error) {
    // 一次 admission 异常不代表 root 永久不可写：保留不确定回执，调用方可换新 requestId 重试。
    host.observations.update(observed, "unknown", {
      reason: error instanceof Error ? error.message : String(error),
    });
    observed.settle();
    return {
      session,
      operation,
      requestId,
      admission: "unknown",
      delivery: "unknown",
      reason: "Input admission failed without a conclusive receipt",
    };
  }
}

export async function createCliSession(
  host: CliSessionControlOwner,
  ctx: CliTrustedContext,
  input: { requestId: string; prompt: string; model?: string },
  grant: AccessGrant<CliScope>,
): Promise<CreateSessionResult<CliSessionRef>> {
  host.reserveRoot();
  const sessionId = createSessionId();
  let app: ACodeApp | undefined;
  try {
    app = await host.options.createRootApp({
      sessionId,
      cwd: host.workspace.workspacePath,
      resume: false,
      ...(input.model ? { model: input.model } : {}),
      traceContext: host.trace(ctx, sessionId),
    });
    if (app.sessionId !== sessionId) {
      await app.close?.();
      throw new SessionControlError("conflict", "Factory returned a different session");
    }
    const root = host.attach(app, true);
    host.assertOpen();
    // 新根采用独立安全模式；不从 actor 继承 yolo 或审批。
    await app.setMode("build");
    await app.runtime.ensureSessionPersistedForExternalActivity(input.prompt, {
      traceContext: host.trace(ctx, sessionId),
    });
    host.validate(ctx, grant);
    const first = await submitCliSessionInput(host, ctx, root, input.prompt, input.requestId, grant);
    return {
      requestId: input.requestId,
      creation: "created",
      firstInput: first.admission,
      delivery: first.delivery,
      session: first.session,
      operation: first.operation,
      ...(first.reason ? { reason: first.reason } : {}),
    };
  } catch (error) {
    const root = host.roots.get(sessionId);
    if (root) root.failure = error instanceof Error ? error.message : String(error);
    // 创建后持久化失败可能已写入 session；保留稳定引用与回执，禁止重试再建。
    return {
      requestId: input.requestId,
      creation: app ? "created" : "unknown",
      firstInput: "unknown",
      delivery: "unknown",
      session: host.ref(sessionId),
      reason: error instanceof Error ? error.message : String(error),
    };
  } finally {
    host.releaseRootReservation();
  }
}
