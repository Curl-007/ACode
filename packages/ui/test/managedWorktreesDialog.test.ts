// 项目菜单「受管 worktree」管理弹窗（spec: packages/ui/specs/managed-worktrees-dialog.md）。
// 纯函数直测 + 接线与文案的源码级守护。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  canForceRemove,
  describeRemoveError,
  removeDisabledReason,
  worktreeName,
} from "../src/managed-worktrees/dialog-view.js";
import zhCN from "../src/i18n/locales/zh-CN.js";
import enUS from "../src/i18n/locales/en-US.js";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const dialog = read("../src/managed-worktrees/ManagedWorktreesDialog.tsx");
const row = read("../src/managed-worktrees/ManagedWorktreeRow.tsx");
const list = read("../src/managed-worktrees/useManagedWorktreeList.ts");
const body = read("../src/project-sidebar/ProjectSidebarProjectsBody.tsx");
const node = read("../src/project-sidebar/ProjectSidebarNode.tsx");

/** 只回显 id 末尾，避免测试依赖真实词典。 */
const fakeIntl = {
  formatMessage: ({ id }: { id: string }) => id.replace("git.managedWorktree.dialog.", ""),
};

const leaf = (path: string) => path.replace(/\\/g, "/").split("/").filter(Boolean).pop() ?? path;

function entry(overrides: Record<string, unknown> = {}) {
  return {
    path: "/repo/.worktrees/abcd",
    bucket: "abcd",
    sourceRoot: "/repo",
    head: "0123456789abcdef",
    branchName: "acode/task-1",
    state: "ok",
    dirty: false,
    creating: false,
    tasks: [],
    ...overrides,
  } as never;
}

test("worktreeName：<仓库名> · <bucket>，Windows 分隔符同样取叶子名", () => {
  assert.equal(worktreeName(entry(), leaf), "repo · abcd");
  assert.equal(worktreeName(entry({ sourceRoot: "C:\\Users\\x\\proj" }), leaf), "proj · abcd");
});

test("describeRemoveError：只按结构化 code 与 detail 选文案", () => {
  assert.equal(
    describeRemoveError(fakeIntl, { code: "worktree-dirty" } as never).message,
    "error.dirty",
  );
  for (const detail of ["running", "terminal", "creating", "tasks", "removing"]) {
    assert.equal(
      describeRemoveError(fakeIntl, { code: "worktree-in-use", detail } as never).message,
      `error.${detail}`,
    );
  }
  assert.equal(
    describeRemoveError(fakeIntl, { code: "session-close-failed" } as never).message,
    "error.sessionClose",
  );
  const generic = describeRemoveError(fakeIntl, { code: "git-failed", detail: "boom" } as never);
  assert.equal(generic.message, "error.generic");
  assert.equal(generic.detail, "boom", "未识别 code 要带出 detail 便于排查");
  // 未识别 code 且无 detail 时把 code 当 detail，不能空。
  assert.equal(describeRemoveError(fakeIntl, { code: "git-failed" } as never).detail, "git-failed");
});

test("force 只在「有改动且没有任务使用」时为真", () => {
  assert.equal(canForceRemove(entry({ dirty: true, tasks: [] })), true);
  assert.equal(canForceRemove(entry({ dirty: true, tasks: [{ taskId: "t" }] })), false);
  assert.equal(canForceRemove(entry({ dirty: false, tasks: [] })), false);
  // dirty 为 null（目录缺失）不算有改动。
  assert.equal(canForceRemove(entry({ dirty: null, tasks: [] })), false);
});

test("删除禁用原因：有改动且有任务在使用", () => {
  assert.equal(
    removeDisabledReason(entry({ dirty: true, tasks: [{ taskId: "t" }] }), fakeIntl),
    "error.dirty",
  );
  assert.equal(removeDisabledReason(entry({ dirty: true, tasks: [] }), fakeIntl), undefined);
  assert.equal(
    removeDisabledReason(entry({ dirty: false, tasks: [{ taskId: "t" }] }), fakeIntl),
    undefined,
  );
});

