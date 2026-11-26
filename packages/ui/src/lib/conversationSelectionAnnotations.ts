// 选区批注的作用域操作（spec: apps/acode-cli/specs/conversation-selection-comment.md）。
// 拆出本文件而不是继续加在 conversationSelectionReference.ts：后者是 A3 的引用存储，
// 已有 300+ 行，400 行门禁要求按职责拆分。数据仍只有一份——本文件所有写操作都经
// setConversationSelectionReferenceScope，订阅者收到的也是同一份作用域快照。
//
// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: 品牌与 i18n 键沿用 ACode；事件名改用 acode: 前缀；draftScopeKey 不移植
// （ACode 草稿作用域由 sessionId=null 单键表达）。
import {
  appendConversationSelectionReference,
  getConversationSelectionReferenceScope,
  notifyConversationSelectionScopes,
  setConversationSelectionReferenceScope,
  subscribeConversationSelectionReferenceScopes,
  type ConversationSelectionReference,
} from "@/lib/conversationSelectionReference.js";

/** 撤销窗口：删除后 6 秒内可撤销，其余编号自动补位、撤销后恢复。 */
export const ANNOTATION_UNDO_MS = 6000;

const SENT_REFERENCES_MAX = 200;
// 空快照必须是同一个引用：useSyncExternalStore 的 getSnapshot 每次返回新数组会无限重渲染。
const EMPTY_REFERENCES: readonly ConversationSelectionReference[] = [];
const sentReferencesByScope = new Map<string, readonly ConversationSelectionReference[]>();

function scopeKey(sessionId: string | null, workspaceKey: string): string {
  return `${workspaceKey}\0${sessionId ?? "__draft__"}`;
}

/**
 * rewind（edit/retry/回滚）删除来源行后，带评论的注释失去所指回答，必须随之删除。
 * rowId 在 session 内单调且不复用，因此已加载窗口内缺失的来源行就是被删除的行；
 * 窗口之前尚未分页加载的历史不能当作已删除。不带评论的注释是冻结文字，保持原行为不删。
 */
export function retainSelectionCommentsWithLiveSource(
  references: readonly ConversationSelectionReference[],
  sourceSessionId: string,
  rows: { window: readonly { rowId: number }[]; firstRowId: number | null },
): readonly ConversationSelectionReference[] {
  const liveRowIds = new Set(rows.window.map((row) => row.rowId));
  const windowStart = rows.window.reduce<number | null>(
    (min, row) => (min === null ? row.rowId : Math.min(min, row.rowId)),
    null,
  );
  // 整个活动分支被回滚时窗口为空且 firstRowId 归零；仍有 firstRowId 的空窗口无法判断，保守保留。
  if (windowStart === null && rows.firstRowId !== null) return references;
  const next = references.filter(
    (reference) =>
      reference.contentType === "markdown" ||
      !reference.comment?.trim() ||
      reference.sourceSessionId !== sourceSessionId ||
      (windowStart !== null && reference.sourceRowId < windowStart) ||
      liveRowIds.has(reference.sourceRowId),
  );
  return next.length === references.length ? references : next;
}

/** 修改作用域内一条注释的评论；空评论表示回到「只保留原文」，不会删除这条注释。 */
export function updateConversationSelectionCommentInScope(
  sessionId: string | null,
  workspaceKey: string,
  id: string,
  comment: string,
): void {
  const current = getConversationSelectionReferenceScope(sessionId, workspaceKey);
  const trimmed = comment.trim();
  let changed = false;
  const next = current.map((reference) => {
    if (reference.id !== id || (reference.comment ?? "") === trimmed) return reference;
    changed = true;
    const { comment: _previous, ...rest } = reference;
    return (trimmed ? { ...rest, comment: trimmed } : rest) as ConversationSelectionReference;
  });
  if (changed) setConversationSelectionReferenceScope(sessionId, workspaceKey, next);
}

export interface RemovedConversationSelectionReference {
  reference: ConversationSelectionReference;
  index: number;
}

