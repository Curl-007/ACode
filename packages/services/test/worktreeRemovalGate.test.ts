// 受管 worktree 删除租约与会话操作闸门（上游 v4 A1，specs/managed-worktree-port.md §6.6）。
import assert from "node:assert/strict";
import { join, sep } from "node:path";
import { test } from "node:test";
import {
  createWorktreeRemovalGate,
  WORKTREE_REMOVING_ERROR,
} from "../src/managed-worktree-tasks/removal-gate.js";

const WT = join(sep, "data", ".acode", "worktrees", "0a3f", "repo");

test("acquire 互斥：同一 worktree 删除中再次 acquire 返回 false；release 后可再取", () => {
  const gate = createWorktreeRemovalGate();
  assert.ok(gate.acquire(WT));
  assert.ok(!gate.acquire(WT));
  assert.ok(!gate.acquire(join(WT, "src")));
  gate.release(WT);
  assert.ok(gate.acquire(WT));
  gate.release(WT);
});

test("isRemoving 按路径包含判定；无租约时恒 false", async () => {
  const gate = createWorktreeRemovalGate();
  assert.ok(!gate.isRemoving(join(WT, "src")));
  gate.acquire(WT);
  assert.ok(gate.isRemoving(WT));
  assert.ok(gate.isRemoving(join(WT, "src", "a.ts")));
  assert.ok(!gate.isRemoving(join(sep, "data", ".acode", "worktrees", "0a3f", "repo-2")));
  gate.release(WT);
});

test("删除期间：cwd 在租约内或未知（null）一律拒绝；租约外放行", async () => {
  const gate = createWorktreeRemovalGate();
  gate.acquire(WT);
  await assert.rejects(
    gate.runSessionOperation("s1", async () => join(WT, "src"), async () => "ran"),
    (error: Error) => error.message === WORKTREE_REMOVING_ERROR,
  );
  await assert.rejects(
    gate.runSessionOperation("s2", async () => null, async () => "ran"),
    (error: Error) => error.message === WORKTREE_REMOVING_ERROR,
  );
  assert.equal(
    await gate.runSessionOperation("s3", async () => join(sep, "elsewhere"), async () => "ran"),
    "ran",
  );
  gate.release(WT);
});

test("无租约时不读 cwd（未知也放行）；settle 等待全部已登记操作", async () => {
  const gate = createWorktreeRemovalGate();
  let cwdReads = 0;
  assert.equal(
    await gate.runSessionOperation(
      "s1",
      async () => {
        cwdReads += 1;
        return null;
      },
      async () => "ok",
    ),
    "ok",
  );
  assert.equal(cwdReads, 0);

  // 登记一个慢操作后取得租约：settle 必须等它结束（覆盖租约之前已通过检查的操作）。
  let finishSlow!: () => void;
  const slow = new Promise<void>((resolve) => {
    finishSlow = resolve;
  });
  let slowDone = false;
  const running = gate.runSessionOperation("slow", async () => WT, async () => {
    await slow;
    slowDone = true;
  });
  // 等登记完成（runSessionOperation 无租约时不 await resolveCwd，登记同步完成后才执行操作）。
  await Promise.resolve();
  gate.acquire(WT);
  const settled = gate.settle().then(() => "settled");
  assert.equal(slowDone, false);
  finishSlow();
  await running;
  assert.equal(await settled, "settled");
  assert.ok(slowDone);
  gate.release(WT);
});

test("操作抛错也要从登记表摘除（settle 不悬挂）", async () => {
  const gate = createWorktreeRemovalGate();
  await assert.rejects(
    gate.runSessionOperation("boom", async () => null, async () => {
      throw new Error("op-failed");
    }),
    /op-failed/,
  );
  await gate.settle();
});