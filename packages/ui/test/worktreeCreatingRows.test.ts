// B2-c 侧栏「正在创建 worktree」行（spec: apps/acode-cli/specs/managed-worktree-port.md §3.3）。
// 覆盖：行集合只来自 Host 创建记录并按 workspacePath 过滤、点击切到该 workspace 并展示记录、
// 行标记与 i18n 键、侧栏在任务列表之前渲染。
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { TID_WORKTREE_CREATING_ROW } from "@acode/shared";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "..", "..", "..");
const read = (relative: string) => readFileSync(join(repoRoot, relative), "utf8");

test("行集合只来自 Host 创建记录，按 workspacePath 过滤，没有记录时不渲染", () => {
  const source = read("packages/ui/src/managed-worktrees/ManagedWorktreeCreatingRows.tsx");
  assert.match(source, /useManagedWorktreeCreations\(\)\.filter\(/);
  assert.match(source, /creation\.workspacePath === workspacePath/);
  assert.match(source, /if \(creations\.length === 0\) return null;/);
  // 不在 renderer 推算阶段或进度。
  assert.doesNotMatch(source, /setInterval|phase\s*=\s*"preparing"/);
});

test("点击行切到该 workspace 并在主区展示这条记录", () => {
  const source = read("packages/ui/src/managed-worktrees/ManagedWorktreeCreatingRows.tsx");
  assert.match(source, /tabs\.activateTabByPath\(creation\.workspacePath\)/);
  assert.match(source, /tabs\.addTab\(creation\.workspacePath\)/);
  assert.match(source, /viewWorktreeCreation\(creation\.workspacePath, creation\.id\)/);
  // 活动态：同 workspace 且草稿态正指向这条记录。
  assert.match(source, /workspace\.activeTaskId === null/);
  assert.match(source, /workspace\.draftWorktreeCreationId === creation\.id/);
});

test("失败与进行中两种呈现，且带稳定测试标记", () => {
  const source = read("packages/ui/src/managed-worktrees/ManagedWorktreeCreatingRows.tsx");
  assert.match(source, /const failed = creation\.phase === "failed";/);
  assert.match(source, /git\.managedWorktree\.creation\.failed/);
  assert.match(source, /git\.managedWorktree\.creation\.sidebarRow/);
  assert.match(source, /data-testid=\{TID_WORKTREE_CREATING_ROW\}/);
  assert.match(source, /data-phase=\{creation\.phase\}/);
  assert.equal(TID_WORKTREE_CREATING_ROW, "worktree-creating-row");
});

test("侧栏在任务列表之前渲染创建中行", () => {
  const source = read("packages/ui/src/WorkspaceSidebarItem.tsx");
  const rowsIndex = source.indexOf("<ManagedWorktreeCreatingRows");
  const taskListIndex = source.indexOf("<TaskList");
  assert.ok(rowsIndex > 0, "侧栏必须渲染创建中行");
  assert.ok(taskListIndex > rowsIndex, "创建中行排在任务列表之前");
});

test("managed-worktrees 公开面导出该组件", () => {
  const source = read("packages/ui/src/managed-worktrees/index.ts");
  assert.match(source, /ManagedWorktreeCreatingRows/);
});
