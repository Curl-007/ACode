// 受管 worktree 草稿开关 + 分支胶囊 + Git 分支切换器（上游 v4 A1，managed-worktree-port.md）。
// 从 WorkspaceShellLayout 拆叶（god-component ratchet）：状态订阅与回调闭合在本组件，
// 壳层只传 workspace 坐标与可见性条件，渲染输出与原内联段逐字一致。
import { useCallback } from "react";
import type { GitRepositorySummary } from "@acode/shared";
import { GitBranchSwitcher } from "@/GitBranchSwitcher.js";
import {
  WorktreeBranchPicker,
  WorktreeToggle,
  useWorktreeSupport,
} from "@/managed-worktrees/index.js";
import { useACodeSessionStore } from "@/store/acodeSessionStore.js";

export function DraftWorktreeControls(props: {
  workspaceAbsPath: string;
  workspaceIdentity?: string;
  /** 仅本地 project workspace 的草稿态展示（壳层裁决）。 */
  enabled: boolean;
  gitSummary: GitRepositorySummary;
  gitDirtyFileCount: number;
  onRefreshGit: () => void;
}) {
  const {
    workspaceAbsPath,
    workspaceIdentity,
    enabled,
    gitSummary,
    gitDirtyFileCount,
    onRefreshGit,
  } = props;
  const setDraftWorktree = useACodeSessionStore((state) => state.setDraftWorktree);
  const draftWorktree = useACodeSessionStore(
    (state) =>
      state.getWorkspaceState(workspaceAbsPath, workspaceIdentity).draftWorktree ?? null,
  );
  const worktreeSupport = useWorktreeSupport(workspaceAbsPath, workspaceIdentity, enabled);
  const handleDraftWorktreeToggle = useCallback(
    (checked: boolean) => {
      setDraftWorktree(workspaceAbsPath, checked ? { ref: null } : null, workspaceIdentity);
    },
    [setDraftWorktree, workspaceAbsPath, workspaceIdentity],
  );
  const handleDraftWorktreeRef = useCallback(
    (ref: string | null) => {
      setDraftWorktree(workspaceAbsPath, { ref }, workspaceIdentity);
    },
    [setDraftWorktree, workspaceAbsPath, workspaceIdentity],
  );
  return (
    <>
      {enabled ? (
        <GitBranchSwitcher
          workspacePath={workspaceAbsPath}
          gitSummary={gitSummary}
          dirtyFileCount={gitDirtyFileCount}
          onRefreshGit={onRefreshGit}
          className="px-0 pt-0"
          popoverClassName="w-72"
          branchListClassName="max-h-48"
          // 输入框区域在底部，Radix 碰撞避让会把分支菜单翻到下方。
          // 这里锁定上方弹出，避免菜单遮挡输入区并保持操作方向稳定。
          avoidPopoverCollisions={false}
        />
      ) : null}
      {worktreeSupport.visible ? (
        draftWorktree ? (
          <WorktreeBranchPicker
            projectId={workspaceAbsPath}
            selectedRef={draftWorktree.ref}
            currentBranchLabel={gitSummary?.branchName ?? "HEAD"}
            onSelect={handleDraftWorktreeRef}
            className="px-0 pt-0"
          />
        ) : (
          <WorktreeToggle
            checked={false}
            disabled={!worktreeSupport.available}
            onCheckedChange={handleDraftWorktreeToggle}
            className="mt-2 w-fit"
          />
        )
      ) : null}
    </>
  );
}