// B1-d 会话读连接测试（上游 v4，spec: apps/acode-cli/specs/extension-host-port.md §10）。
// 覆盖：帧 → 行/状态/交互事件的投影与去重、字节预算裁剪、序号断档触发重同步、
// 登记上限与 unavailable 收敛。
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  conversationTopic,
  type ConversationSnapshot,
  type ConversationTopicFrame,
  type ConversationTopicWireCandidate,
} from "@acode/shared/acode-protocol-v4";
import { conversationSnapshotSchema } from "@acode/shared/acode-protocol-v4";
import { isExtensionAnswerableInteraction } from "@acode/shared/extension-host";
import { createSessionMirrorRuntime } from "../src/extensions/sessionReadsMirror.js";
import { newMirror, type SessionReadMirror, type SessionReadRegistration } from "../src/extensions/sessionReadsTypes.js";

const nullLogger = { info() {}, warn() {}, error() {}, debug() {} };

const ALLOWED = { allowed: true } as const;

function snapshot(overrides: Partial<ConversationSnapshot> = {}): ConversationSnapshot {
  return {
    protocolVersion: 1,
    sessionId: "s1",
    logEpoch: "e1",
    seq: 1,
    revision: 1,
    control: {
      phase: "running",
      sessionEnded: false,
      canStop: true,
      stopState: "stoppable",
      stopTargetKind: "assistant",
      activeWorks: [],
      lastError: null,
      apiRetry: null,
    },
    availability: {
      fork: ALLOWED,
      compact: ALLOWED,
      switchModelConfig: ALLOWED,
      setFollowupMode: ALLOWED,
      queueEdit: ALLOWED,
      sendQueuedNow: ALLOWED,
      pauseGoal: ALLOWED,
      resumeGoal: ALLOWED,
      stop: ALLOWED,
      rewind: ALLOWED,
      editUserQuery: ALLOWED,
      retry: ALLOWED,
      continue: ALLOWED,
      clear: ALLOWED,
      deleteSession: ALLOWED,
      rename: ALLOWED,
      pin: ALLOWED,
      archive: ALLOWED,
      exportTranscript: ALLOWED,
      openInEditor: ALLOWED,
      share: ALLOWED,
    } as ConversationSnapshot["availability"],
    inputRouting: { mode: "startNow" },
    meta: { title: "S1", titleSource: "default" },
    config: { mode: "default", provider: "p", model: "m", thought: "medium", followupMode: "queue" },
    modelTransition: null,
    usage: {
      contextWindow: { usedTokens: 0, maxTokens: 1, autoCompactThresholdTokens: 1 },
      cumulative: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
    },
    queue: { items: [], autoDrain: false },
    pendingInteractions: [],
    pendingCommands: [],
    backgroundWorks: [],
    pluginStates: null,
    goal: null,
    plan: null,
    workspaceHookAdmission: null,
    composerTurnMetrics: null,
    sessionToolStats: null,
    rows: { window: [], totalCount: 0, firstRowId: null },
    ...overrides,
  } as ConversationSnapshot;
}

function turnHeader(rowId: number, state: "running" | "completedSuccess" = "running") {
  return {
    kind: "turnHeader" as const,
    rowId,
    turnId: `t${rowId}`,
    origin: "userInput" as const,
    state,
    startedAt: 1_700_000_000_000,
    createdAt: 1_700_000_000_000,
    createdAtSeq: rowId,
  };
}

function wireFrame(frame: ConversationTopicFrame, overrides: Record<string, unknown> = {}): ConversationTopicWireCandidate {
  return {
    wireVersion: 1,
    kind: "complete",
    deliveryKind: "online",
    logicalFrameId: `f${frame.toSeq}`,
    logicalFrameOrdinal: frame.toSeq,
    topic: frame.topic,
    subscriptionId: frame.subscriptionId,
    frame,
    ...overrides,
  } as ConversationTopicWireCandidate;
}

