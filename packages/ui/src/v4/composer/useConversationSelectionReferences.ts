import { useCallback, useEffect, useState } from "react";
import {
  clearConversationSelectionReferenceLimitReason,
  getConversationSelectionReferenceScope,
  getConversationSelectionReferenceLimitReason,
  getConversationSelectionAddEventName,
  isConversationSelectionAddEvent,
  setConversationSelectionReferenceScope,
  subscribeConversationSelectionReferenceScopes,
  type ConversationSelectionLimitReason,
  type ConversationSelectionReference,
} from "@/lib/conversationSelectionReference.js";

export function useConversationSelectionReferences(options: {
  sessionId: string | null;
  workspaceKey: string;
}) {
  const [references, setReferencesState] = useState<readonly ConversationSelectionReference[]>(() =>
    getConversationSelectionReferenceScope(options.sessionId, options.workspaceKey),
  );
  const [limitReason, setLimitReason] = useState<ConversationSelectionLimitReason | null>(() =>
    getConversationSelectionReferenceLimitReason(options.sessionId, options.workspaceKey),
  );

  useEffect(() => {
    setReferencesState(
      getConversationSelectionReferenceScope(options.sessionId, options.workspaceKey),
    );
    setLimitReason(
      getConversationSelectionReferenceLimitReason(options.sessionId, options.workspaceKey),
    );
  }, [options.sessionId, options.workspaceKey]);

  const setReferences = useCallback(
    (
      update:
        | readonly ConversationSelectionReference[]
        | ((
            current: readonly ConversationSelectionReference[],
          ) => readonly ConversationSelectionReference[]),
    ) => {
      setReferencesState((current) => {
        const next = typeof update === "function" ? update(current) : update;
        setConversationSelectionReferenceScope(options.sessionId, options.workspaceKey, next);
        return next;
      });
    },
    [options.sessionId, options.workspaceKey],
  );

  // 正文批注层（conversation-selection-comment.md）与 composer chip 读写同一份作用域：
  // 编辑/删除批注走 storage 写路径，这里必须跟着订阅刷新，否则 chip 显示旧评论。
  useEffect(
    () =>
      subscribeConversationSelectionReferenceScopes(() => {
        setReferencesState(
          getConversationSelectionReferenceScope(options.sessionId, options.workspaceKey),
        );
        setLimitReason(
          getConversationSelectionReferenceLimitReason(options.sessionId, options.workspaceKey),
        );
      }),
    [options.sessionId, options.workspaceKey],
  );

  useEffect(() => {
    const handleAdd = (event: Event) => {
      if (!isConversationSelectionAddEvent(event)) return;
      if (
        event.detail.targetSessionId !== options.sessionId ||
        event.detail.workspaceKey !== options.workspaceKey
      ) {
        return;
      }
      setReferencesState(
        getConversationSelectionReferenceScope(options.sessionId, options.workspaceKey),
      );
      setLimitReason(
        getConversationSelectionReferenceLimitReason(options.sessionId, options.workspaceKey),
      );
    };
    window.addEventListener(getConversationSelectionAddEventName(), handleAdd);
    return () => window.removeEventListener(getConversationSelectionAddEventName(), handleAdd);
  }, [options.sessionId, options.workspaceKey]);

  const removeReference = useCallback(
    (id: string) => {
      setReferences((current) => current.filter((reference) => reference.id !== id));
      setLimitReason(null);
    },
    [setReferences],
  );
  const clearReferences = useCallback(() => {
    setReferences([]);
    setLimitReason(null);
  }, [setReferences]);
  const dismissLimitReason = useCallback(() => {
    clearConversationSelectionReferenceLimitReason(options.sessionId, options.workspaceKey);
    setLimitReason(null);
  }, [options.sessionId, options.workspaceKey]);

  return {
    references,
    limitReason,
    dismissLimitReason,
    removeReference,
    clearReferences,
  };
}
