// worktreeCwd 能力协商（上游 v4 A1，specs/managed-worktree-port.md §6.7）：
// 按连接缓存 true/false；查询失败不缓存（下次重试）；capability 回声校验。
import assert from "node:assert/strict";
import { test } from "node:test";
import { V4_CAPABILITY_KEYS } from "@acode/shared/acode-protocol-v4";
import { queryWorktreeCwdSupport } from "../src/acode-agent/worktreeCwdSupport.js";

function fakeClient(responses: Array<{ capability: string; supported: boolean } | Error>) {
  let calls = 0;
  return {
    client: {
      request: async () => {
        const next = responses[Math.min(calls, responses.length - 1)]!;
        calls += 1;
        if (next instanceof Error) throw next;
        return next;
      },
    },
    calls: () => calls,
  };
}

test("supported=true 缓存；同连接不重复查询", async () => {
  const { client, calls } = fakeClient([
    { capability: V4_CAPABILITY_KEYS.worktreeCwd, supported: true },
  ]);
  assert.equal(await queryWorktreeCwdSupport(client as never), true);
  assert.equal(await queryWorktreeCwdSupport(client as never), true);
  assert.equal(calls(), 1);
});

test("supported=false 也缓存（旧 CLI 判死到换代）；capability 回声不符按 false", async () => {
  const negative = fakeClient([
    { capability: V4_CAPABILITY_KEYS.worktreeCwd, supported: false },
  ]);
  assert.equal(await queryWorktreeCwdSupport(negative.client as never), false);
  assert.equal(await queryWorktreeCwdSupport(negative.client as never), false);
  assert.equal(negative.calls(), 1);

  const mismatch = fakeClient([
    { capability: V4_CAPABILITY_KEYS.independentPlanState, supported: true },
  ]);
  assert.equal(await queryWorktreeCwdSupport(mismatch.client as never), false);
});

test("查询失败不缓存：下次发送重试协商", async () => {
  const { client, calls } = fakeClient([
    new Error("connection lost"),
    { capability: V4_CAPABILITY_KEYS.worktreeCwd, supported: true },
  ]);
  assert.equal(await queryWorktreeCwdSupport(client as never), false);
  assert.equal(await queryWorktreeCwdSupport(client as never), true);
  assert.equal(calls(), 2);
});