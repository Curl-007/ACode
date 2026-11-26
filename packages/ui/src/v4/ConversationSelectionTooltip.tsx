import { SelectionActionMenu } from "@/v4/SelectionActionMenu.js";
import { useTextSelection } from "@/hooks/useTextSelection.js";
import { useCallback, useRef, useState, type RefObject } from "react";
import type { ConversationRow } from "@acode/shared/acode-protocol-v4";
import { useACodeIntl } from "@/i18n/IntlProvider.js";
import {
  createConversationSelectionReference,
  getConversationSelectionReferenceScope,
  dispatchConversationSelectionAdd,
  type ConversationSelectionContentType,
  type ConversationSelectionReference,
  type ConversationSelectionTextAnchor,
} from "@/lib/conversationSelectionReference.js";
import {
  guardConversationSelectionCandidate,
  hasExcludedConversationSelectionEndpoint,
} from "@/lib/conversationSelectionGuard.js";
import { describeSelectionTextAnchor } from "@/selection-comment/textAnchor.js";
import { readSelectionText } from "@/selection-comment/selectionText.js";
import { SelectionCommentEditor } from "@/selection-comment/SelectionCommentEditor.js";
import { useSelectionCommentSupport } from "@/selection-comment/useSelectionCommentSupport.js";

interface TooltipState {
  center: number;
  bottom: number;
  top: number;
  reference?: ConversationSelectionReference;
  /** 批注要的冻结原文与文字锚点：必须在选区还活着时算好，打开浮层后选区会被折叠。 */
  commentText?: string;
  commentAnchor?: ConversationSelectionTextAnchor;
  error?: "single";
}

interface CommentDraft {
  reference: ConversationSelectionReference;
  text: string;
  anchor?: ConversationSelectionTextAnchor;
  number: number;
  center: number;
  top: number;
  bottom: number;
}

const SELECTABLE_SELECTOR = "[data-conversation-selectable]";

function contentTypeForRow(row: ConversationRow): ConversationSelectionContentType | null {
  if (row.kind === "userInput") return "user";
  if (row.kind === "assistantText") return "assistant";
  if (row.kind === "reasoning") return "reasoning";
  if (row.kind === "toolCall") return "tool";
  return null;
}

function closestRowElement(node: Node | null): HTMLElement | null {
  const element = node instanceof Element ? node : node?.parentElement;
  return element?.closest<HTMLElement>("[data-row-id]") ?? null;
}

