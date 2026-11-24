// 结构化对话引用的模型边界转换（apps/acode-cli/specs/conversation-quote-context.md §3）。
// 来源：机制移植自 zai-org/ZCode v4.0.0（Apache-2.0，Copyright 2026 Z.AI Co., Ltd）；
// 上游 botGroupSource 分支不搬运（ACode 无群聊来源模型）。
// Modified by ACode: botGroupSource branches removed (no group-chat source model in ACode);
// guidance text kept in English per prompt-language-policy R1.
import type { TurnInputIntentMetadata } from "@acode/contracts";

const QUOTE_COMMENT_GUIDANCE =
  "Each conversation_quote item with a `comment` field is a user annotation on that exact quoted text: treat the comment as the user's question or instruction about that passage. An `agent` field names the subagent that produced the quoted text.";

/** 引用只在模型边界转为材料，不能混入 canonical 用户正文或解析成控制命令。 */
export function withConversationQuotes(
  text: string,
  quotes: TurnInputIntentMetadata["conversationQuotes"],
): string {
  const parts = [text];
  if (quotes?.length)
    parts.push(`<conversation_quote>\n${JSON.stringify(quotes)}\n</conversation_quote>`);
  // 批注只是 JSON 字段时，模型容易把它当成引用原文的一部分；单独说明它是用户针对该段的要求。
  if (quotes?.some((quote) => quote.comment?.trim())) parts.push(QUOTE_COMMENT_GUIDANCE);
  return parts.filter(Boolean).join("\n\n");
}