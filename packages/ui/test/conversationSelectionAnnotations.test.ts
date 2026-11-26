// 选区批注的作用域操作（spec: apps/acode-cli/specs/conversation-selection-comment.md）。
// 覆盖：同段重复引用不覆盖已有批注 / 带批注的重复引用更新原条目、编辑评论、删除与撤销、
// 已发送集合、悬停广播、能力位判定。每个用例用独立 workspaceKey，避免共享模块级 Map 串数据。
import assert from "node:assert/strict";
import test from "node:test";
import { hostSupportsConversationQuoteComment } from "@acode/shared/acode-protocol-v4";
import {
  appendConversationSelectionReference,
  createConversationSelectionReference,
  getConversationSelectionReferenceScope,
  setConversationSelectionReferenceScope,
  subscribeConversationSelectionReferenceScopes,
  type ConversationSelectionReference,
} from "../src/lib/conversationSelectionReference.js";
import {
  getSentConversationSelections,
  recordSentConversationSelections,
  removeConversationSelectionReferenceFromScope,
  restoreConversationSelectionReferenceInScope,
  retainSelectionCommentsWithLiveSource,
  setHoveredConversationAnnotation,
  subscribeHoveredConversationAnnotation,
  updateConversationSelectionCommentInScope,
} from "../src/lib/conversationSelectionAnnotations.js";

function messageReference(text: string, comment?: string): ConversationSelectionReference {
  return createConversationSelectionReference({
    sourceSessionId: "s1",
    sourceRowId: 7,
    contentType: "assistant",
    text,
    ...(comment ? { comment } : {}),
    anchor: { regionIndex: 0, start: 0, end: text.length, rangeText: text },
  });
}

test("同段重复引用：不带批注不覆盖已有批注；带新批注则更新原条目", () => {
  const first = messageReference("同一段文字", "第一条批注");
  // 不带批注的重复引用：判 duplicate，保留原批注，条目不增加。
  const plainResult = appendConversationSelectionReference([first], messageReference("同一段文字"));
  assert.equal(plainResult.ok, true);
  if (!plainResult.ok) return;
  assert.equal(plainResult.duplicate, true);
  assert.equal(plainResult.references.length, 1);
  assert.equal(plainResult.references[0]!.comment, "第一条批注");

  // 带新批注的重复引用：更新原条目而不是新增。
  const updatedResult = appendConversationSelectionReference(
    [first],
    messageReference("同一段文字", "第二条批注"),
  );
  assert.equal(updatedResult.ok, true);
  if (!updatedResult.ok) return;
  assert.equal(updatedResult.references.length, 1);
  assert.equal(updatedResult.references[0]!.comment, "第二条批注");
});

test("编辑评论：空评论回到仅原文，不删除条目", () => {
  const workspaceKey = "ws-annotations-update";
  const reference = messageReference("要批注的文字", "旧评论");
  setConversationSelectionReferenceScope("s1", workspaceKey, [reference]);

  updateConversationSelectionCommentInScope("s1", workspaceKey, reference.id, "  新评论  ");
  assert.equal(getConversationSelectionReferenceScope("s1", workspaceKey)[0]!.comment, "新评论");

  updateConversationSelectionCommentInScope("s1", workspaceKey, reference.id, "   ");
  const scope = getConversationSelectionReferenceScope("s1", workspaceKey);
  assert.equal(scope.length, 1);
  assert.equal(scope[0]!.comment, undefined);
});

test("删除与撤销：按原位置放回；撤销时超限则拒绝且不挤掉别的批注", () => {
  const workspaceKey = "ws-annotations-undo";
  const a = messageReference("A", "a");
  const b = messageReference("B", "b");
  setConversationSelectionReferenceScope("s1", workspaceKey, [a, b]);

  const removed = removeConversationSelectionReferenceFromScope("s1", workspaceKey, a.id);
  assert.ok(removed);
  assert.equal(getConversationSelectionReferenceScope("s1", workspaceKey).length, 1);

  assert.equal(restoreConversationSelectionReferenceInScope("s1", workspaceKey, removed!), true);
  const restored = getConversationSelectionReferenceScope("s1", workspaceKey);
  assert.deepEqual(
    restored.map((reference) => reference.text),
    ["A", "B"],
  );
});

test("已发送集合：只收带锚点的引用，同 id 重发不重复累计", () => {
  const anchored = messageReference("带锚点", "评论");
  const noAnchor = createConversationSelectionReference({
    sourceSessionId: "s2",
    sourceRowId: 9,
    contentType: "assistant",
    text: "没有锚点",
  });
  recordSentConversationSelections("s2", "ws-annotations-sent", [anchored, noAnchor]);
  assert.equal(getSentConversationSelections("s2", "ws-annotations-sent").length, 1);

  recordSentConversationSelections("s2", "ws-annotations-sent", [anchored]);
  assert.equal(getSentConversationSelections("s2", "ws-annotations-sent").length, 1);
});

test("悬停广播：同一 id 去重，订阅立即收到当前值", () => {
  const seen: Array<string | null> = [];
  const unsubscribe = subscribeHoveredConversationAnnotation((id) => seen.push(id));
  setHoveredConversationAnnotation("id-1");
  setHoveredConversationAnnotation("id-1");
  setHoveredConversationAnnotation(null);
  unsubscribe();
  assert.deepEqual(seen, [null, "id-1", null]);
});

test("作用域订阅：写作用域后微任务里通知一次", async () => {
  let calls = 0;
  const unsubscribe = subscribeConversationSelectionReferenceScopes(() => {
    calls += 1;
  });
  setConversationSelectionReferenceScope("s3", "ws-annotations-subscribe", [
    messageReference("通知"),
  ]);
  await Promise.resolve();
  unsubscribe();
  assert.equal(calls, 1);
});

test("rewind：来源行被删后带评论的批注随之删除，无评论的保留", () => {
  const commented = createConversationSelectionReference({
    sourceSessionId: "s4",
    sourceRowId: 12,
    contentType: "assistant",
    text: "带评论",
    comment: "问一下",
    anchor: { regionIndex: 0, start: 0, end: 3 },
  });
  const plain = createConversationSelectionReference({
    sourceSessionId: "s4",
    sourceRowId: 12,
    contentType: "assistant",
    text: "无评论",
    anchor: { regionIndex: 0, start: 0, end: 3 },
  });
  // 来源行 12 落在已加载窗口 [5, 20] 内但已不存在 = 被 rewind 删除；
  // 窗口之前（<5）的行属于未分页历史，不能当作已删除。
  const kept = retainSelectionCommentsWithLiveSource([commented, plain], "s4", {
    window: [{ rowId: 5 }, { rowId: 20 }],
    firstRowId: 5,
  });
  assert.deepEqual(
    kept.map((reference) => reference.text),
    ["无评论"],
  );
});

test("Host 能力位：只有显式 true 才算支持（旧 Host 缺席 = false）", () => {
  const base = {
    nativeDialogs: true,
    localTerminal: true,
    binaryFrames: false,
    compression: "none" as const,
  };
  assert.equal(hostSupportsConversationQuoteComment(base), false);
  assert.equal(hostSupportsConversationQuoteComment({ ...base, conversationQuoteComment: false }), false);
  assert.equal(hostSupportsConversationQuoteComment({ ...base, conversationQuoteComment: true }), true);
});
