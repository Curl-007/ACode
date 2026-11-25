// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: 从 module.ts 拆出 owner 状态（400 行门）；删除检查按 ACode 物理删除语义。
// Owner 是 roots、幂等回执、操作观测与关闭生命周期的唯一持有者。
import { createHash, randomUUID } from "node:crypto";
import { resolve } from "node:path";
import {
  createRootTraceContext,
  SessionEventType,
  type MessageWithParts,
  type SessionId,
  type SessionInfo,
  type TraceContext,
  type TraceId,
} from "@acode/contracts";
import {
  SessionControlError,
  type AccessGrant,
  type CliScope,
  type CliSessionRef,
  type CliTrustedContext,
  type SessionSummary,
} from "@acode/session-control/contracts";
import type { ACodeApp } from "../app/types.js";
import {
  isTranscriptVisibleMessage,
  projectActiveSessionMessages,
} from "../active-transcript/index.js";
import type { CliSessionControlRuntimeOptions } from "./contract.js";
import { CliOperationObservations } from "./observation.js";

const DEFAULT_PAGE_SIZE = 50;
const MAX_LISTED_SESSIONS = 2000;
const DEFAULT_MAX_REQUESTS = 4096;
const DEFAULT_MAX_ROOTS = 128;
const CLOSE_REASON = "CLI session control owner closed";
const NO_OWNER =
  "No reachable independent CLI owner is registered for this session; history will not be restored";
const ROOT_ACTIONS = [
  "readSession",
  "sendToSession",
  "waitSessions",
  "interruptSession",
  "renameSession",
  "forkSession",
] as const;

export type Root = {
  app: ACodeApp;
  owned: boolean;
  verified: boolean;
  signal: AbortController;
  unsubscribe: () => void;
  completions: Set<Promise<unknown>>;
  prepared: boolean;
  failure?: string;
  preparation?: Promise<void>;
};
type RequestReceipt = { fingerprint: string; result: Promise<unknown> };

export function scopeKey(scope: CliScope): string {
  return scope.workspaceIdentity?.trim() || resolve(scope.workspacePath);
}
function digest(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}
export function commandId(ctx: CliTrustedContext, requestId: string): string {
  return `cli-control-${digest([ctx.callerId, ctx.rootSession, requestId])}`;
}
export function pageOffset(cursor?: string): number {
  if (cursor === undefined) return 0;
  if (!/^offset:(0|[1-9][0-9]*)$/.test(cursor))
    throw new SessionControlError("invalid_input", "Invalid page cursor");
  const offset = Number(cursor.slice("offset:".length));
  if (!Number.isSafeInteger(offset))
    throw new SessionControlError("invalid_input", "Invalid page cursor");
  return offset;
}
export function page<T>(
  items: T[],
  cursor?: string,
  limit = DEFAULT_PAGE_SIZE,
): { items: T[]; nextCursor?: string } {
  const offset = pageOffset(cursor);
  return {
    items: items.slice(offset, offset + limit),
    ...(offset + limit < items.length ? { nextCursor: `offset:${offset + limit}` } : {}),
  };
}
export function storedRef(stored: SessionInfo): CliSessionRef {
  return {
    kind: "cli",
    workspacePath: stored.directory,
    ...(stored.workspaceID ? { workspaceIdentity: stored.workspaceID } : {}),
    sessionId: stored.id,
  };
}
export function storedSummary(stored: SessionInfo): SessionSummary<CliSessionRef> {
  return {
    session: storedRef(stored),
    title: stored.title,
    status: "unknown",
    availableActions: ["readSession"],
    updatedAt: new Date(stored.time.updated).toISOString(),
  };
}