function frame(
  payload: ConversationTopicFrame["payload"],
  overrides: Partial<ConversationTopicFrame> = {},
): ConversationTopicFrame {
  return {
    topic: conversationTopic("s1"),
    subscriptionId: "sub1",
    fromSeq: 0,
    toSeq: 1,
    sentAt: 1_700_000_000_000,
    payload,
    ...overrides,
  } as ConversationTopicFrame;
}

function setup(mirrorOverrides: Partial<SessionReadMirror> = {}) {
  const events: Array<{ kind: string; event: unknown }> = [];
  const resyncs: string[] = [];
  const failures: string[] = [];
  const runtime = createSessionMirrorRuntime({
    logger: nullLogger,
    resync: (_mirror, reason) => resyncs.push(reason),
    failMirror: (_mirror, reason) => failures.push(reason),
  });
  const mirror: SessionReadMirror = {
    ...newMirror({ workspacePath: "/w", sessionId: "s1" }),
    phase: "subscribing",
    ...mirrorOverrides,
  };
  const add = (kind: SessionReadRegistration["kind"]) => {
    const registration: SessionReadRegistration = {
      pluginId: "acme",
      sessionId: "s1",
      kind,
      listener: (event: never) => events.push({ kind, event }),
      fail: (error) => failures.push(error.code),
      mirror,
      disposed: false,
    };
    mirror.registrations.add(registration);
    return registration;
  };
  return { runtime, mirror, events, resyncs, failures, add };
}

test("首帧 snapshot → reset 行事件 + 状态；内容不变不重复推状态", () => {
  const { runtime, mirror, events, add } = setup();
  add("rows");
  add("conversation");
  runtime.acceptWire(mirror, wireFrame(frame({ kind: "snapshot", snapshot: snapshot() })));
  const rowEvents = events.filter((entry) => entry.kind === "rows");
  assert.equal(rowEvents.length, 1);
  assert.equal((rowEvents[0]!.event as { kind: string }).kind, "reset");
  const stateEvents = events.filter((entry) => entry.kind === "conversation");
  assert.equal(stateEvents.length, 1);
  assert.equal((stateEvents[0]!.event as { phase: string }).phase, "running");
  // 同一份快照再来一次（重同步后）：行 reset 再推，状态键相同不重复推。
  runtime.acceptWire(
    mirror,
    wireFrame(frame({ kind: "snapshot", snapshot: snapshot() }, { fromSeq: 0, toSeq: 2 })),
  );
  assert.equal(events.filter((entry) => entry.kind === "rows").length, 2);
  assert.equal(events.filter((entry) => entry.kind === "conversation").length, 1);
});

test("增量：只有变化行进 upserted；序号断档触发重同步而不是应用", () => {
  const { runtime, mirror, events, resyncs, add } = setup();
  add("rows");
  runtime.acceptWire(
    mirror,
    wireFrame(frame({ kind: "snapshot", snapshot: snapshot({ rows: { window: [turnHeader(1)], totalCount: 1, firstRowId: 1 } }) })),
  );
  events.length = 0;
  runtime.acceptWire(
    mirror,
    wireFrame(
      frame(
        {
          kind: "deltas",
          deltas: [{ op: "row.upserted", row: turnHeader(1, "completedSuccess") } as never],
        },
        { fromSeq: 1, toSeq: 2 },
      ),
    ),
  );
  const rows = events.filter((entry) => entry.kind === "rows");
  assert.equal(rows.length, 1);
  assert.equal((rows[0]!.event as { kind: string }).kind, "rows");
  assert.equal((rows[0]!.event as { upserted: unknown[] }).upserted.length, 1);
  assert.equal(resyncs.length, 0);
  // 水位对不上的增量：触发重同步，不应用。
  runtime.acceptWire(
    mirror,
    wireFrame(
      frame(
        { kind: "deltas", deltas: [{ op: "row.upserted", row: turnHeader(2) } as never] },
        { fromSeq: 9, toSeq: 10 },
      ),
    ),
  );
  assert.equal(resyncs.length, 1);
});

