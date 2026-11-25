// worktreeCreated 投影行（上游 v4 A1，specs/managed-worktree-port.md §6）：
// 首轮前暂存 → TurnStarted 轮顶 lightBoundary；已有轮次 → 当前轮尾 turnTailBoundary。
import assert from "node:assert/strict";
import { test } from "node:test";
import { SessionEventType } from "@acode/contracts";
import { ProductProjection } from "../src/acode-protocol-v4/product-projection.js";

const FACT = {
  path: "/data/.acode/worktrees/0a3f/repo",
  sha: "a".repeat(40),
  ref: null,
  output: "created\n",
};

let seq = 0;
function event(type: string, payload: unknown, turnId?: string) {
  seq += 1;
  return {
    id: `evt-${seq}`,
    sessionId: "sess-1",
    type,
    payload,
    seq,
    timestamp: new Date(seq * 1000),
    ...(turnId ? { turnId } : {}),
  };
}

function worktreeRows(projection: ProductProjection) {
  return projection
    .getSnapshot()
    .rows.window.filter(
      (row) => row.kind === "timelineMarker" && row.marker.type === "worktreeCreated",
    );
}

test("WorktreeCreated 先于首轮：暂存到首个 TurnStarted 时在轮顶落 lightBoundary 行", () => {
  const projection = new ProductProjection("sess-1", "test-epoch");
  projection.applyEvent(event(SessionEventType.WorktreeCreated, { ...FACT }) as never);
  assert.equal(worktreeRows(projection).length, 0);
  projection.applyEvent(
    event(SessionEventType.TurnStarted, {
      turnNumber: 1,
      input: "hello",
      messageId: "msg-1",
      executionKind: "agent",
    }, "turn-1") as never,
  );
  const rows = worktreeRows(projection);
  assert.equal(rows.length, 1);
  const row = rows[0]!;
  assert.equal(row.kind === "timelineMarker" && row.lane, "lightBoundary");
  assert.equal(row.kind === "timelineMarker" && row.marker.type === "worktreeCreated" && row.marker.path, FACT.path);
  // 第二轮不再重复落行。
  projection.applyEvent(
    event(SessionEventType.TurnStarted, {
      turnNumber: 2,
      input: "again",
      messageId: "msg-2",
      executionKind: "agent",
    }, "turn-2") as never,
  );
  assert.equal(worktreeRows(projection).length, 1);
});

test("已有轮次（fork 子会话冷恢复顺序）：WorktreeCreated 直接落当前轮尾 turnTailBoundary", () => {
  const projection = new ProductProjection("sess-1", "test-epoch");
  projection.applyEvent(
    event(SessionEventType.TurnStarted, {
      turnNumber: 1,
      input: "hello",
      messageId: "msg-1",
      executionKind: "agent",
    }, "turn-1") as never,
  );
  projection.applyEvent(event(SessionEventType.WorktreeCreated, { ...FACT }, "turn-1") as never);
  const rows = worktreeRows(projection);
  assert.equal(rows.length, 1);
  assert.equal(rows[0]!.kind === "timelineMarker" && rows[0]!.lane, "turnTailBoundary");
});