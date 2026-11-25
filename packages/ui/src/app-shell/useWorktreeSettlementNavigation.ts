// 受管 worktree 创建结算 → 壳层导航（上游 v4 A1，managed-worktree-port.md）。
// 从 WorkspaceShellLayout 拆叶（god-component ratchet）：只保留结算回调与订阅，
// 壳层注入两个导航动作，行为与原内联段逐字一致。
import { useCallback, useRef } from "react";
import type { ManagedWorktreeCreationSettlement } from "@acode/shared";
import {
  useManagedWorktreeCreations,
  useManagedWorktreeSettlements,
} from "@/managed-worktrees/index.js";
import { useACodeSessionStore } from "@/store/acodeSessionStore.js";
import type { CreateTaskRequest } from "@/app-shell/types.js";

export function useWorktreeSettlementNavigation(params: {
  workspaceIdentity?: string;
  onSelectTaskInChat: (targetWorkspacePath: string, taskId: string) => void;
  onCreateTaskInChat: (request?: CreateTaskRequest) => void;
}): void {
  const { workspaceIdentity, onSelectTaskInChat, onCreateTaskInChat } = params;
  const viewWorktreeCreation = useACodeSessionStore((state) => state.viewWorktreeCreation);
  const beginWorktreeHandoff = useACodeSessionStore((state) => state.beginWorktreeHandoff);
  const worktreeCreations = useManagedWorktreeCreations();
  // 结束事件先于记录列表推送到达，此时列表里仍有这条记录；用 ref 在回调中读取最新列表。
  const worktreeCreationsRef = useRef(worktreeCreations);
  worktreeCreationsRef.current = worktreeCreations;
  // 创建结束：会话已启动则打开它；放弃则把首条消息放回新草稿。只处理当前展示的记录。
  const handleWorktreeSettlement = useCallback(
    (settlement: ManagedWorktreeCreationSettlement) => {
      const state = useACodeSessionStore
        .getState()
        .getWorkspaceState(settlement.workspacePath, workspaceIdentity);
      if (state.draftWorktreeCreationId !== settlement.creationId) return;
      const creation = worktreeCreationsRef.current.find(
        (entry) => entry.id === settlement.creationId,
      );
      // 保留最后一份记录盖在会话上，直到时间线出现内容：直接卸载会闪出空白主区。
      if (settlement.outcome === "session-started" && creation)
        beginWorktreeHandoff(
          settlement.workspacePath,
          { sessionId: settlement.sessionId, creation },
          workspaceIdentity,
        );
      viewWorktreeCreation(settlement.workspacePath, null, workspaceIdentity);
      if (settlement.outcome === "session-started") {
        onSelectTaskInChat(settlement.workspacePath, settlement.sessionId);
        return;
      }
      onCreateTaskInChat({
        ...(settlement.promptText ? { initialPrompt: settlement.promptText } : {}),
      });
    },
    [
      beginWorktreeHandoff,
      onCreateTaskInChat,
      onSelectTaskInChat,
      viewWorktreeCreation,
      workspaceIdentity,
    ],
  );
  useManagedWorktreeSettlements(handleWorktreeSettlement);
}