test("读取状态机：只采纳最后一次请求，读取期间保留上一次结果", () => {
  assert.match(list, /const sequence = useRef\(0\);/);
  assert.match(list, /if \(current !== sequence\.current\) return;/);
  // 重新读取不清空 groups，避免列表闪空。
  assert.match(
    list,
    /setState\(\(previous\) => \(\{ \.\.\.previous, loading: true, error: null \}\)\)/,
  );
  // 卸载后不再写入状态。
  assert.match(list, /sequence\.current \+= 1;/);
  // 服务固定从 base services 取（远端 tab 下 useServices 指向远端）。
  assert.match(list, /useOptionalBaseWorkspaceServices\(\)\?\.managedWorktreeService/);
});

test("弹窗动作：删除后重新读取、确认框在删除中不可关闭", () => {
  assert.match(dialog, /await service\.removeWorktree\(\{/);
  assert.match(dialog, /canForceRemove\(target\) \? \{ force: true \} : \{\}/);
  assert.match(dialog, /await reload\(\);/);
  assert.match(dialog, /if \(!open && !removing\) setConfirming\(null\);/);
  assert.match(dialog, /event\.preventDefault\(\);/);
  // 读取、删除、清理都走 Host，不在 UI 侧推算。
  assert.doesNotMatch(dialog, /setGroups\(/);
});

test("行渲染：missing 只给清理，creating 不显示删除", () => {
  assert.match(row, /const missing = worktree\.state === "missing";/);
  assert.match(row, /data-testid="managed-worktree-prune"/);
  assert.match(row, /\{worktree\.creating \? null : \(/);
  assert.match(row, /disabledReason=\{removeDisabledReason\(worktree, intl\)\}/);
});

test("入口条件：本地桌面 + Host 提供服务 + 本机项目", () => {
  assert.match(body, /const canManageWorktrees = Boolean\(managedWorktreeService && isDesktop\);/);
  assert.match(body, /onOpenWorktrees=\{canManageWorktrees \? setWorktreeProject : undefined\}/);
  assert.match(node, /onOpenWorktrees && !remoteHost && project\.hostId === "local"/);
  assert.match(node, /label: msg\("worktrees"\)/);
  // 是否 Git 仓库不作为入口条件，交给弹窗空态。
  assert.doesNotMatch(body, /isGitRepository|isRepo/);
});

test("文案两语言齐备（弹窗实际用到的键）", () => {
  const keys = [
    "title",
    "description",
    "empty",
    "loadFailed",
    "prune",
    "pruneFailed",
    "missing",
    "dirty",
    "noTasks",
    "detached",
    "openTask",
    "untitledTask",
    "archived",
    "delete",
    "openInEditorFailed",
    "confirm.title",
    "confirm.directory",
    "confirm.ignored",
    "confirm.discardChanges",
    "confirm.tasks",
    "error.dirty",
    "error.running",
    "error.terminal",
    "error.creating",
    "error.tasks",
    "error.removing",
    "error.sessionClose",
    "error.generic",
  ];
  for (const key of keys) {
    const id = `git.managedWorktree.dialog.${key}`;
    assert.equal(typeof zhCN[id], "string", `zh-CN 缺 ${id}`);
    assert.equal(typeof enUS[id], "string", `en-US 缺 ${id}`);
  }
  for (const id of ["common.loading", "common.retry", "common.cancel", "common.delete"]) {
    assert.equal(typeof zhCN[id], "string", `zh-CN 缺 ${id}`);
    assert.equal(typeof enUS[id], "string", `en-US 缺 ${id}`);
  }
  assert.equal(typeof zhCN["project.worktrees"], "string");
  assert.equal(typeof enUS["project.worktrees"], "string");
});
