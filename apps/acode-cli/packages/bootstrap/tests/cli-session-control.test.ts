// B3-a CLI owner 适配测试（上游 v4；spec: apps/acode-cli/specs/session-control-port.md）。
import { test } from "node:test";
import assert from "node:assert/strict";
import { SessionEventType } from "@acode/contracts";
import { createCliSessionControlRuntime } from "../src/cli-session-control/index.js";

const workspace = { kind: "cli" as const, workspacePath: process.cwd() };
const rootSession = { ...workspace, sessionId: "sess_root" };

function stored(id: string, title: string, directory = workspace.workspacePath) {
  return { id, title, directory, time: { created: 1, updated: 2 } };
}
function visibleUser(id: string, text: string) {
  return {
    info: {
      id,
      role: "user",
      semantics: { kind: "user_input", origin: "real_user" },
    },
    parts: [{ type: "text", text }],
  };
}
function harness() {
  const records = new Map([
    ["sess_root", stored("sess_root", "Root")],
    ["sess_other", stored("sess_other", "Other")],
  ]);
  const messages = new Map([
    ["sess_other", [visibleUser("msg_visible", "Visible"), { info: { id: "msg_hidden", role: "user", visibility: "model-only" }, parts: [{ type: "text", text: "Hidden" }] }]],
  ]);
  const sessionStore = {
    async getSession(id: string) { return records.get(id) ?? null; },
    async listSessions() { return [...records.values()]; },
    async messages({ sessionID }: { sessionID: string }) { return messages.get(sessionID) ?? []; },
  };
  let allocations = 0;
  const created = new Map<string, ReturnType<typeof fakeApp>>();
  const runtime = createCliSessionControlRuntime({
    workspace,
    sessionStore: sessionStore as never,
    createRootApp: async ({ sessionId }) => {
      allocations += 1;
      records.set(sessionId, stored(sessionId, "Created"));
      const app = fakeApp(sessionId);
      created.set(sessionId, app);
      return app as never;
    },
  });
  const primary = fakeApp(rootSession.sessionId);
  runtime.attachRoot(primary as never, "new-independent-root");
  const ctx = { callerId: "caller", rootSession, allowedScopes: [workspace] };
  return { runtime, ctx, primary, created, records, allocations: () => allocations };
}
function fakeApp(sessionId: string) {
  let listener: ((event: unknown) => void) | undefined;
  const state = {
    sessionId,
    traceId: "trace",
    modes: [] as string[],
    prompts: [] as string[],
    executions: [] as Array<{ prompt: string; inputId: string; resolve(events: unknown[]): void }>,

    stops: [] as unknown[],
    titles: [] as string[],
    running: false,
    executionId: undefined as string | undefined,
    closed: 0,
    shutdowns: 0,
    unsubscribed: 0,
    completions: [] as Array<{ turnId: string; resolve(events: unknown[]): void }>,
    admitted: true,
    emit(event: Record<string, unknown>) {
      listener?.({ ...event, sessionId });
    },
    settleExecutions() {
      for (const completion of state.completions.splice(0)) {
        const event = {
          sessionId,
          type: SessionEventType.TurnComplete,
          turnId: completion.turnId,
          payload: { resultType: "cancelled" },
        };
        listener?.(event);
        completion.resolve([event]);
      }
      for (const execution of state.executions.splice(0)) {
        const event = {
          sessionId,
          type: SessionEventType.TurnComplete,
          turnId: `turn_${execution.inputId}`,
          payload: { inputId: execution.inputId, resultType: "cancelled" },
        };
        listener?.(event);
        execution.resolve([event]);
      }
    },
    runtime: {
      subscribeEvents(sink: { onSessionEvent(event: unknown): void }) {
        listener = (event) => sink.onSessionEvent(event);
        return () => { listener = undefined; state.unsubscribed += 1; };
      },
      hasActiveOrQueuedTurnWork: () => state.running,
      getActiveForegroundExecutionId: () => state.executionId,
      async ensureSessionPersistedForExternalActivity() {},
      executeTurn(prompt: string, _unused: unknown, options: { inputId: string }) {
        return new Promise<{ events: unknown[] }>((resolve) => {
          state.executions.push({ prompt, inputId: options.inputId, resolve });
        });
      },
      stopActiveForegroundExecution(input: unknown) {
        state.stops.push(input);
        state.settleExecutions();
        return { kind: "stopped" };
      },
      beginShutdown() { state.shutdowns += 1; },
      async cancelRunningRuntimeBackgroundTasks() {},
      hasRunningBackgroundTasks: () => false,
      getSessionEventStore: () => ({ getEvents: async () => [] }),
      acquireForegroundPromotionLease: () => ({ kind: "acquired" }),
      releaseForegroundPromotionLease() {},
    },
    async sendInput(prompt: string) {
      state.prompts.push(prompt);
      if (!state.admitted) return { kind: "rejected" };
      return {
        kind: "started_turn",
        turnId: "turn_created",
        completion: new Promise((resolve) => {
          state.completions.push({ turnId: "turn_created", resolve });
        }),
      };
    },
    async setMode(mode: string) { state.modes.push(mode); },
    async setCustomSessionTitle({ title }: { title: string }) { state.titles.push(title); },
    async clearQueueItems() { return 0; },
    async close() { state.closed += 1; },
    async resume() {},
  };
  return state;
}

