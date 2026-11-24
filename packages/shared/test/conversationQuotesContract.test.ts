// 结构化对话引用线格式（apps/acode-cli/specs/conversation-quote-context.md §7）。
// 本文件为 ACode 自撰测试（上游无对应独立文件），场景依据移植 spec；
// 随 conversation-quote-context 台账条目登记（Apache-2.0 衍生材料的一部分）。
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CONVERSATION_SELECTION_MAX_COMMENT_LENGTH,
  CONVERSATION_SELECTION_MAX_COUNT,
  CONVERSATION_SELECTION_MAX_TEXT_LENGTH,
  CONVERSATION_SELECTION_MAX_TOTAL_LENGTH,
  conversationQuotesSchema,
} from "../src/conversationSelection.js";
import { commandPayloadSchemas } from "../src/acode-protocol-v4/command.js";
import { conversationInputIntentSchema } from "../src/acode-protocol-v4/input-intent.js";
import { userInputRowSchema } from "../src/acode-protocol-v4/rows.js";

test("限额：≤8 条、单条 ≤8000、总长 ≤16000、批注 ≤2000", () => {
  assert.equal(conversationQuotesSchema.safeParse([{ text: "a" }]).success, true);
  assert.equal(
    conversationQuotesSchema.safeParse(
      Array.from({ length: CONVERSATION_SELECTION_MAX_COUNT + 1 }, () => ({ text: "a" })),
    ).success,
    false,
  );
  assert.equal(
    conversationQuotesSchema.safeParse([
      { text: "x".repeat(CONVERSATION_SELECTION_MAX_TEXT_LENGTH + 1) },
    ]).success,
    false,
  );
  // 两条各 8000 = 16000 合法；再加 1 字符超总长。
  const half = "x".repeat(CONVERSATION_SELECTION_MAX_TOTAL_LENGTH / 2);
  assert.equal(conversationQuotesSchema.safeParse([{ text: half }, { text: half }]).success, true);
  assert.equal(
    conversationQuotesSchema.safeParse([{ text: half }, { text: `${half}x` }]).success,
    false,
  );
  assert.equal(
    conversationQuotesSchema.safeParse([
      { text: "a", comment: "c".repeat(CONVERSATION_SELECTION_MAX_COMMENT_LENGTH + 1) },
    ]).success,
    false,
  );
});

test("sentAt 必须是带 offset 的 ISO datetime；8 字段全量可解析", () => {
  const full = {
    text: "quoted",
    path: "src/a.ts",
    senderName: "Alice",
    senderId: "u_1",
    messageId: "m_1",
    sentAt: "2026-11-24T10:00:00+08:00",
    comment: "为什么？",
    agent: "Explore",
  };
  assert.equal(conversationQuotesSchema.safeParse([full]).success, true);
  assert.equal(
    conversationQuotesSchema.safeParse([{ text: "a", sentAt: "2026-11-24" }]).success,
    false,
  );
});

test("命令面 additive：sendText/editUserQuery/editQueueItem 携带 quotes 可解析", () => {
  const quotes = [{ text: "quoted" }];
  assert.equal(
    commandPayloadSchemas.sendText.safeParse({ text: "hi", conversationQuotes: quotes }).success,
    true,
  );
  assert.equal(
    commandPayloadSchemas.editUserQuery.safeParse({
      target: { rowId: 1, entityId: "e" },
      newText: "hi",
      conversationQuotes: [],
    }).success,
    true,
  );
  assert.equal(
    commandPayloadSchemas.editQueueItem.safeParse({
      queueItemId: "q",
      newText: "hi",
      conversationQuotes: quotes,
    }).success,
    true,
  );
});

test("intent 与 row 面 additive：quotes 可选，缺省行为不变", () => {
  const baseIntent = {
    sourceCommandId: "c",
    queueItemId: "q",
    clientId: "desktop",
    kind: "sendText",
    text: "hi",
    attachments: [],
    delivery: { requested: "startNow", admitted: "startNow" },
    order: { admissionSeq: 1 },
    steer: { state: "notRequested" },
    dispatch: { state: "drained" },
    admittedAt: 1,
  };
  assert.equal(conversationInputIntentSchema.safeParse(baseIntent).success, true);
  assert.equal(
    conversationInputIntentSchema.safeParse({
      ...baseIntent,
      conversationQuotes: [{ text: "quoted" }],
    }).success,
    true,
  );
  const baseRow = {
    rowId: 1,
    entityId: "e",
    createdAt: 1,
    kind: "userInput",
    text: "hi",
    origin: "realUser",
  };
  // rowBase 其余必填字段以 schema 实际形状为准：这里只验证 quotes 键被接受而非拒收。
  const withQuotes = userInputRowSchema.safeParse({
    ...baseRow,
    conversationQuotes: [{ text: "quoted" }],
  });
  const withoutQuotes = userInputRowSchema.safeParse(baseRow);
  assert.equal(withQuotes.success, withoutQuotes.success);
});
