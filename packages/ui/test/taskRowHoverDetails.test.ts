// Modified by ACode: ported from zai-org/ZCode v4.0.0 with local modifications.
// 会话行悬停详情卡（spec: packages/ui/specs/task-row-hover-details.md）。
// 纯函数直测 + 挂载点与 i18n 的源码级守护。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  CHANGE_PARTS_EMPTY,
  HOVER_OPEN_DELAY_MS,
  changePartTone,
  formatChangeParts,
  isRemoteTask,
  taskDisplayPath,
  taskRowIdentityKind,
  workspaceLeafLabel,
} from "../src/task-row-hover/taskRowHoverView.js";
import zhCN from "../src/i18n/locales/zh-CN.js";
import enUS from "../src/i18n/locales/en-US.js";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const card = read("../src/task-row-hover/TaskRowIdentityHoverCard.tsx");
const item = read("../src/TaskListItem.tsx");
const grouped = read("../src/workspace-grouped-tasks/task-row.tsx");

test("图标语义：远端优先于 worktree，普通项目回退 folder", () => {
  assert.equal(taskRowIdentityKind({ workspaceIdentity: "h1:/w" } as never), "remote");
  assert.equal(
    taskRowIdentityKind({ workspaceIdentity: "  ", worktreeRoot: "/a/b" } as never),
    "worktree",
    "空白 identity 不算远端",
  );
  assert.equal(taskRowIdentityKind({} as never), "folder");
  // 远端任务同时有 worktreeRoot 时仍显示 Cloud。
  assert.equal(
    taskRowIdentityKind({ workspaceIdentity: "h1:/w", worktreeRoot: "/a/b" } as never),
    "remote",
  );
});

test("isRemoteTask 与图标语义同源", () => {
  assert.equal(isRemoteTask({ workspaceIdentity: "h1:/w" } as never), true);
  assert.equal(isRemoteTask({ workspaceIdentity: " " } as never), false);
  assert.equal(isRemoteTask({} as never), false);
});

test("展示路径优先 cwd：worktree 任务的 workspacePath 是项目主目录", () => {
  assert.equal(
    taskDisplayPath({ workspacePath: "/proj", cwd: "/proj/.acode/wt/abcd/repo" } as never),
    "/proj/.acode/wt/abcd/repo",
  );
  // 无 cwd 时回退 workspacePath（非 worktree 任务）。
  assert.equal(taskDisplayPath({ workspacePath: "/proj" } as never), "/proj");
});

test("变更统计：只输出非零项，全零或无统计返回同一个空常量", () => {
  assert.deepEqual(formatChangeParts({ added: 12, removed: 3 } as never), ["+12", "-3"]);
  assert.deepEqual(formatChangeParts({ added: 0, removed: 7 } as never), ["-7"]);
  assert.deepEqual(formatChangeParts({ added: 5, removed: 0 } as never), ["+5"]);
  assert.equal(formatChangeParts({ added: 0, removed: 0 } as never), CHANGE_PARTS_EMPTY);
  assert.equal(formatChangeParts(null), CHANGE_PARTS_EMPTY);
  assert.equal(formatChangeParts(undefined), CHANGE_PARTS_EMPTY);
  assert.equal(CHANGE_PARTS_EMPTY.length, 0, "空常量必须不可变且为空");
});

test("变更片段颜色由前缀决定，调用方不自己猜", () => {
  assert.equal(changePartTone("+12"), "added");
  assert.equal(changePartTone("-3"), "removed");
});

test("行内显示名取叶子目录，Windows 分隔符与尾部分隔符都兼容", () => {
  assert.equal(workspaceLeafLabel("/a/b/proj"), "proj");
  assert.equal(workspaceLeafLabel("C:\\Users\\x\\proj"), "proj");
  assert.equal(workspaceLeafLabel("/a/b/proj/"), "proj");
});

test("卡片：延迟常量、只在打开后挂载内容、Git 只查一次", () => {
  assert.equal(HOVER_OPEN_DELAY_MS, 300);
  assert.match(card, /\{open \? \(/);
  assert.match(
    card,
    /onPointerEnter=\{\(event\) => \{\s*event\.preventDefault\(\);\s*\/\/ 触屏点击也会合成 pointerenter/,
  );
  // 关闭即卸载内容，快照随组件销毁丢弃。
  assert.match(card, /onPointerLeave=\{leave\}/);
  // 卡片内右键不冒泡到列表的 ContextMenuTrigger。
  assert.match(card, /onContextMenu=\{\(event\) => \{[\s\S]{0,200}?event\.stopPropagation\(\);/);
  // 任务切换/禁用/卸载时撤销浮层。
  assert.match(card, /\[disabled, task\.taskId, task\.workspaceIdentity, task\.workspacePath\]/);
});

test("卡片：本地固定 base services，远端才用 resolution", () => {
  assert.match(card, /const services = useBaseWorkspaceServices\(\);/);
  assert.match(
    card,
    /useWorkspaceServicesResolution\(\s*task\.workspacePath,\s*remoteSessionId,\s*task\.workspaceIdentity,/,
  );
  // 断连不发 RPC：直接显示原始路径。
  assert.match(card, /rpcReady \? \(/);
  // Git 查询被 enabled 门控（远端未连接时不查）。
  assert.match(card, /if \(!enabled\) return;/);
  assert.match(card, /getRepositorySummary\(\{ workspacePath: gitWorkspacePath \}\)/);
});

test("挂载点：任务行在非触屏挂载，分组行替换原 Tooltip", () => {
  assert.match(item, /isHoverNone \? \(\s*taskRow\s*\) : \(\s*<TaskRowIdentityHoverCard/);
  assert.match(
    grouped,
    /<TaskRowIdentityHoverCard[\s\S]{0,300}?<ContextMenuTrigger asChild>\{interactiveTaskRow\}<\/ContextMenuTrigger>/,
  );
  // 分组行不再保留单行 Tooltip（+/- 已并入卡片）。
  assert.doesNotMatch(grouped, /TooltipContent/);
  assert.doesNotMatch(grouped, /formatGroupedTaskHoverChangeParts/);
  // 拖拽期间仍不挂载卡片。
  assert.match(grouped, /\{tooltipsDisabled \? \(/);
});

test("文案两语言齐备（卡片实际用到的键）", () => {
  for (const id of ["git.head.detached", "git.branchSwitcher.label", "git.managedWorktree.name"]) {
    assert.equal(typeof zhCN[id], "string", `zh-CN 缺 ${id}`);
    assert.equal(typeof enUS[id], "string", `en-US 缺 ${id}`);
  }
});
