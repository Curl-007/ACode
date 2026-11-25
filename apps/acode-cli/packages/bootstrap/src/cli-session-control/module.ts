// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: owner/读写/提交/fork 按职责拆分（400 行门），Core 仍是执行队列唯一 owner。
import { createCliSessionControl } from "@acode/session-control/cli";
import {
  SessionControlError,
  type CliSessionControlDependencies,
} from "@acode/session-control/contracts";
import type { CliSessionControlRuntime, CliSessionControlRuntimeOptions } from "./contract.js";
import { createCliSessionControlOwner, scopeKey } from "./owner.js";
import { createCliSessionReads } from "./sessionReads.js";
import { forkCliSession } from "./sessionFork.js";
import { createCliSession, submitCliSessionInput } from "./sessionSubmission.js";

export type {
  CliRootAppRequest,
  CliSessionControlRuntime,
  CliSessionControlRuntimeOptions,
} from "./contract.js";

export function createCliSessionControlRuntime(
  options: CliSessionControlRuntimeOptions,
): CliSessionControlRuntime {
  const host = createCliSessionControlOwner(options);
  const access: CliSessionControlDependencies["access"] = {
    async authorize(ctx, request) {
      host.assertOpen();
      host.owner(ctx.rootSession);
      // 读本机会话库不要求目标由本进程托管；仍要求调用者是本 manager 的根。
      if (
        (ctx as import("@acode/session-control/contracts").CliTrustedContext)
          .readAnyLocalSession &&
        (request.action === "listSessions" || request.action === "readSession")
      )
        return { scope: request.scope, fence: host.fence(ctx) };
      if (scopeKey(request.scope) !== scopeKey(host.workspace))
        throw new SessionControlError(
          "forbidden",
          "This CLI owner is bound to a different workspace",
        );
      if (request.session) {
        const target = host.owner(request.session);
        if (!target.verified)
          throw new SessionControlError(
            "unavailable",
            "Session source is not verified as an independent CLI root",
          );
      }
      return { scope: host.workspace, fence: host.fence(ctx) };
    },
  };
  const execution: CliSessionControlDependencies["execution"] = {
    async createSession(ctx, input, grant) {
      host.validate(ctx, grant);
      return host.remember(ctx, "createSession", input, async () => {
        host.validate(ctx, grant);
        return createCliSession(host, ctx, input, grant);
      });
    },
    async sendToSession(ctx, input, grant) {
      host.validate(ctx, grant);
      return host.remember(ctx, "sendToSession", input, async () => {
        host.validate(ctx, grant);
        return submitCliSessionInput(
          host,
          ctx,
          host.writable(input.session),
          input.prompt,
          input.requestId,
          grant,
        );
      });
    },
    async interruptSession(ctx, input, grant) {
      host.validate(ctx, grant);
      return host.remember(ctx, "interruptSession", input, async () => {
        host.validate(ctx, grant);
        const result = host.writable(input.session).app.runtime.stopActiveForegroundExecution({
          expectedForegroundExecutionId: input.expectedExecutionId,
          reason: "CLI session control interrupt",
        });
        return result.kind === "stopped"
          ? { requestId: input.requestId, status: "applied" as const }
          : {
              requestId: input.requestId,
              status: "rejected" as const,
              reason: result.kind === "mismatch" ? "Execution changed" : "No active execution",
            };
      });
    },
    async renameSession(ctx, input, grant) {
      host.validate(ctx, grant);
      return host.remember(ctx, "renameSession", input, async () => {
        host.validate(ctx, grant);
        const root = host.writable(input.session);
        await root.app.setCustomSessionTitle({
          title: input.title,
          traceContext: host.trace(ctx, root.app.sessionId),
        });
        return { requestId: input.requestId, status: "applied" as const };
      });
    },
    async forkSession(ctx, input, grant) {
      host.validate(ctx, grant);
      return host.remember(ctx, "forkSession", input, () =>
        forkCliSession(host, ctx, input, grant),
      );
    },
  };
  const control = createCliSessionControl({
    access,
    sessions: createCliSessionReads(host),
    execution,
    observations: {
      async open(ctx, operation, signal, grant) {
        host.validate(ctx, grant);
        host.owner(operation.session);
        return host.observations.open(operation, signal);
      },
    },
    deadlines: {
      create(timeoutMs) {
        let timer: ReturnType<typeof setTimeout>;
        const expired = new Promise<void>((resolveDeadline) => {
          timer = setTimeout(resolveDeadline, timeoutMs);
        });
        return { expired, close: () => clearTimeout(timer) };
      },
    },
  });
  return { control, attachRoot: host.attachRoot, close: host.close };
}
