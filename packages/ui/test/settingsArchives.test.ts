// 设置页「归档管理」（spec: packages/ui/specs/settings-archives.md）。
// 分组/筛选纯函数直测 + 组件接线与文案的源码级守护。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  archiveTaskKey,
  buildArchiveGroups,
  buildArchiveProjectOptions,
  type ArchiveSort,
} from "../src/project-sidebar/archive-view.js";
import { remoteHostLabel } from "../src/project-sidebar/remoteHostLabel.js";
import zhCN from "../src/i18n/locales/zh-CN.js";
import enUS from "../src/i18n/locales/en-US.js";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const management = read("../src/project-sidebar/ArchiveManagement.tsx");
const groupCard = read("../src/project-sidebar/ArchiveGroupCard.tsx");
const hook = read("../src/project-sidebar/useArchiveManagement.ts");
const configSource = read("../src/settings/settingsPageConfig.ts");
const settingsPage = read("../src/SettingsPage.tsx");

const HOST = "host-local";

function task(overrides: Record<string, unknown> = {}) {
  return {
    taskId: "t1",
    title: "Task one",
    hostId: HOST,
    projectId: "p1",
    workspacePath: "/w/a",
    archived: true,
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_100_000,
    ...overrides,
  } as never;
}

function tree(tasks: unknown[], projects: unknown[] = []) {
  return { tasks, projects } as never;
}

test("分组：只收 archived，按 host × project 分组", () => {
  const groups = buildArchiveGroups(
    tree([
      task({ taskId: "a" }),
      task({ taskId: "b" }),
      task({ taskId: "c", archived: false }),
      task({ taskId: "d", projectId: "p2" }),
    ]),
  );
  assert.equal(groups.length, 2);
  assert.equal(groups.find((g) => g.projectId === "p1")!.tasks.length, 2);
  assert.equal(groups.find((g) => g.projectId === "p2")!.tasks.length, 1);
});

test("排序：updated 与 created 分别按对应字段倒序", () => {
  const tasks = [
    task({ taskId: "old", createdAt: 1, updatedAt: 900 }),
    task({ taskId: "new", createdAt: 500, updatedAt: 600 }),
  ];
  const byUpdated = buildArchiveGroups(tree(tasks), { sort: "updated" as ArchiveSort });
  assert.deepEqual(byUpdated[0]!.tasks.map((t) => t.taskId), ["old", "new"]);
  const byCreated = buildArchiveGroups(tree(tasks), { sort: "created" as ArchiveSort });
  assert.deepEqual(byCreated[0]!.tasks.map((t) => t.taskId), ["new", "old"]);
});

test("筛选：query 大小写不敏感，project 精确匹配分组键", () => {
  const tasks = [
    task({ taskId: "a", title: "Refactor Auth" }),
    task({ taskId: "b", title: "docs" }),
    task({ taskId: "c", projectId: "p2", title: "Refactor UI" }),
  ];
  const filtered = buildArchiveGroups(tree(tasks), { query: "refactor" });
  assert.deepEqual(
    filtered.flatMap((g) => g.tasks.map((t) => t.taskId)).sort(),
    ["a", "c"],
  );
  const byProject = buildArchiveGroups(tree(tasks), {
    project: JSON.stringify([HOST, "p2"]),
  });
  assert.deepEqual(byProject.flatMap((g) => g.tasks.map((t) => t.taskId)), ["c"]);
  // "all" 不筛。
  assert.equal(buildArchiveGroups(tree(tasks), { project: "all" }).length, 2);
});

test("项目选项不随搜索消失：未归档项目的空组也保留", () => {
  const projects = [
    { id: "p1", hostId: HOST, name: "One", deleted: false },
    { id: "p9", hostId: HOST, name: "Empty", deleted: false },
  ];
  const options = buildArchiveProjectOptions(tree([task()], projects));
  assert.equal(options.length, 2);
  assert.equal(options.find((g) => g.projectId === "p9")!.tasks.length, 0);
});