export function ConversationSelectionTooltip({
  rootRef,
  rows,
  sourceSessionId,
  workspacePath,
  workspaceIdentity,
  workspaceRemoteSessionId,
  sessionId,
  enabled,
  sideActionDisabled,
  onAddToCurrentTask,
  onAskInSideChat,
}: {
  rootRef: RefObject<HTMLDivElement | null>;
  rows: readonly ConversationRow[];
  sourceSessionId: string;
  workspacePath: string;
  workspaceIdentity?: string;
  workspaceRemoteSessionId?: string;
  /** 真实会话 id；草稿为 null（批注作用域按 null 记草稿键）。 */
  sessionId: string | null;
  enabled: boolean;
  sideActionDisabled?: boolean;
  onAddToCurrentTask: (reference: ConversationSelectionReference) => void;
  onAskInSideChat: (reference: ConversationSelectionReference) => void;
}) {
  const { intl } = useACodeIntl();
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const inspectSelection = useCallback((): TooltipState | null => {
    if (!enabled) return null;
    const root = rootRef.current;
    const selection = window.getSelection();
    if (!root || !selection || selection.isCollapsed || selection.rangeCount !== 1) {
      return null;
    }
    const range = selection.getRangeAt(0);
    const startRow = closestRowElement(range.startContainer);
    const endRow = closestRowElement(range.endContainer);
    if (!startRow || !endRow) return null;
    const startElement =
      range.startContainer instanceof Element
        ? range.startContainer
        : range.startContainer.parentElement;
    const endElement =
      range.endContainer instanceof Element ? range.endContainer : range.endContainer.parentElement;
    // 普通 Markdown 跨选到表格单元格时，Range.cloneContents() 会把 DOM 顺序中夹着的
    // select-none 表格工具栏按钮一并克隆，若据此判断会把合法正文误判为控件选区。控件门禁只看
    // Selection 两个端点；跨 row / selectable region 仍由下面的独立 guard 拒绝。
    const excluded = hasExcludedConversationSelectionEndpoint(startElement, endElement);
    const startContent = startElement?.closest(SELECTABLE_SELECTOR);
    const endContent = endElement?.closest(SELECTABLE_SELECTOR);
    const rowId = Number(startRow.dataset.rowId);
    const row = rowsRef.current.find((candidate) => candidate.rowId === rowId);
    const contentType = row ? contentTypeForRow(row) : null;
    const text = selection.toString().trim();
    const rect = range.getBoundingClientRect();
    const guardResult = guardConversationSelectionCandidate({
      enabled,
      sameRow: startRow === endRow,
      insideTimeline: root.contains(startRow),
      excluded,
      sameSelectableRegion: Boolean(
        startContent && startContent === endContent && startRow.contains(startContent),
      ),
      supportedContent: contentType !== null,
      text,
      hasLayout: rect.width > 0 || rect.height > 0,
    });
    if (guardResult === "ineligible" || !contentType) return null;
    const position = {
      center: rect.left + rect.width / 2,
      top: rect.top,
      bottom: rect.bottom,
    };
    if (guardResult === "single-limit") {
      return { ...position, error: "single" };
    }
    // 批注动作要用的冻结原文与锚点在这里算好：菜单点击后选区可能已被折叠。
    const commentAnchor = describeSelectionTextAnchor(range, startRow);
    return {
      ...position,
      ...(commentAnchor ? { commentAnchor } : {}),
      commentText: readSelectionText(selection, range),
      reference: createConversationSelectionReference({
        sourceSessionId,
        sourceRowId: rowId,
        contentType,
        text,
      }),
    };
  }, [enabled, rootRef, sourceSessionId]);
  const { state, close } = useTextSelection({
    rootRef,
    enabled,
    inspect: inspectSelection,
    scopeKey: sourceSessionId,
  });
  const workspaceKey = workspaceIdentity?.trim() || workspacePath;
  const commentSupported = useSelectionCommentSupport(
    workspacePath,
    workspaceIdentity,
    enabled,
    workspaceRemoteSessionId,
  );
  const [draft, setDraft] = useState<CommentDraft | null>(null);
  const [draftError, setDraftError] = useState<string | null>(null);

  const startComment = useCallback(() => {
    if (!state?.reference) return;
    setDraftError(null);
    setDraft({
      reference: state.reference,
      text: state.commentText ?? state.reference.text,
      ...(state.commentAnchor ? { anchor: state.commentAnchor } : {}),
      number: getConversationSelectionReferenceScope(sessionId, workspaceKey).length + 1,
      center: state.center,
      top: state.top,
      bottom: state.bottom,
    });
    close();
  }, [close, sessionId, state, workspaceKey]);

  if (draft) {
    return (
      <SelectionCommentEditor
        mode="add"
        number={draft.number}
        center={draft.center}
        top={draft.top}
        bottom={draft.bottom}
        error={draftError}
        onSave={(comment) => {
          // tooltip 只处理消息行（contentTypeForRow 不产出 markdown），这里防御性收窄。
          if (draft.reference.contentType === "markdown") return false;
          const result = dispatchConversationSelectionAdd({
            targetSessionId: sessionId,
            workspaceKey,
            reference: createConversationSelectionReference({
              sourceSessionId: draft.reference.sourceSessionId,
              sourceRowId: draft.reference.sourceRowId,
              contentType: draft.reference.contentType,
              text: draft.text,
              ...(draft.anchor ? { anchor: draft.anchor } : {}),
              ...(comment ? { comment } : {}),
            }),
          });
          if (!result.ok) {
            setDraftError(intl.formatMessage({ id: `chat.selections.limit.${result.reason}` }));
            return false;
          }
          setDraft(null);
          return true;
        }}
        onCancel={() => setDraft(null)}
      />
    );
  }
  if (!state) return null;
  return (
    <SelectionActionMenu
      center={state.center}
      top={state.top}
      bottom={state.bottom}
      singleLimit={Boolean(state.error)}
      sideActionDisabled={sideActionDisabled}
      sideDisabledTitle={intl.formatMessage({ id: "chat.selections.sideBlocked" })}
      onAddToCurrentTask={() => {
        if (state.reference) onAddToCurrentTask(state.reference);
        close();
      }}
      onAskInSideChat={() => {
        if (state.reference) onAskInSideChat(state.reference);
        close();
      }}
      {...(commentSupported ? { onComment: startComment } : {})}
    />
  );
}
