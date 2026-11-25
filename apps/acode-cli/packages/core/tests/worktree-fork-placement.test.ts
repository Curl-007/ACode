// 受管 worktree fork 放置与权限迁移（上游 v4 A1，specs/managed-worktree-port.md §6.4）。
// buildForkedSessionInput / migrateForkPermissionToWorkspace 导出供测试（先例：
// SELECTION_SIDE_CHAT_BOUNDARY 的「导出供测试」处置）。
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createProjectId,
  createSessionId,
  createTraceId,
  type SessionInfo,
} from "@acode/contracts";
import type { AgentRuntimeInternal } from "../src/runtime/internal.js";
import {
  buildForkedSessionInput,
  migrateForkPermissionToWorkspace,
} from "../src/runtime/methods/session-fork.js";

const PARENT_DIR = "/repos/project";
const WORKTREE_DIR = "/data/.acode/worktrees/ab12/project";

function parentSession(overrides: Partial<SessionInfo> = {}): SessionInfo {
  return {
    id: createSessionId(),
    projectID: createProjectId("project"),
    taskType: "interactive",
    slug: "parent",
    directory: PARENT_DIR,
    path: PARENT_DIR,
    title: "Parent task",
    version: "1",
    time: { created: 1, updated: 1 },
    ...overrides,
  } as SessionInfo;
}

function runtimeStub(): AgentRuntimeInternal {
  return {
    sessionId: createSessionId(),
    rootTraceContext: { traceId: createTraceId() },
  } as unknown as AgentRuntimeInternal;
}

const targetCwd = {
  directory: WORKTREE_DIR,
  projectID: createProjectId("project"),
  worktreeCreation: {
    path: WORKTREE_DIR,
    sha: "a".repeat(40),
    ref: null,
    output: "Worktree created",
  },
};

describe("worktree fork placement", () => {
  it("targetCwd：child 目录=worktree、projectID=派生项目、workspaceID 沿用父会话", () => {
    const parent = parentSession({ workspaceID: "ws-1" as never });
    const input = buildForkedSessionInput(
      runtimeStub(),
      parent,
      createSessionId(),
      "fork",
      undefined,
      targetCwd,
    );
    assert.equal(input.directory, WORKTREE_DIR);
    assert.equal(input.path, WORKTREE_DIR);
    assert.equal(input.projectID, targetCwd.projectID);
    assert.equal(input.workspaceID, parent.workspaceID);
    assert.equal(input.taskType, "fork");
  });

  it("无 targetCwd：普通 fork 保持父目录与父项目（回归保护）", () => {
    const parent = parentSession();
    const input = buildForkedSessionInput(runtimeStub(), parent, createSessionId());
    assert.equal(input.directory, PARENT_DIR);
    assert.equal(input.projectID, parent.projectID);
    assert.deepEqual(input.permission, parent.permission);
  });

  it("targetCwd：allow 规则被剥离，deny/ask 与 mode 原样保留", () => {
    const parent = parentSession({
      permission: {
        version: 1,
        mode: "default",
        allow: [{ toolName: "Bash", ruleContent: "npm test" }],
        deny: [{ toolName: "Bash", ruleContent: "rm -rf" }],
        ask: [{ toolName: "Edit" }],
      },
    });
    const input = buildForkedSessionInput(
      runtimeStub(),
      parent,
      createSessionId(),
      "fork",
      undefined,
      targetCwd,
    );
    assert.ok(input.permission);
    assert.equal("allow" in input.permission!, false);
    assert.deepEqual(input.permission!.deny, parent.permission!.deny);
    assert.deepEqual(input.permission!.ask, parent.permission!.ask);
    assert.equal(input.permission!.mode, "default");
    assert.equal(input.permission!.version, 1);
  });
});

describe("migrateForkPermissionToWorkspace", () => {
  it("undefined 与无 allow 的 ruleset 原样返回", () => {
    assert.equal(migrateForkPermissionToWorkspace(undefined), undefined);
    const denyOnly = { deny: [{ toolName: "Bash" }] };
    assert.equal(migrateForkPermissionToWorkspace(denyOnly), denyOnly);
  });

  it("allow 为空数组也剥离（新目录不继承任何路径绑定授权）", () => {
    const migrated = migrateForkPermissionToWorkspace({ allow: [], mode: "yolo" });
    assert.deepEqual(migrated, { mode: "yolo" });
  });
});