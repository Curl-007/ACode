// B2 项目侧栏 owner 层（spec: apps/acode-cli/specs/project-sidebar-port.md §4/§5）。
// 覆盖：归档清理只认明确状态转换、读取期间已导航的任务不清理、首发目标只在真实行到达后提交、
// 引用稳定性判断、Controller 目录/来源修订号分离。
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  collectArchivedTaskCleanups,
  collectPrimaryRootChanges,
  sameAvailability,
  sameOnlineHostIds,
  sameReadErrors,
  selectConfirmedCommitTargets,
} from "../src/project-sidebar/project-tree-apply.js";
import { getWindowControllerTaskListRegistry } from "../src/v4/windowControllerTaskListRegistry.js";
import { collectRemoteProjectEntryCandidates } from "../src/project-sidebar/useRemoteProjectEntrySync.js";
import type { ProjectTask, ProjectTree } from "../src/project-sidebar/contract.js";

function task(overrides: Partial<ProjectTask> = {}): ProjectTask {
  return {
    taskId: "t1",
    hostId: "local",
    workspacePath: "/w",
    title: "Task",
    projectId: "p1",
    archived: false,
    pinned: false,
    createdAt: 100,
    updatedAt: 200,
    ...overrides,
  } as ProjectTask;
}

function tree(tasks: ProjectTask[], projects: unknown[] = []): ProjectTree {
  return { projects, tasks } as ProjectTree;
}

test("归档清理：只收 false→true，首次已归档不算归档事件", () => {
  const previous = { tree: tree([task({ archived: false })]), errors: new Map() };
  const cleanups = collectArchivedTaskCleanups({
    previous,
    next: tree([task({ archived: true })]),
    navigatedDuringRead: new Set(),
  });
  assert.equal(cleanups.length, 1);
  assert.equal(cleanups[0]!.navigated, false);

  const firstSeen = collectArchivedTaskCleanups({
    previous: null,
    next: tree([task({ archived: true })]),
    navigatedDuringRead: new Set(),
  });
  assert.equal(firstSeen.length, 0, "首次已归档不清理");
});

test("归档清理：读取期间已导航打开的任务标记 navigated，由调用方跳过", () => {
  const previous = { tree: tree([task({ archived: false })]), errors: new Map() };
  const navigatedDuringRead = new Set([JSON.stringify(["/w", "t1"])]);
  const cleanups = collectArchivedTaskCleanups({
    previous,
    next: tree([task({ archived: true })]),
    navigatedDuringRead,
  });
  assert.equal(cleanups[0]!.navigated, true);
});

test("归档清理：同路径不同身份不互相触发", () => {
  const previous = {
    tree: tree([task({ archived: false, workspaceIdentity: "ssh://h/w" })]),
    errors: new Map(),
  };
  const cleanups = collectArchivedTaskCleanups({
    previous,
    next: tree([task({ archived: true })]),
    navigatedDuringRead: new Set(),
  });
  assert.equal(cleanups.length, 0);
});

test("首发提交：真实行未到达前不提交，到达后按身份匹配提交", () => {
  const pending = [
    { target: { workspacePath: "/w", taskId: "t1" } },
    { target: { workspacePath: "/w", taskId: "t2" } },
  ];
  assert.deepEqual(selectConfirmedCommitTargets(pending, tree([])), []);
  const confirmed = selectConfirmedCommitTargets(pending, tree([task({ taskId: "t1" })]));
  assert.equal(confirmed.length, 1);
  assert.equal(confirmed[0]!.target.taskId, "t1");
});

test("引用稳定性：内容不变返回 true，任何字段变化返回 false", () => {
  const errors = new Map([["host-a", "boom"]]);
  assert.equal(sameReadErrors(errors, new Map([["host-a", "boom"]])), true);
  assert.equal(sameReadErrors(errors, new Map([["host-a", "other"]])), false);
  assert.equal(sameReadErrors(errors, new Map()), false);

  assert.equal(sameOnlineHostIds(new Set(["local"]), new Set(["local"])), true);
  assert.equal(sameOnlineHostIds(new Set(["local"]), new Set(["local", "host-b"])), false);

  const availability = new Map([["p1", { online: true }]]);
  assert.equal(sameAvailability(availability, new Map([["p1", { online: true }]])), true);
  assert.equal(sameAvailability(availability, new Map([["p1", { online: false }]])), false);
});

test("主目录状态变化：只报有前值的项目", () => {
  const project = { id: "p1", hostId: "local", primaryRootStatus: "ok" };
  const previous = {
    tree: tree([], [{ ...project, primaryRootStatus: "missing" }]),
    errors: new Map(),
  };
  const changes = collectPrimaryRootChanges(previous, tree([], [project]));
  assert.equal(changes.length, 1);
  assert.equal(changes[0]!.previous, "missing");
  assert.equal(collectPrimaryRootChanges(null, tree([], [project])).length, 0);
});

