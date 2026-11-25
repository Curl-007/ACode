// 待落盘 worktree 创建事实 owner（上游 v4 A1，specs/managed-worktree-port.md §6.5）：
// ??= 幂等 / 原子 consume / 冻结事实 / 构造期一次绑定。
import assert from "node:assert/strict";
import { test } from "node:test";
import type { WorktreeCreationFact } from "@acode/contracts";
import {
  getRuntimeWorktreeCreationPort,
  initializeRuntimeWorktreeCreation,
  type RuntimeWorktreeCreationView,
} from "../src/runtime/runtime-worktree-creation.js";

const FACT: WorktreeCreationFact = {
  path: "/data/.acode/worktrees/0a3f/repo",
  sha: "a".repeat(40),
  ref: null,
  output: "created\n",
};

test("record ??= 幂等：重复记录保持第一次事实；consume 原子取出并清空", () => {
  const runtime = {} as RuntimeWorktreeCreationView;
  initializeRuntimeWorktreeCreation(runtime);
  const port = getRuntimeWorktreeCreationPort(runtime);
  port.recordPendingWorktreeCreation(FACT);
  port.recordPendingWorktreeCreation({ ...FACT, sha: "b".repeat(40) });
  assert.equal(runtime.pendingWorktreeCreation?.sha, FACT.sha);
  const taken = port.consumePendingWorktreeCreation();
  assert.equal(taken?.sha, FACT.sha);
  assert.equal(runtime.pendingWorktreeCreation, undefined);
  assert.equal(port.consumePendingWorktreeCreation(), undefined);
  // consume 之后可再记录（下一轮事实）。
  port.recordPendingWorktreeCreation({ ...FACT, sha: "c".repeat(40) });
  assert.equal(runtime.pendingWorktreeCreation?.sha, "c".repeat(40));
});

test("事实被冻结：外部改写不生效；getter 只读", () => {
  const runtime = {} as RuntimeWorktreeCreationView;
  initializeRuntimeWorktreeCreation(runtime);
  const port = getRuntimeWorktreeCreationPort(runtime);
  const mutable = { ...FACT };
  port.recordPendingWorktreeCreation(mutable);
  mutable.sha = "d".repeat(40);
  assert.equal(runtime.pendingWorktreeCreation?.sha, FACT.sha);
  assert.ok(Object.isFrozen(runtime.pendingWorktreeCreation));
  assert.throws(() => {
    (runtime as { pendingWorktreeCreation?: unknown }).pendingWorktreeCreation = undefined;
  });
});

test("重复初始化不替换 owner；未初始化取 port 抛错", () => {
  const runtime = {} as RuntimeWorktreeCreationView;
  initializeRuntimeWorktreeCreation(runtime);
  const port = getRuntimeWorktreeCreationPort(runtime);
  port.recordPendingWorktreeCreation(FACT);
  initializeRuntimeWorktreeCreation(runtime);
  assert.equal(getRuntimeWorktreeCreationPort(runtime), port);
  assert.equal(runtime.pendingWorktreeCreation?.path, FACT.path);
  assert.throws(() => getRuntimeWorktreeCreationPort({}), /not initialized/);
});