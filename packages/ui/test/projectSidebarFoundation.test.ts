// B2 项目侧栏基础层（spec: apps/acode-cli/specs/project-sidebar-port.md §5）。
// 覆盖：项目顺序保留手动位置、归档分组按项目与时间、分组投影只读树、分组键身份一致。
import { test } from "node:test";
import assert from "node:assert/strict";
import { reconcileProjectOrder, moveProjectOrder } from "../src/project-sidebar/projectOrder.js";
import {
  archiveTaskKey,
  buildArchiveGroups,
  buildArchiveProjectOptions,
} from "../src/project-sidebar/archive-view.js";
import {
  projectGroupedNodes,
  taskGroupKey,
} from "../src/project-sidebar/grouped-view.js";
import type { ProjectTask, ProjectTree } from "../src/project-sidebar/contract.js";

test("项目顺序：未记录的项目按目录顺序前插，已记录（含离线）保留手动位置", () => {
  const saved = ["a", "b", "c"];
  assert.deepEqual(reconcileProjectOrder(saved, ["a", "b", "c", "d"]), ["d", "a", "b", "c"]);
  // c 暂时离线：仍保留原位置，不丢。
  assert.deepEqual(reconcileProjectOrder(saved, ["a", "b"]), ["a", "b", "c"]);
});

test("项目顺序：拖动只在同组内重排，组外项原位不动", () => {
  const saved = ["a", "x", "b", "y"];
  const section = ["a", "b"];
  assert.deepEqual(moveProjectOrder(saved, section, "b", "a"), ["b", "x", "a", "y"]);
  // 不同组之间拖动无效。
  assert.deepEqual(moveProjectOrder(saved, section, "a", "y"), saved);
});

test("项目顺序：入口升级按 entryId 原位换键，不追加到末尾", () => {
  const key = JSON.stringify(["old", "proj-1"]);
  const upgraded = JSON.stringify(["new", "proj-1"]);
  const result = reconcileProjectOrder([key, "other"], [], new Map([["proj-1", upgraded]]));
  assert.deepEqual(result, [upgraded, "other"]);
});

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

function tree(overrides: Partial<ProjectTree> = {}): ProjectTree {
  return { projects: [], tasks: [], ...overrides } as ProjectTree;
}

test("归档：只收已归档任务，按项目分组并按时间倒序", () => {
  const groups = buildArchiveGroups(
    tree({
      tasks: [
        task({ taskId: "t1", archived: true, updatedAt: 100 }),
        task({ taskId: "t2", archived: true, updatedAt: 300 }),
        task({ taskId: "t3", archived: false, updatedAt: 500 }),
      ],
    }),
  );
  assert.equal(groups.length, 1);
  assert.deepEqual(
    groups[0]!.tasks.map((item) => item.taskId),
    ["t2", "t1"],
  );
});

test("归档：搜索与项目过滤只影响结果，不影响项目选项", () => {
  const full = tree({
    projects: [{ id: "p1", hostId: "local", name: "P1", deleted: false } as never],
    tasks: [task({ taskId: "t1", archived: true, title: "alpha" })],
  });
  assert.equal(buildArchiveGroups(full, { query: "nomatch" }).length, 0);
  // 项目选项保留（否则筛选下拉会随搜索消失）。
  assert.equal(buildArchiveProjectOptions(full).length, 1);
});

test("归档：软删项目不出现在选项里，但它的归档任务仍分组", () => {
  const softDeleted = tree({
    projects: [{ id: "p1", hostId: "local", name: "P1", deleted: true } as never],
    tasks: [task({ taskId: "t1", archived: true })],
  });
  assert.equal(buildArchiveProjectOptions(softDeleted).length, 1, "归档任务仍成组");
  const empty = tree({
    projects: [{ id: "p1", hostId: "local", name: "P1", deleted: true } as never],
    tasks: [],
  });
  assert.equal(buildArchiveProjectOptions(empty).length, 0, "无任务且已删的项目不入选项");
});

test("归档键用身份优先，同路径不同 identity 不合并", () => {
  const local = task({ taskId: "t1" });
  const remote = task({ taskId: "t1", workspaceIdentity: "ssh://h/w" });
  assert.notEqual(archiveTaskKey(local), archiveTaskKey(remote));
});

test("分组键与归档键口径一致（identity 优先）", () => {
  const local = task({ taskId: "t1" });
  const remote = task({ taskId: "t1", workspaceIdentity: "ssh://h/w" });
  assert.notEqual(taskGroupKey(local), taskGroupKey(remote));
  assert.equal(
    taskGroupKey({ workspacePath: "/w", workspaceIdentity: " ssh://h/w ", taskId: "t1" }),
    taskGroupKey(remote),
    "identity 去空白后一致",
  );
});

test("分组投影：只收树里可见的任务，结构里的不可见成员不补行", () => {
  const rows = projectGroupedNodes(
    [task({ taskId: "t1" }), task({ taskId: "t2", archived: true })],
    {
      groups: [{ id: "g1", title: "G1", color: "blue", createdAt: 0, updatedAt: 0 }],
      members: [
        { groupId: "g1", workspaceKey: "/w", workspacePath: "/w", taskId: "t1", sortOrder: 0, addedAt: 0 },
        { groupId: "g1", workspaceKey: "/w", workspacePath: "/w", taskId: "t2", sortOrder: 1, addedAt: 0 },
      ],
      topLevelOrders: [{ type: "group", groupId: "g1", sortOrder: 0 }],
    },
    new Set(),
  );
  assert.deepEqual(
    rows.map((row) => row.type),
    ["group", "task"],
  );
  assert.equal(rows[1]!.type === "task" ? rows[1]!.task.taskId : "", "t1");
});

test("分组投影：折叠只保留表头，空组给 empty 行", () => {
  const structure = {
    groups: [{ id: "g1", title: "G1", color: "blue" as const, createdAt: 0, updatedAt: 0 }],
    members: [],
    topLevelOrders: [{ type: "group" as const, groupId: "g1", sortOrder: 0 }],
  };
  const expanded = projectGroupedNodes([], structure, new Set());
  assert.deepEqual(expanded.map((row) => row.type), ["group", "empty"]);
  const collapsed = projectGroupedNodes([], structure, new Set(["g1"]));
  assert.deepEqual(collapsed.map((row) => row.type), ["group"]);
});