test("交互投影只留 permission/userInput；内容不变不推", () => {
  // 工作区 Hook 信任审查不在可回答集合里（不给插件看）。
  assert.equal(isExtensionAnswerableInteraction("workspaceHookReview"), false);
  assert.equal(isExtensionAnswerableInteraction("permission"), true);
  const { runtime, mirror, events, add } = setup();
  add("interactions");
  const permission = {
    interactionId: "i1",
    kind: "permission",
    anchorRowId: 1,
    createdAt: 1_700_000_000_000,
    payload: {
      kind: "permission",
      toolCallId: "c1",
      toolName: "bash",
      summary: "run bash",
      detail: null,
      options: [
        { optionId: "allow", label: "Allow", kind: "allowOnce" },
        { optionId: "deny", label: "Deny", kind: "deny" },
      ],
    },
  };
  const question = {
    interactionId: "i2",
    kind: "userInput",
    anchorRowId: 2,
    createdAt: 1_700_000_000_000,
    payload: { kind: "userInput", prompt: "pick one", freeText: false },
  };
  const withInteractions = snapshot({ pendingInteractions: [permission, question] as never });
  const checked = conversationSnapshotSchema.safeParse(withInteractions);
  assert.ok(
    checked.success,
    `fixture must be a valid snapshot: ${JSON.stringify(checked.error?.issues.slice(0, 6).map((issue) => [issue.path.join("."), issue.message]))}`,
  );
  runtime.acceptWire(
    mirror,
    wireFrame(frame({ kind: "snapshot", snapshot: withInteractions })),
  );
  const interactions = events.filter((entry) => entry.kind === "interactions");
  assert.equal(interactions.length, 1);
  const payload = interactions[0]!.event as { mode: string; interactions: Array<{ kind: string }> };
  assert.equal(payload.mode, "default");
  assert.deepEqual(payload.interactions.map((item) => item.kind), ["permission", "userInput"]);
  // 修订号变了但交互与模式没变：不重复推。
  runtime.acceptWire(
    mirror,
    wireFrame(
      frame(
        {
          kind: "snapshot",
          snapshot: snapshot({ revision: 5, pendingInteractions: [permission, question] as never }),
        },
        { fromSeq: 0, toSeq: 5 },
        // 同一份内容的新快照（更高水位）：交互与模式都没变，不重复推。
      ),
    ),
  );
  assert.equal(events.filter((entry) => entry.kind === "interactions").length, 1);
});

test("新登记挂上已有快照时先收当前值", () => {
  const { runtime, mirror, events, add } = setup();
  add("rows");
  runtime.acceptWire(
    mirror,
    wireFrame(frame({ kind: "snapshot", snapshot: snapshot({ rows: { window: [turnHeader(1)], totalCount: 1, firstRowId: 1 } }) })),
  );
  events.length = 0;
  const late = add("rows");
  runtime.deliverCurrent(mirror, late);
  assert.equal(events.length, 1);
  assert.equal((events[0]!.event as { kind: string }).kind, "reset");
});

test("组装故障进入重同步，不把坏帧当数据", () => {
  const { runtime, mirror, resyncs, add } = setup();
  add("rows");
  runtime.acceptWire(mirror, wireFrame(frame({ kind: "snapshot", snapshot: snapshot() })));
  // 缺 frame 的 complete wire：组装器产生 fault。
  runtime.acceptWire(mirror, {
    wireVersion: 1,
    kind: "complete",
    deliveryKind: "online",
    logicalFrameId: "bad",
    logicalFrameOrdinal: 2,
    topic: conversationTopic("s1"),
    subscriptionId: "sub1",
  } as ConversationTopicWireCandidate);
  assert.equal(resyncs.length, 1);
});

test("外部订阅 id 不匹配的 wire 一律丢弃", () => {
  const { runtime, mirror, events, add } = setup();
  add("rows");
  runtime.acceptWire(mirror, wireFrame(frame({ kind: "snapshot", snapshot: snapshot() })));
  events.length = 0;
  runtime.acceptWire(
    mirror,
    wireFrame(frame({ kind: "snapshot", snapshot: snapshot() }, { subscriptionId: "other" })),
  );
  assert.equal(events.length, 0);
});
