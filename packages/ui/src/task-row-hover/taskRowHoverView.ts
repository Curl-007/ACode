// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: 从上游 task-row-hover/TaskRowIdentityHoverCard.tsx 抽出纯函数
// （无 React、无别名依赖），便于 node:test 直测；上游把这些逻辑内联在组件里。
//
// spec: packages/ui/specs/task-row-hover-details.md
import type { ACodeTaskMeta, ACodeTaskChangeSummary } from "@acode/shared";

/** 悬停多久后打开卡片；沿用上游 hover intent 延迟。 */
export const HOVER_OPEN_DELAY_MS = 300;

export const CHANGE_PARTS_EMPTY: readonly string[] = [];

export type TaskRowIdentityKind = "remote" | "worktree" | "folder";

/** 图标语义：远端优先于 worktree（远端任务也可能有 worktreeRoot）。 */
export function taskRowIdentityKind(
  task: Pick<ACodeTaskMeta, "workspaceIdentity" | "worktreeRoot">,
): TaskRowIdentityKind {
  if (task.workspaceIdentity?.trim()) return "remote";
  if (task.worktreeRoot) return "worktree";
  return "folder";
}

/** 远端判定与 `taskRowIdentityKind` 同源，避免两处各写一套。 */
export function isRemoteTask(task: Pick<ACodeTaskMeta, "workspaceIdentity">): boolean {
  return Boolean(task.workspaceIdentity?.trim());
}

/**
 * 展示与 Git 查询用的目录：worktree 任务的 `workspacePath` 是项目主目录，
 * 必须优先用 `cwd`，否则会显示错目录、查错仓库。
 */
export function taskDisplayPath(task: Pick<ACodeTaskMeta, "cwd" | "workspacePath">): string {
  return task.cwd ?? task.workspacePath;
}

/** `+N` / `-N`；无统计或无变更时返回空数组（不显示空行）。 */
export function formatChangeParts(
  summary: Pick<ACodeTaskChangeSummary, "added" | "removed"> | null | undefined,
): readonly string[] {
  if (!summary) return CHANGE_PARTS_EMPTY;
  const parts: string[] = [];
  if (summary.added > 0) parts.push(`+${summary.added}`);
  if (summary.removed > 0) parts.push(`-${summary.removed}`);
  return parts.length ? parts : CHANGE_PARTS_EMPTY;
}

/** 变更片段是新增还是删除，决定颜色类；调用方不再自己猜前缀。 */
export function changePartTone(part: string): "added" | "removed" {
  return part.startsWith("+") ? "added" : "removed";
}

/**
 * 行内显示名：`workspacePath` 的叶子目录。
 * 卡片标题在有 `worktreeRoot` 时会被 `<仓库名> · <bucket>` 覆盖。
 */
export function workspaceLeafLabel(workspacePath: string): string {
  const normalized = workspacePath.replace(/\\/g, "/").replace(/\/+$/, "");
  const segments = normalized.split("/").filter(Boolean);
  return segments[segments.length - 1] ?? workspacePath;
}