/** 最小 Controller 假体：只回放我们投递的 frame。 */
function fakeController() {
  const listeners = new Set<(frame: unknown) => void>();
  return {
    onDynamicControllerFrame: () => (listener: (frame: unknown) => void) => {
      listeners.add(listener);
      return { dispose: () => listeners.delete(listener) };
    },
    subscribeControllerV4: async () => ({ ack: { subscriptionId: "sub-1" } }),
    unsubscribeControllerV4: async () => {},
    resyncControllerV4: async () => ({}),
    listTaskList: async () => ({ items: [] }),
    emit(frame: unknown) {
      for (const listener of listeners) listener(frame);
    },
  };
}

const snapshotFrame = (tasks: unknown[]) => ({
  topic: "controller/tasks-index",
  subscriptionId: "sub-1",
  logEpoch: 1,
  fromSeq: 0,
  toSeq: 1,
  payload: { kind: "snapshot", snapshot: { tasks } },
});

test("Controller 修订号：快照同时推进目录与来源，活动 delta 都不推进", async () => {
  const controller = fakeController();
  const registry = getWindowControllerTaskListRegistry(controller as never);
  const unsubscribe = registry.subscribe(() => {});
  await Promise.resolve();
  await Promise.resolve();

  const meta = (taskId: string) => ({ taskId, workspacePath: "/w" });
  const row = (
    lastActivityAt: number,
    membership = { pinned: false, archived: false, active: true },
  ) => ({
    address: { workspacePath: "/w", taskId: "t1" },
    meta: meta("t1"),
    membership,
    sourceAvailability: "online",
    liveStatus: "running",
    activity: { phase: "running", lastActivityAt, hasBackgroundWork: false },
  });
  controller.emit(snapshotFrame([row(1)]));
  const directory = registry.getDirectoryRevision();
  const source = registry.getSourceRevision();
  assert.ok(directory > 0 && source > 0);
  assert.equal(registry.readActivities()[0]!.activity.lastActivityAt, 1);

  // 仅活动变化：两个修订号都不动，但活动投影要更新。
  controller.emit({
    ...snapshotFrame([]),
    fromSeq: 1,
    toSeq: 2,
    payload: { kind: "delta", deltas: [{ op: "task.upserted", task: row(2) }] },
  });
  assert.equal(registry.getDirectoryRevision(), directory);
  assert.equal(registry.getSourceRevision(), source);
  assert.equal(registry.readActivities().length, 1);
  assert.equal(registry.readActivities()[0]!.activity.lastActivityAt, 2);

  // 归属变化推进目录修订；来源上下线推进来源修订。
  controller.emit({
    ...snapshotFrame([]),
    fromSeq: 2,
    toSeq: 3,
    payload: {
      kind: "delta",
      deltas: [
        { op: "task.upserted", task: row(3, { pinned: true, archived: false, active: true }) },
      ],
    },
  });
  assert.ok(registry.getDirectoryRevision() > directory);
  assert.equal(registry.getSourceRevision(), source);

  // 离线来源不进入活动投影：不能把断线前的状态当成当前活动。
  controller.emit({
    ...snapshotFrame([]),
    fromSeq: 3,
    toSeq: 4,
    payload: {
      kind: "delta",
      deltas: [
        {
          op: "task.upserted",
          task: {
            ...row(4, { pinned: true, archived: false, active: true }),
            sourceAvailability: "offline",
          },
        },
      ],
    },
  });
  assert.ok(registry.getSourceRevision() > source);
  assert.equal(registry.readActivities().length, 0);

  unsubscribe();
});

// ── B2-b：远端 tab 投影为项目层入口 ─────────────────────────────────────────
test("远端入口投影：只收已连接且带身份的远端 tab", () => {
  const tabs = [
    { kind: "workspace", workspacePath: "/local", remoteSessionId: "s1" },
    { kind: "workspace", workspacePath: "/w", workspaceIdentity: "remote:ssh:h:22:u:/w" },
    {
      kind: "workspace",
      workspacePath: "/w",
      workspaceIdentity: "remote:ssh:h:22:u:/w",
      remoteSessionId: "s2",
      remoteTarget: { kind: "ssh", host: "h", username: "u" },
    },
    { kind: "settings", workspacePath: "" },
  ];
  const pending = collectRemoteProjectEntryCandidates(tabs as never, new Set());
  assert.equal(pending.length, 1);
  assert.equal(pending[0]!.hostId, "remote:ssh:h:22:u");
  assert.equal(pending[0]!.workspacePath, "/w");
});

test("远端入口投影：已登记的键不重复提交，同设备不同目录各一条", () => {
  const base = {
    kind: "workspace" as const,
    workspacePath: "/w",
    workspaceIdentity: "remote:ssh:h:22:u:/w",
    remoteSessionId: "s2",
    remoteTarget: { kind: "ssh" as const, host: "h", username: "u" },
  };
  const other = { ...base, workspacePath: "/x", workspaceIdentity: "remote:ssh:h:22:u:/x" };
  const key = "remote:ssh:h:22:u|remote:ssh:h:22:u:/w";
  assert.equal(
    collectRemoteProjectEntryCandidates([base, other], new Set([key])).length,
    1,
    "同一设备另一目录仍要登记",
  );
  assert.equal(
    collectRemoteProjectEntryCandidates([base], new Set([key])).length,
    0,
    "已登记的同一 workspace 不再提交",
  );
});
