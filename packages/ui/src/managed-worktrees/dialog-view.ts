// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: 从上游 ManagedWorktreesDialog.tsx 抽出纯函数（无 React、无别名依赖），
// 便于 node:test 直测；文案 id 与上游逐字一致。
//
// spec: packages/ui/specs/managed-worktrees-dialog.md
import type { ManagedWorktreeEntry, ManagedWorktreeError } from "@acode/shared";

export interface RowError {
  message: string;
  detail?: string;
}

type FormatMessage = { formatMessage(descriptor: { id: string }): string };

/** 名称格式固定为 `<仓库名> · <bucket>`；仓库名取源仓库目录名，兼容 Windows 分隔符。 */
export function worktreeName(
  worktree: Pick<ManagedWorktreeEntry, "sourceRoot" | "bucket">,
  pathLeaf: (path: string) => string,
): string {
  return `${pathLeaf(worktree.sourceRoot)} · ${worktree.bucket}`;
}

/**
 * 只按结构化 code（及 in-use 的 detail）选择文案，不解析 git 原始报错。
 * 未识别的 code 一律落到 generic，并把 code 作为 detail 展示，便于排查。
 */
export function describeRemoveError(intl: FormatMessage, error: ManagedWorktreeError): RowError {
  const msg = (id: string) => intl.formatMessage({ id: `git.managedWorktree.dialog.${id}` });
  if (error.code === "worktree-dirty") return { message: msg("error.dirty") };
  if (error.code === "worktree-in-use" && error.detail === "running")
    return { message: msg("error.running") };
  if (error.code === "worktree-in-use" && error.detail === "terminal")
    return { message: msg("error.terminal") };
  if (error.code === "worktree-in-use" && error.detail === "creating")
    return { message: msg("error.creating") };
  if (error.code === "worktree-in-use" && error.detail === "tasks")
    return { message: msg("error.tasks") };
  if (error.code === "worktree-in-use" && error.detail === "removing")
    return { message: msg("error.removing") };
  if (error.code === "session-close-failed") return { message: msg("error.sessionClose") };
  return { message: msg("error.generic"), detail: error.detail || error.code };
}

/**
 * force 的唯一允许条件：有改动但**没有任务在用**，即残留 worktree。
 * 有任务使用时按钮已禁用；Host 仍会二次校验并返回 worktree-in-use。
 */
export function canForceRemove(worktree: Pick<ManagedWorktreeEntry, "dirty" | "tasks">): boolean {
  return worktree.dirty === true && worktree.tasks.length === 0;
}

/** 删除按钮的禁用原因：有改动且有任务在使用时不允许删除。 */
export function removeDisabledReason(
  worktree: Pick<ManagedWorktreeEntry, "dirty" | "tasks">,
  intl: FormatMessage,
): string | undefined {
  return worktree.dirty && worktree.tasks.length > 0
    ? intl.formatMessage({ id: "git.managedWorktree.dialog.error.dirty" })
    : undefined;
}