/** 从作用域删除一条注释，返回原位置供撤销；chip 与正文标记共用，保证两边同一份数据。 */
export function removeConversationSelectionReferenceFromScope(
  sessionId: string | null,
  workspaceKey: string,
  id: string,
): RemovedConversationSelectionReference | null {
  const current = getConversationSelectionReferenceScope(sessionId, workspaceKey);
  const index = current.findIndex((reference) => reference.id === id);
  const reference = current[index];
  if (index < 0 || !reference) return null;
  setConversationSelectionReferenceScope(
    sessionId,
    workspaceKey,
    current.filter((item) => item.id !== id),
  );
  return { reference, index };
}

/**
 * 撤销删除：放回原位置，其余编号随之恢复。撤销窗口内用户可能又加了注释，
 * 仍按追加规则校验条数与总长，超限时放弃撤销而不是挤掉别的注释。
 */
export function restoreConversationSelectionReferenceInScope(
  sessionId: string | null,
  workspaceKey: string,
  removed: RemovedConversationSelectionReference,
): boolean {
  const current = getConversationSelectionReferenceScope(sessionId, workspaceKey);
  const appended = appendConversationSelectionReference(current, removed.reference);
  if (!appended.ok) return false;
  if (appended.duplicate) return true;
  const next = [...current];
  next.splice(Math.min(removed.index, next.length), 0, removed.reference);
  setConversationSelectionReferenceScope(sessionId, workspaceKey, next);
  return true;
}

/** 消息发出后记下这批注释，正文里改画中性灰的「已发送」标记。 */
export function recordSentConversationSelections(
  sessionId: string,
  workspaceKey: string,
  references: readonly ConversationSelectionReference[],
): void {
  const anchored = references.filter(
    (reference) => reference.contentType !== "markdown" && reference.anchor,
  );
  if (anchored.length === 0) return;
  const key = scopeKey(sessionId, workspaceKey);
  const sentIds = new Set(anchored.map((reference) => reference.id));
  const previous = (sentReferencesByScope.get(key) ?? []).filter(
    (reference) => !sentIds.has(reference.id),
  );
  sentReferencesByScope.set(key, [...previous, ...anchored].slice(-SENT_REFERENCES_MAX));
  notifyConversationSelectionScopes();
}

export function getSentConversationSelections(
  sessionId: string,
  workspaceKey: string,
): readonly ConversationSelectionReference[] {
  return sentReferencesByScope.get(scopeKey(sessionId, workspaceKey)) ?? EMPTY_REFERENCES;
}

export interface ConversationSelectionEditEventDetail {
  /** 同一会话分屏时多个时间线都在监听，第一个打开浮层的置 true，其余跳过。 */
  handled?: boolean;
  sessionId: string;
  workspaceKey: string;
  id: string;
  /** 正文标记不可见（行未挂载、锚点失效）时，编辑浮层退回指向这个位置。 */
  fallback: { center: number; top: number; bottom: number };
}

const EDIT_EVENT = "acode:conversation-selection-edit";

/** composer 注释列表点铅笔：请求时间线在正文编号处打开编辑浮层。 */
export function dispatchConversationSelectionEdit(
  detail: ConversationSelectionEditEventDetail,
): void {
  window.dispatchEvent(new CustomEvent(EDIT_EVENT, { detail }));
}

export function subscribeConversationSelectionEdit(
  listener: (detail: ConversationSelectionEditEventDetail) => void,
): () => void {
  const handle = (event: Event) => {
    if (event instanceof CustomEvent) listener(event.detail as ConversationSelectionEditEventDetail);
  };
  window.addEventListener(EDIT_EVENT, handle);
  return () => window.removeEventListener(EDIT_EVENT, handle);
}

let hoveredAnnotationId: string | null = null;
const hoverListeners = new Set<(id: string | null) => void>();

/** 列表行与正文气泡互相高亮：任一侧悬停都写同一个 id。 */
export function setHoveredConversationAnnotation(id: string | null): void {
  if (hoveredAnnotationId === id) return;
  hoveredAnnotationId = id;
  for (const listener of hoverListeners) listener(id);
}

export function subscribeHoveredConversationAnnotation(
  listener: (id: string | null) => void,
): () => void {
  hoverListeners.add(listener);
  listener(hoveredAnnotationId);
  return () => {
    hoverListeners.delete(listener);
  };
}

export { subscribeConversationSelectionReferenceScopes };
