// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: 品牌归一；删除/撤销与作用域订阅的实现放在
// `lib/conversationSelectionAnnotations.ts`（400 行门禁拆出），本文件只保留 UI 侧动作。
import { useSyncExternalStore } from "react";
import { toast } from "@/components/ui/toast.js";
import {
  ANNOTATION_UNDO_MS,
  getSentConversationSelections,
  removeConversationSelectionReferenceFromScope,
  restoreConversationSelectionReferenceInScope,
  subscribeConversationSelectionReferenceScopes,
} from "@/lib/conversationSelectionAnnotations.js";
import {
  getConversationSelectionReferenceScope,
  type ConversationSelectionReference,
} from "@/lib/conversationSelectionReference.js";

export { ANNOTATION_UNDO_MS };

/**
 * 删除整条批注并给出撤销入口。正文编辑浮层与 composer 批注列表共用，
 * 两处都直接写作用域存储，chip 与正文标记经订阅保持同一份数据。
 */
export function deleteConversationAnnotationWithUndo(options: {
  sessionId: string | null;
  workspaceKey: string;
  id: string;
  formatMessage: (id: string) => string;
}): void {
  const { sessionId, workspaceKey, id, formatMessage } = options;
  const removed = removeConversationSelectionReferenceFromScope(sessionId, workspaceKey, id);
  if (!removed) return;
  // 只有 notice 变体（info/warning/success）渲染操作按钮；default 变体会把「撤销」静默丢掉。
  toast(formatMessage("chat.selections.commentDeleted"), {
    variant: "info",
    durationMs: ANNOTATION_UNDO_MS,
    actionLabel: formatMessage("chat.selections.commentUndo"),
    dedupeKey: `conversation-annotation-delete:${workspaceKey}:${sessionId ?? ""}:${id}`,
    onAction: () => {
      if (!restoreConversationSelectionReferenceInScope(sessionId, workspaceKey, removed)) {
        toast(formatMessage("chat.selections.limit.count"), { variant: "warning" });
      }
    },
  });
}

/** 时间线读取主 composer 作用域里的批注与已发送批注；存储里的数组引用稳定，可直接做快照。 */
const EMPTY_SENT: readonly ConversationSelectionReference[] = [];

export function useConversationAnnotationScope(sessionId: string | null, workspaceKey: string) {
  const references = useSyncExternalStore(subscribeConversationSelectionReferenceScopes, () =>
    getConversationSelectionReferenceScope(sessionId, workspaceKey),
  );
  const sent = useSyncExternalStore(
    subscribeConversationSelectionReferenceScopes,
    // 草稿作用域没有「已发送」：发送一定发生在真实会话里。
    () => (sessionId ? getSentConversationSelections(sessionId, workspaceKey) : EMPTY_SENT),
  );
  return { references, sent };
}
