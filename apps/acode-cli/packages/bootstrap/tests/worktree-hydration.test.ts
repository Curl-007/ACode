// worktree_creation timeline part 的冷恢复重放（上游 v4 A1，specs/managed-worktree-port.md §6）：
// timelineOnly 宿主消息 → WorktreeCreated 事件；fork 宿主同条消息两个事件都出。
import assert from "node:assert/strict";
import { test } from "node:test";
import { SessionEventType } from "@acode/contracts";
import { synthesizeEventsFromMessages } from "../src/acode-protocol-v4/transcript-hydration.js";

const FACT = {
  path: "/data/.acode/worktrees/0a3f/repo",
  sha: "a".repeat(40),
  ref: null,
  output: "created\n",
};

function timelineHostMessage(parts: unknown[], id = "msg-wt") {
  return {
    info: {
      id,
      sessionID: "sess-1",
      role: "assistant",
      time: { created: 1000 },
      semantics: {
        origin: "system",
        kind: "timeline_event",
        uiVisibility: "visible",
        providerVisibility: "hidden",
        transcriptVisibility: "visible",
      },
    },
    parts,
  };
}

function worktreePart(id = "part-wt") {
  return {
    id,
    sessionID: "sess-1",
    messageID: "msg-wt",
    type: "timeline",
    timelineType: "worktree_creation",
    display: "worklog",
    worktreeCreation: { ...FACT },
  };
}

test("worktree_creation timeline part → WorktreeCreated 事件（payload 原样）", () => {
  const events = synthesizeEventsFromMessages(
    [timelineHostMessage([worktreePart()]) as never],
    { sessionId: "sess-1", baseTimestampMs: 1000 },
  );
  const worktreeEvents = events.filter((e) => e.type === SessionEventType.WorktreeCreated);
  assert.equal(worktreeEvents.length, 1);
  assert.deepEqual(worktreeEvents[0]!.payload, FACT);
});

test("fork 宿主同条消息：SessionForked 与 WorktreeCreated 都重放", () => {
  const forkPart = {
    id: "part-fork",
    sessionID: "sess-1",
    messageID: "msg-wt",
    type: "timeline",
    timelineType: "session_fork",
    display: "separator",
    parentSessionId: "sess-parent",
    targetMessageId: "msg-target",
  };
  const events = synthesizeEventsFromMessages(
    [timelineHostMessage([forkPart, worktreePart()]) as never],
    { sessionId: "sess-1", baseTimestampMs: 1000 },
  );
  assert.equal(events.filter((e) => e.type === SessionEventType.SessionForked).length, 1);
  assert.equal(events.filter((e) => e.type === SessionEventType.WorktreeCreated).length, 1);
});

test("非 timelineOnly 消息里的 worktree part 不重放（policy 门）", () => {
  const message = timelineHostMessage([worktreePart()]);
  // visibleAssistant：普通可见 assistant 回复不是 timeline 宿主，即使带 worktree part 也不重放。
  (message.info as { semantics: { kind: string } }).semantics.kind = "assistant_response";
  const events = synthesizeEventsFromMessages([message as never], {
    sessionId: "sess-1",
    baseTimestampMs: 1000,
  });
  assert.equal(events.filter((e) => e.type === SessionEventType.WorktreeCreated).length, 0);
});