// 结构化对话引用的队列编辑（apps/acode-cli/specs/conversation-quote-context.md §4/§7）。
// 驱动真实 editPendingInputById / steerTurn（hasSteerInput），宿主用最小桩件——
// 与 cron-idle-trigger.test.mjs 同一约定。
// 本文件为 ACode 自撰测试，场景依据移植 spec；随 conversation-quote-context 台账条目登记。
import assert from "node:assert/strict";
import { test } from "node:test";

const steering = await import("../packages/core/src/runtime/methods/steering.ts");
const { SessionEventType } = await import("../packages/contracts/src/index.ts");
const { initializeRuntimeTurnCoordination } = await import(
  "../packages/core/src/runtime/turn-coordination.ts"
);
const { initializeRuntimeTurnTiming } = await import(
  "../packages/core/src/runtime/runtime-turn-timing.ts"
);
const { initializeRuntimeForegroundExecution } = await import(
  "../packages/core/src/runtime/runtime-foreground-execution.ts"
);
const { initializeRuntimeMessageProjection } = await import(
  "../packages/core/src/runtime/runtime-message-projection.ts"
);

const SESSION_ID = "sess_quotes_edit";
const TRACE = { traceId: "trace_quotes", spanId: "span_quotes", sessionId: SESSION_ID, attributes: {} };

/** 最小 runtime 桩：经真实 beginActiveTurn 建轮（turn timing owner 装 getter，
 * 扁平 activeTurn 会被覆盖——与 cron-idle-trigger.test.mjs 同一约定），事件进账本。 */
function createHarness(pendingIntent) {
  const events = [];
  const pendingInput = {
    id: "pi-1",
    input: "原正文",
    queuedAt: new Date(),
    traceId: TRACE.traceId,
    turnId: "turn-1",
    ...(pendingIntent ? { intent: pendingIntent } : {}),
  };
  const runtime = {
    sessionId: SESSION_ID,
    rootTraceContext: TRACE,
    logger: undefined,
    turnNumber: 1,
    activeTurn: undefined,
    activeTurnStartReservation: undefined,
    runtimeCommandDrainActive: false,
    pendingInputSequence: 1,
    pendingInputReservations: new Map(),
    latestAssistantTurnId: undefined,
    permissionFullAccessPending: false,
    queueExternalDrainActive: false,
    queueAutoDrain: true,
    runtimeCommandQueue: { hasPending: () => false },
    enqueueRuntimeCommand: () => {},
    drainRuntimeCommandQueue: async () => {},
    appendEvent: async (event) => events.push(event),
    rebuildProjection: async () => ({ pendingSteerInputs: [] }),
    sessionStore: undefined,
    steerTurn: steering.steerTurn,
    rejectTurnSteer: steering.rejectTurnSteer,
    editPendingInputById: steering.editPendingInputById,
    beginActiveTurn: steering.beginActiveTurn,
    reserveTurnStart: steering.reserveTurnStart,
    releaseTurnStart: steering.releaseTurnStart,
    createPendingInputId: steering.createPendingInputId,
  };
  initializeRuntimeTurnCoordination(runtime);
  initializeRuntimeTurnTiming(runtime);
  initializeRuntimeForegroundExecution(runtime);
  initializeRuntimeMessageProjection(runtime);
  const activeTurn = runtime.beginActiveTurn("turn-1", TRACE, "regular", true);
  activeTurn.pendingInputs.push(pendingInput);
  return { runtime, events, pendingInput };
}

function intentWithQuotes(quotes) {
  return {
    kind: "sendText",
    text: "原正文",
    sourceCommandId: "c1",
    queueItemId: "q1",
    clientId: "desktop",
    admissionSeq: 1,
    admittedAt: 1,
    requestedDelivery: "queue",
    admittedDelivery: "queue",
    ...(quotes ? { conversationQuotes: quotes } : {}),
  };
}

test("editPendingInputById：quotes 在场合成新 intent，事件与内存同步更新", async () => {
  const { runtime, events, pendingInput } = createHarness(
    intentWithQuotes([{ text: "旧引用" }]),
  );
  const ok = await runtime.editPendingInputById({
    pendingInputId: "pi-1",
    newText: "新正文",
    conversationQuotes: [{ text: "新引用", comment: "为什么？" }],
    traceContext: TRACE,
  });
  assert.equal(ok, true);
  assert.deepEqual(pendingInput.intent.conversationQuotes, [
    { text: "新引用", comment: "为什么？" },
  ]);
  const queued = events.find((event) => event.type === SessionEventType.TurnSteerQueued);
  assert.deepEqual(queued.payload.intent.conversationQuotes, [
    { text: "新引用", comment: "为什么？" },
  ]);
  assert.equal(queued.payload.input, "新正文");
});

test("editPendingInputById：quotes 缺省保留原值；显式 [] 清空", async () => {
  const preserve = createHarness(intentWithQuotes([{ text: "保留" }]));
  await preserve.runtime.editPendingInputById({
    pendingInputId: "pi-1",
    newText: "改正文",
    traceContext: TRACE,
  });
  assert.deepEqual(preserve.pendingInput.intent.conversationQuotes, [{ text: "保留" }]);

  const cleared = createHarness(intentWithQuotes([{ text: "将被清空" }]));
  await cleared.runtime.editPendingInputById({
    pendingInputId: "pi-1",
    newText: "改正文",
    conversationQuotes: [],
    traceContext: TRACE,
  });
  assert.deepEqual(cleared.pendingInput.intent.conversationQuotes, []);
  const queued = cleared.events.find((event) => event.type === SessionEventType.TurnSteerQueued);
  assert.deepEqual(queued.payload.intent.conversationQuotes, []);
});

test("hasSteerInput：引用-only 输入（正文空、无附件）被 steerTurn 接受进队列", async () => {
  const { runtime } = createHarness();
  // steerTurn 的空输入拒绝路径先于其它依赖：引用-only 不应命中 empty_input。
  const result = await runtime.steerTurn({
    input: "",
    intent: intentWithQuotes([{ text: "只引用" }]),
    traceContext: TRACE,
  });
  assert.notEqual(result.kind, "rejected");
});

test("hasSteerInput：正文空、无附件、无引用仍拒绝 empty_input", async () => {
  const { runtime } = createHarness();
  const result = await runtime.steerTurn({ input: "   ", traceContext: TRACE });
  assert.equal(result.kind, "rejected");
  assert.equal(result.reason, "empty_input");
});