export function createCliSessionControlOwner(options: CliSessionControlRuntimeOptions) {
  const epoch = randomUUID();
  const maxRequests = options.limits?.requests ?? DEFAULT_MAX_REQUESTS;
  const maxRoots = options.limits?.roots ?? DEFAULT_MAX_ROOTS;
  if (![maxRequests, maxRoots].every((value) => Number.isSafeInteger(value) && value > 0))
    throw new SessionControlError("invalid_input", "CLI owner capacity must be a positive integer");
  let rootReservations = 0;
  const workspace: CliScope = {
    ...options.workspace,
    workspacePath: resolve(options.workspace.workspacePath),
  };
  const roots = new Map<string, Root>();
  // 这是请求回执，不是第二份 accepted input queue；执行队列仍只归 Core。
  const receipts = new Map<string, RequestReceipt>();
  const observations = new CliOperationObservations(epoch);
  const pendingMutations = new Set<Promise<unknown>>();
  let closing = false;
  let closePromise: Promise<void> | undefined;

  function assertOpen(): void {
    if (closing)
      throw new SessionControlError("unavailable", "CLI session control owner is closed");
  }
  function ref(sessionId: string): CliSessionRef {
    return { ...workspace, sessionId };
  }
  function owner(session: CliSessionRef): Root {
    if (
      scopeKey(session) !== scopeKey(workspace) ||
      resolve(session.workspacePath) !== workspace.workspacePath
    )
      throw new SessionControlError("forbidden", "Session workspace does not match this owner");
    const root = roots.get(session.sessionId);
    if (!root) throw new SessionControlError("unavailable", NO_OWNER);
    return root;
  }
  function writable(session: CliSessionRef): Root {
    const root = owner(session);
    if (root.failure) throw new SessionControlError("unavailable", root.failure);
    if (!root.verified)
      throw new SessionControlError(
        "unavailable",
        "Session source is not verified as an independent CLI root",
      );
    return root;
  }
  function reserveRoot(): void {
    if (roots.size + rootReservations >= maxRoots)
      throw new SessionControlError("unavailable", "CLI root capacity reached");
    rootReservations += 1;
  }
  function releaseRootReservation(): void {
    rootReservations -= 1;
  }
  function fence(ctx: CliTrustedContext): string {
    return digest([epoch, ctx.callerId, ctx.rootSession]);
  }
  function validate(ctx: CliTrustedContext, grant: AccessGrant<CliScope>): void {
    assertOpen();
    owner(ctx.rootSession);
    if (
      grant.fence !== fence(ctx) ||
      scopeKey(grant.scope) !== scopeKey(workspace) ||
      !ctx.allowedScopes.some((scope) => scopeKey(scope) === scopeKey(workspace))
    )
      throw new SessionControlError(
        "forbidden",
        "CLI authorization scope or owner generation changed",
      );
  }
  function validateRead(ctx: CliTrustedContext, grant: AccessGrant<CliScope>): void {
    if (!ctx.readAnyLocalSession) return validate(ctx, grant);
    assertOpen();
    owner(ctx.rootSession);
    if (grant.fence !== fence(ctx))
      throw new SessionControlError("forbidden", "CLI owner generation changed");
  }
  function trace(ctx: CliTrustedContext, sessionId: SessionId): TraceContext {
    return createRootTraceContext({
      traceId: (ctx.traceId ?? roots.get(ctx.rootSession.sessionId)!.app.traceId) as TraceId,
      sessionId,
    });
  }
  function remember<T>(
    ctx: CliTrustedContext,
    action: string,
    input: { requestId: string },
    run: () => Promise<T>,
  ): Promise<T> {
    const key = digest([ctx.callerId, ctx.rootSession, input.requestId]);
    const fingerprint = digest([action, input]);
    const previous = receipts.get(key);
    if (previous) {
      if (previous.fingerprint !== fingerprint)
        throw new SessionControlError(
          "conflict",
          "requestId already belongs to a different request",
        );
      return previous.result as Promise<T>;
    }
    if (receipts.size >= maxRequests)
      throw new SessionControlError(
        "unavailable",
        "CLI request capacity reached; existing receipts remain queryable",
      );
    const result = Promise.resolve().then(run);
    receipts.set(key, { fingerprint, result });
    pendingMutations.add(result);
    void result.then(
      () => pendingMutations.delete(result),
      () => pendingMutations.delete(result),
    );
    return result;
  }
  function attach(app: ACodeApp, owned: boolean, verified = true): Root {
    if (roots.has(app.sessionId)) {
      const existing = roots.get(app.sessionId)!;
      if (existing.app !== app)
        throw new SessionControlError("conflict", "A different runtime already owns this session");
      return existing;
    }
    const root: Root = {
      app,
      owned,
      verified,
      prepared: false,
      signal: new AbortController(),
      completions: new Set(),
      unsubscribe: app.runtime.subscribeEvents({
        onSessionEvent: (event) => observations.onEvent(event),
      }),
    };
    roots.set(app.sessionId, root);
    return root;
  }
  function track(root: Root, completion: Promise<unknown>): void {
    root.completions.add(completion);
    void completion.then(
      () => root.completions.delete(completion),
      () => root.completions.delete(completion),
    );
  }
  // ACode 只有物理删除：getSession 返回 null 即不可读，无上游 time.deleted 字段。
  async function readStored(sessionId: string): Promise<SessionInfo | undefined> {
    return (await options.sessionStore.getSession(sessionId as SessionId)) ?? undefined;
  }
  async function readVisibleMessages(stored: SessionInfo): Promise<MessageWithParts[]> {
    const messages = await options.sessionStore.messages({ sessionID: stored.id });
    const live = roots.get(stored.id);
    const rewindEvents = live
      ? (await live.app.runtime.getSessionEventStore().getEvents(stored.id)).filter(
          (event) => event.type === SessionEventType.RewindTriggered,
        )
      : [];
    return projectActiveSessionMessages(messages, stored, rewindEvents).filter(
      isTranscriptVisibleMessage,
    );
  }
  async function summary(root: Root): Promise<SessionSummary<CliSessionRef>> {
    const stored = await readStored(root.app.sessionId);
    const executionId = root.app.runtime.getActiveForegroundExecutionId();
    return {
      session: ref(root.app.sessionId),
      title: stored?.title ?? "New session",
      status:
        observations.statusForSession(root.app.sessionId) ??
        (root.app.runtime.hasActiveOrQueuedTurnWork() ? "running" : "idle"),
      availableActions: root.failure ? ["readSession"] : root.verified ? [...ROOT_ACTIONS] : [],
      ...(stored ? { updatedAt: new Date(stored.time.updated).toISOString() } : {}),
      ...(executionId ? { executionId } : {}),
    };
  }
  async function listStored(): Promise<SessionSummary<CliSessionRef>[]> {
    const stored = await options.sessionStore.listSessions({
      roots: true,
      limit: MAX_LISTED_SESSIONS,
    });
    return Promise.all(
      stored.map((item) => {
        const root = roots.get(item.id);
        return root?.verified ? summary(root) : storedSummary(item);
      }),
    );
  }
  async function closeRoot(root: Root): Promise<void> {
    if (!root.owned) return;
    root.app.runtime.beginShutdown();
    root.signal.abort(new Error(CLOSE_REASON));
    root.app.runtime.stopActiveForegroundExecution({ reason: CLOSE_REASON });
    const results = await Promise.allSettled([
      root.app.clearQueueItems(),
      root.app.runtime.cancelRunningRuntimeBackgroundTasks({ reason: "subagent_cancelled" }),
      Promise.allSettled(root.completions),
    ]);
    results.push(...(await Promise.allSettled([root.app.close?.()])));
    const errors = results
      .filter((result): result is PromiseRejectedResult => result.status === "rejected")
      .map((result) => result.reason);
    if (errors.length) throw new AggregateError(errors, "CLI root cleanup failed");
  }
  return {
    options,
    workspace,
    roots,
    observations,
    assertOpen,
    ref,
    owner,
    writable,
    reserveRoot,
    releaseRootReservation,
    fence,
    validate,
    validateRead,
    trace,
    remember,
    attach,
    track,
    readStored,
    readVisibleMessages,
    summary,
    listStored,
    attachRoot(app: ACodeApp, provenance: "new-independent-root" | "unverified-history") {
      assertOpen();
      const root = attach(app, false, provenance === "new-independent-root");
      root.prepared = app.runtime.hasActiveOrQueuedTurnWork();
    },
    close() {
      if (closePromise) return closePromise;
      closing = true;
      for (const root of roots.values())
        if (root.owned) {
          root.app.runtime.beginShutdown();
          root.signal.abort(new Error(CLOSE_REASON));
          root.app.runtime.stopActiveForegroundExecution({ reason: CLOSE_REASON });
        }
      closePromise = (async () => {
        await Promise.allSettled(pendingMutations);
        const results = await Promise.allSettled([...roots.values()].map(closeRoot));
        observations.close();
        for (const root of roots.values()) root.unsubscribe();
        const errors = results
          .filter((result): result is PromiseRejectedResult => result.status === "rejected")
          .map((result) => result.reason);
        if (errors.length) throw new AggregateError(errors, "CLI roots could not close cleanly");
      })();
      return closePromise;
    },
  };
}

export type CliSessionControlOwner = ReturnType<typeof createCliSessionControlOwner>;
