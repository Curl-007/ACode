// 时间线侧的批注层（spec: apps/acode-cli/specs/conversation-selection-comment.md）。
// 订阅 composer 作用域里的批注（唯一数据源），在正文里画编号标记，并在点编号时打开编辑浮层。
//
// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: 上游把标记与编辑浮层分别挂进 ConversationTimeline 内联逻辑；ACode 收成
// 一个自包含组件（Timeline 只加一行挂载），编辑浮层复用 SelectionCommentEditor。
import { useCallback, useEffect, useMemo, useState, type RefObject } from "react";
import { useACodeIntl } from "@/i18n/IntlProvider.js";
import {
  setHoveredConversationAnnotation,
  subscribeHoveredConversationAnnotation,
  updateConversationSelectionCommentInScope,
} from "@/lib/conversationSelectionAnnotations.js";
import {
  deleteConversationAnnotationWithUndo,
  useConversationAnnotationScope,
} from "@/selection-comment/annotationActions.js";
import { annotationVariant } from "@/selection-comment/AnnotationNumber.js";
import {
  ConversationAnnotationMarks,
  type AnnotationMarkItem,
} from "@/selection-comment/ConversationAnnotationMarks.js";
import { SelectionCommentEditor } from "@/selection-comment/SelectionCommentEditor.js";

interface EditingAnnotation {
  id: string;
  number: number;
  comment: string;
  center: number;
  top: number;
  bottom: number;
}

export function ConversationAnnotationLayer({
  sessionId,
  workspacePath,
  workspaceIdentity,
  rootRef,
}: {
  sessionId: string | null;
  workspacePath: string;
  workspaceIdentity?: string;
  /** 时间线滚动容器：标记要在它内部的消息层上绝对定位。 */
  rootRef: RefObject<HTMLElement | null>;
}) {
  const workspaceKey = workspaceIdentity?.trim() || workspacePath;
  const { references, sent } = useConversationAnnotationScope(sessionId, workspaceKey);
  const { intl } = useACodeIntl();
  const [editing, setEditing] = useState<EditingAnnotation | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  useEffect(() => subscribeHoveredConversationAnnotation(setHoveredId), []);

  // 草稿批注与已发送批注各按顺序编号：草稿 1..n（与 composer 列表一致），已发送按当时顺序。
  const items = useMemo(() => {
    const next: AnnotationMarkItem[] = [];
    let number = 0;
    for (const reference of references) {
      if (reference.contentType === "markdown" || !reference.anchor) continue;
      number += 1;
      next.push({
        id: reference.id,
        number,
        variant: annotationVariant(reference.comment),
        rowId: reference.sourceRowId,
        anchor: reference.anchor,
        text: reference.text,
        ...(reference.comment ? { comment: reference.comment } : {}),
      });
    }
    let sentNumber = 0;
    for (const reference of sent) {
      if (reference.contentType === "markdown" || !reference.anchor) continue;
      sentNumber += 1;
      next.push({
        id: reference.id,
        number: sentNumber,
        variant: annotationVariant(reference.comment, true),
        rowId: reference.sourceRowId,
        anchor: reference.anchor,
        text: reference.text,
        ...(reference.comment ? { comment: reference.comment } : {}),
      });
    }
    return next;
  }, [references, sent]);

  const activate = useCallback(
    (id: string, rect: DOMRect) => {
      const reference = references.find((candidate) => candidate.id === id);
      if (!reference) return;
      const index = items.findIndex((item) => item.id === id);
      setEditing({
        id,
        number: index >= 0 ? items[index]!.number : 1,
        comment: reference.comment ?? "",
        center: rect.left + rect.width / 2,
        top: rect.top,
        bottom: rect.bottom,
      });
      setHoveredConversationAnnotation(null);
    },
    [items, references],
  );

  if (items.length === 0 && !editing) return null;
  return (
    <>
      <ConversationAnnotationMarks
        rootRef={rootRef}
        items={items}
        hoveredId={hoveredId}
        onHover={setHoveredConversationAnnotation}
        onActivate={activate}
      />
      {editing ? (
        <SelectionCommentEditor
          mode="edit"
          number={editing.number}
          numberVariant={annotationVariant(editing.comment)}
          center={editing.center}
          top={editing.top}
          bottom={editing.bottom}
          initialComment={editing.comment}
          onSave={(comment) => {
            updateConversationSelectionCommentInScope(sessionId, workspaceKey, editing.id, comment);
            setEditing(null);
            return true;
          }}
          onCancel={() => setEditing(null)}
          onDelete={() => {
            deleteConversationAnnotationWithUndo({
              sessionId,
              workspaceKey,
              id: editing.id,
              formatMessage: (messageId) => intl.formatMessage({ id: messageId }),
            });
            setEditing(null);
          }}
        />
      ) : null}
    </>
  );
}
