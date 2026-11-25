// 受管 worktree 卸载前的驻留会话释放（上游 v4 A1，specs/managed-worktree-port.md）。
// busy 整批不释放；目录包含判定按 resolve+relative（win32 大小写等价由 path 库承担）。
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { test } from "node:test";
import { releaseSessionsUnderDirectory } from "../src/acode-protocol-v4/session-release.js";
import type { ACodeProtocolAgentServerContext } from "../src/acode-protocol-v4/server-types.js";

const ROOT = resolve("/data/.acode/worktrees/0a3f/repo");

function record(workspacePath: string, busy: boolean) {
  return {
    workspace: { workspacePath },
    persistence: "immediate",
    updatedAt: 1,
    ...(busy ? { activeAbortController: new AbortController() } : {}),
    app: {
      close: async () => {},
      runtime: { hasResidencyBlockingWork: () => false },
    },
    eventStore: { deleteSession: async () => {} },
  };
}

function context(records: Record<string, ReturnType<typeof record>>) {
  const sessions = new Map(Object.entries(records));
  return {
    sessions,
    v4Interactions: { hasPendingForSession: () => false },
    v4Gateway: {
      assertSessionRuntimeDeactivatable: () => {},
      deactivateSession: () => {},
      hasResidencyBlockingCommands: () => false,
      hasConversationSubscribers: () => false,
    },
  } as unknown as ACodeProtocolAgentServerContext;
}

test("目录内空闲会话全部去激活并从注册表摘除", async () => {
  const ctx = context({
    "s-in": record(resolve(ROOT, "sub"), false),
    "s-root": record(ROOT, false),
    "s-out": record(resolve("/projects/repo"), false),
  });
  const result = await releaseSessionsUnderDirectory(ctx, { directory: ROOT });
  assert.deepEqual([...result.released].sort(), ["s-in", "s-root"]);
  assert.deepEqual(result.busy, []);
  assert.equal(ctx.sessions.has("s-in"), false);
  assert.equal(ctx.sessions.has("s-root"), false);
  assert.equal(ctx.sessions.has("s-out"), true);
});

test("任一会话 busy → 整批不释放，返回 busy 清单", async () => {
  const ctx = context({
    "s-idle": record(ROOT, false),
    "s-busy": record(resolve(ROOT, "sub"), true),
  });
  const result = await releaseSessionsUnderDirectory(ctx, { directory: ROOT });
  assert.deepEqual(result.released, []);
  assert.deepEqual(result.busy, ["s-busy"]);
  assert.equal(ctx.sessions.has("s-idle"), true);
  assert.equal(ctx.sessions.has("s-busy"), true);
});

test("目录外/前缀相似目录不误伤；空目录幂等成功", async () => {
  const ctx = context({
    "s-sibling": record(resolve("/data/.acode/worktrees/0a3f/repo-other"), false),
  });
  const result = await releaseSessionsUnderDirectory(ctx, { directory: ROOT });
  assert.deepEqual(result, { released: [], busy: [] });
  assert.equal(ctx.sessions.has("s-sibling"), true);
});