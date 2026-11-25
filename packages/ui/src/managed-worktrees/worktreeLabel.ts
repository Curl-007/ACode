// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename. Spec: apps/acode-cli/specs/managed-worktree-port.md.
// worktree 显示名 `<仓库名> · <bucket>`，只由任务的 worktree 根目录推导：
// 受管布局为 <受管根>/<bucket>/<仓库名>。
import type { useACodeIntl } from "@/i18n/IntlProvider.js";

type ACodeIntl = ReturnType<typeof useACodeIntl>["intl"];

export function formatWorktreeLabel(
  intl: ACodeIntl,
  worktreeRoot: string | undefined,
): string | null {
  if (!worktreeRoot) return null;
  // Windows 路径与 POSIX 路径都按两种分隔符切分；结尾分隔符不影响结果。
  const segments = worktreeRoot.split(/[\\/]+/).filter(Boolean);
  const name = segments.at(-1);
  const bucket = segments.at(-2);
  return name && bucket
    ? intl.formatMessage({ id: "git.managedWorktree.name" }, { repo: name, bucket })
    : null;
}