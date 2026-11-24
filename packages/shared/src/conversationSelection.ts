// 结构化对话引用（conversation quotes）的线格式唯一事实源。
// 规格：apps/acode-cli/specs/conversation-quote-context.md。
// 来源：schema 与限额移植自 zai-org/ZCode v4.0.0（Apache-2.0，Copyright 2026 Z.AI Co., Ltd）；
// 上游 buildPromptWithConversationSelections（userselect 尾块）不在此——ACode 的尾块兼容解析
// 留在 packages/ui/src/lib/conversationSelectionReference.ts（历史行渲染兜底）。
// Modified by ACode: only the quotes schema/constants are ported; the legacy userselect prompt
// builder stays in the UI layer for backward-compatible rendering of old rows.
import { z } from "zod";

export const CONVERSATION_SELECTION_MAX_TEXT_LENGTH = 8_000;
export const CONVERSATION_SELECTION_MAX_COUNT = 8;
export const CONVERSATION_SELECTION_MAX_TOTAL_LENGTH = 16_000;
export const CONVERSATION_SELECTION_MAX_COMMENT_LENGTH = 2_000;
export const CONVERSATION_SELECTION_MAX_AGENT_LENGTH = 200;

export const conversationQuoteSchema = z.object({
  text: z.string().max(CONVERSATION_SELECTION_MAX_TEXT_LENGTH),
  path: z.string().optional(),
  senderName: z.string().optional(),
  senderId: z.string().optional(),
  messageId: z.string().optional(),
  sentAt: z.string().datetime({ offset: true }).optional(),
  // 用户对这段选区的批注；只有「批注」动作写入，普通引用缺省。
  comment: z.string().max(CONVERSATION_SELECTION_MAX_COMMENT_LENGTH).optional(),
  // 选区来自子 agent 输出时记录 agent 类型，让模型区分主对话与子 agent 的回答。
  agent: z.string().max(CONVERSATION_SELECTION_MAX_AGENT_LENGTH).optional(),
});
export const conversationQuotesSchema = z
  .array(conversationQuoteSchema)
  .max(CONVERSATION_SELECTION_MAX_COUNT)
  .refine(
    (quotes) =>
      quotes.reduce((sum, quote) => sum + quote.text.length, 0) <=
      CONVERSATION_SELECTION_MAX_TOTAL_LENGTH,
  );
export type ConversationQuote = z.infer<typeof conversationQuoteSchema>;
