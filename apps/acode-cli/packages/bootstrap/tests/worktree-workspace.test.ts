// 会话 cwd 与 workspace 分离（上游 v4 A1，specs/managed-worktree-port.md §6.3）。
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { test } from "node:test";
import {
  buildWorkspaceRef,
  resolveResumeWorkspaceRef,
  WORKTREE_CWD_LOCAL_ONLY,
  workspaceRefWithCwd,
  WorktreeCwdLocalOnlyError,
} from "../src/acode-protocol-v4/workspace.js";

const PROJECT = resolve("/projects/repo");
const WORKTREE = resolve("/data/.acode/worktrees/0a3f/repo");

test("workspaceRefWithCwd：本地 workspace 身份不变，执行路径换成 cwd", () => {
  const workspace = buildWorkspaceRef({ workspacePath: PROJECT });
  const overridden = workspaceRefWithCwd(workspace, WORKTREE);
  assert.equal(overridden.workspaceKey, PROJECT);
  assert.equal(overridden.workspacePath, WORKTREE);
  assert.equal(overridden.workspaceIdentity, undefined);
});

test("workspaceRefWithCwd：远程 identity / remote: key 结构化拒绝", () => {
  const remote = buildWorkspaceRef({
    workspaceIdentity: "remote:wsl:Ubuntu:/home/user/repo",
    workspacePath: "/home/user/repo",
  });
  assert.throws(
    () => workspaceRefWithCwd(remote, WORKTREE),
    (error: Error) =>
      error instanceof WorktreeCwdLocalOnlyError && error.reasonCode === WORKTREE_CWD_LOCAL_ONLY,
  );
  const remoteKeyOnly = { workspaceKey: "remote:ssh:host:/srv/repo", workspacePath: "/srv/repo" };
  assert.throws(() => workspaceRefWithCwd(remoteKeyOnly, WORKTREE), WorktreeCwdLocalOnlyError);
});

test("resolveResumeWorkspaceRef：请求路径与持久化目录不同 → 执行路径取持久化 cwd（worktree 任务）", () => {
  const requested = buildWorkspaceRef({ workspacePath: PROJECT });
  const resumed = resolveResumeWorkspaceRef(requested, { directory: WORKTREE, path: WORKTREE });
  assert.equal(resumed.workspaceKey, PROJECT);
  assert.equal(resumed.workspacePath, WORKTREE);
});

test("resolveResumeWorkspaceRef：同目录沿用请求路径；无请求按存储重建（含 identity）", () => {
  const requested = buildWorkspaceRef({ workspacePath: PROJECT });
  const same = resolveResumeWorkspaceRef(requested, { directory: PROJECT, path: PROJECT });
  assert.equal(same, requested);

  const rebuilt = resolveResumeWorkspaceRef(undefined, {
    workspaceID: "remote:wsl:Ubuntu:/home/user/repo",
    directory: "/home/user/repo",
  });
  assert.equal(rebuilt.workspaceIdentity, "remote:wsl:Ubuntu:/home/user/repo");
  assert.equal(rebuilt.workspacePath, "/home/user/repo");
});

test("resolveResumeWorkspaceRef：远程请求保持原行为（identity 优先，不改路径）", () => {
  const requested = buildWorkspaceRef({
    workspaceIdentity: "remote:wsl:Ubuntu:/home/user/repo",
    workspacePath: "/home/user/repo",
  });
  const resumed = resolveResumeWorkspaceRef(requested, { directory: "/other/dir" });
  assert.equal(resumed, requested);
});

test("resolveResumeWorkspaceRef：stored.path 优先于 directory（cwd 创建后不变）", () => {
  const resumed = resolveResumeWorkspaceRef(undefined, {
    directory: PROJECT,
    path: WORKTREE,
  });
  assert.equal(resumed.workspacePath, WORKTREE);
});