test("archiveTaskKey 用 host + identity(或路径) + taskId，避免跨主机撞键", () => {
  const a = archiveTaskKey({ hostId: "h1", workspacePath: "/w", taskId: "t" } as never);
  const b = archiveTaskKey({ hostId: "h2", workspacePath: "/w", taskId: "t" } as never);
  assert.notEqual(a, b);
  const withIdentity = archiveTaskKey({
    hostId: "h1",
    workspacePath: "/w",
    workspaceIdentity: " id ",
    taskId: "t",
  } as never);
  const plain = archiveTaskKey({
    hostId: "h1",
    workspacePath: "/w",
    workspaceIdentity: "id",
    taskId: "t",
  } as never);
  assert.equal(withIdentity, plain, "identity 需 trim 后比较");
});

test("remoteHostLabel：四种 target 各自取用户能认出的标识", () => {
  assert.equal(
    remoteHostLabel({ id: "h", target: { kind: "ssh", username: "u", host: "1.2.3.4" } } as never),
    "u@1.2.3.4",
  );
  assert.equal(
    remoteHostLabel({ id: "h", target: { kind: "docker", container: "box" } } as never),
    "box",
  );
  assert.equal(remoteHostLabel({ id: "h", target: { kind: "wsl" } } as never), "WSL");
  assert.equal(
    remoteHostLabel({ id: "h", target: { kind: "server", url: "https://s" } } as never),
    "https://s",
  );
  assert.equal(remoteHostLabel({ id: "fallback", target: null } as never), "fallback");
});

test("接线守护：分区注册、SettingsPage 分支、用既有删除命令", () => {
  assert.match(
    configSource,
    /id: "archives",\s*icon: Archive,\s*titleId: "archives\.nav",\s*groupId: "dataAndStats"/u,
  );
  assert.match(
    settingsPage,
    /activeSection === "archives" \? \([\s\S]{0,300}?<ArchiveManagement \/>/u,
  );
  // 删除走既有 deleteArchivedTasks，取消归档走既有 mutateProjectTask。
  assert.match(hook, /service\.deleteArchivedTasks\(/u);
  assert.match(hook, /mutateProjectTask\(\{ service, controller \}, task, \{/u);
  // 确认期间冻结身份集合。
  assert.match(hook, /new Map\(tasks\.filter\(\(t\) => t\.archived\)\.map\(\(t\) => \[archiveTaskKey\(t\), t\]\)\)/u);
  // 有筛选时顶部按钮文案切换。
  assert.match(management, /msg\(isFiltered \? "deleteFiltered" : "deleteAll"\)/u);
  // 空态分「完全没有」与「筛不出来」两种。
  assert.match(management, /msg\(allGroups\.length \? "noResults" : "empty"\)/u);
  // 组卡收起时不挂载行内容（上千行会拖慢全局样式重算）。
  assert.match(groupCard, /\{open \? \(/u);
});

test("文案两语言齐备（组件实际用到的键）", () => {
  const keys = [
    "archives.nav",
    "archives.title",
    "archives.deleteAll",
    "archives.deleteFiltered",
    "archives.search",
    "archives.clearSearch",
    "archives.sortLabel",
    "archives.sort.updated",
    "archives.sort.created",
    "archives.projectLabel",
    "archives.allProjects",
    "archives.unclassified",
    "archives.removedProject",
    "archives.removed",
    "archives.count",
    "archives.groupActions",
    "archives.deleteTask",
    "archives.unarchive",
    "archives.unarchiveAll",
    "archives.showMore",
    "archives.deleteTitle",
    "archives.deleteDescription",
    "archives.deleteCount",
    "archives.moreItems",
    "archives.deletedResult",
    "archives.incomplete",
    "archives.localDevice",
    "archives.reason.not-archived",
    "archives.reason.unavailable",
    "archives.working",
    "archives.result",
    "archives.loadFailed",
    "archives.retry",
    "archives.loading",
    "archives.empty",
    "archives.noResults",
  ];
  for (const key of keys) {
    assert.equal(typeof zhCN[key], "string", `zh-CN 缺 ${key}`);
    assert.equal(typeof enUS[key], "string", `en-US 缺 ${key}`);
  }
});