test("CLI 控制面：未登记可信根不得读取；close 幂等并封闭新调用", async () => {
  const runtime = createCliSessionControlRuntime({
    workspace,
    sessionStore: {} as never,
    createRootApp: async () => { throw new Error("Unexpected allocation"); },
  });
  assert.deepEqual(Object.keys(runtime.control).sort(), [
    "createSession", "forkSession", "interruptSession", "listSessions",
    "readSession", "renameSession", "sendToSession", "waitSessions",
  ]);
  const ctx = { callerId: "unbound", rootSession, allowedScopes: [workspace] };
  await assert.rejects(runtime.control.listSessions(ctx, {}), { code: "unavailable" });
  await Promise.all([runtime.close(), runtime.close()]);
});

test("create/send 幂等：同 requestId 只分配一次、只执行一次；异载荷冲突", async () => {
  const h = harness();
  const input = { requestId: "request-create", prompt: "Start" };
  const [first, replay] = await Promise.all([
    h.runtime.control.createSession(h.ctx, input),
    h.runtime.control.createSession(h.ctx, input),
  ]);
  assert.equal(h.allocations(), 1);
  assert.deepEqual(first, replay);
  assert.equal(first.creation, "created");
  const child = h.created.get(first.session!.sessionId)!;
  assert.deepEqual(child.modes, ["build"]);
  assert.deepEqual(child.prompts, ["Start"]);
  await assert.rejects(
    h.runtime.control.createSession(h.ctx, { ...input, prompt: "Different" }),
    { code: "conflict" },
  );
  const send = { sessionId: first.session!.sessionId, requestId: "request-send", prompt: "Next" };
  const [sent, sentReplay] = await Promise.all([
    h.runtime.control.sendToSession(h.ctx, send),
    h.runtime.control.sendToSession(h.ctx, send),
  ]);
  assert.deepEqual(sent, sentReplay);
  assert.deepEqual(child.executions.map((turn) => turn.prompt), ["Next"]);
  assert.equal(sent.admission, "accepted");
  await h.runtime.close();
  assert.equal(child.closed, 1);
  assert.equal(h.primary.closed, 0);
});

test("只读全库：只投影可见正文，不恢复其他会话；写操作仍只限已验证 owner", async () => {
  const h = harness();
  const readonlyCtx = { ...h.ctx, readAnyLocalSession: true };
  const listed = await h.runtime.control.listSessions(readonlyCtx, {});
  assert.deepEqual(listed.sessions.map((item) => item.session.sessionId).sort(), ["sess_other", "sess_root"]);
  const other = listed.sessions.find((item) => item.session.sessionId === "sess_other")!;
  assert.deepEqual(other.availableActions, ["readSession"]);
  const read = await h.runtime.control.readSession(readonlyCtx, { sessionId: "sess_other", view: "messages" });
  assert.equal(read.view, "messages");
  if (read.view === "messages") assert.deepEqual(read.messages, [{ id: "msg_visible", role: "user", text: "Visible" }]);
  assert.equal(h.allocations(), 0);
  await assert.rejects(h.runtime.control.readSession(readonlyCtx, { sessionId: "sess_missing", view: "summary" }), { code: "forbidden" });
  const unverified = fakeApp("sess_unverified");
  h.runtime.attachRoot(unverified as never, "unverified-history");
  await assert.rejects(h.runtime.control.sendToSession(h.ctx, {
    sessionId: "sess_unverified", prompt: "Denied", requestId: "request-denied",
  }), { code: "unavailable" });
  await h.runtime.close();
});

test("rename/interrupt/wait：同一 Core 回执驱动终态，等待不另建队列", async () => {
  const h = harness();
  const created = await h.runtime.control.createSession(h.ctx, { requestId: "request-wait-create", prompt: "Start" });
  const app = h.created.get(created.session!.sessionId)!;
  const renamed = await h.runtime.control.renameSession(h.ctx, {
    sessionId: created.session!.sessionId, title: "Renamed", requestId: "request-rename",
  });
  assert.equal(renamed.status, "applied");
  assert.deepEqual(app.titles, ["Renamed"]);
  const interrupted = await h.runtime.control.interruptSession(h.ctx, {
    sessionId: created.session!.sessionId, expectedExecutionId: "execution", requestId: "request-interrupt",
  });
  assert.equal(interrupted.status, "applied");
  assert.equal(app.stops.length, 1);
  const waiting = h.runtime.control.waitSessions(h.ctx, { operations: [created.operation!], mode: "all", timeoutMs: 1000 });
  app.emit({ type: SessionEventType.TurnStarted, turnId: "turn_created", payload: { inputId: created.operation!.commandId, foregroundExecutionId: "execution" } });
  app.emit({ type: SessionEventType.TurnComplete, turnId: "turn_created", payload: { inputId: created.operation!.commandId, resultType: "success" } });
  const result = await waiting;
  assert.equal(result.status, "completed");
  assert.equal(result.operations[0]!.status, "completed");
  assert.equal(result.operations[0]!.executionId, "execution");
  await h.runtime.close();
  await assert.rejects(h.runtime.control.listSessions(h.ctx, {}), { code: "unavailable" });
});

test("稳定 fork：来源不是 idle build 或权限规则非空时拒绝，不调用 fork 写入", async () => {
  const h = harness();
  let forks = 0;
  h.primary.runtime.hasRunningBackgroundTasks = () => true;
  h.primary.runtime.forkStableConversationAtMessage = async () => { forks += 1; };
  const result = await h.runtime.control.forkSession(h.ctx, {
    sessionId: rootSession.sessionId, atMessage: "msg_boundary", requestId: "request-fork",
  });
  assert.equal(result.status, "rejected");
  assert.equal(forks, 0);
  await h.runtime.close();
});
