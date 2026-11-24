// Context 组成的细类别常量与粗类别投影映射（纯常量，无 IO）。
// 规格：apps/acode-cli/specs/context-composition-classifier.md §2。
// 来源：机制移植自 zai-org/ZCode v4.0.0（Apache-2.0，Copyright 2026 Z.AI Co., Ltd）；
// 上游常量在 shared v4 线格式（A2b 面），本批无 v4 查询，常量住 core 侧。
// Modified by ACode: constants live in core (no v4 wire contract in this batch); ring source
// type references the contracts ContextUsageBreakdownSource instead of upstream shared schema.
import type { ContextUsageBreakdownSource } from "@acode/contracts";

/** 细类别；顺序即展示顺序。 */
export const CONTEXT_COMPOSITION_CATEGORY_IDS = [
  "system_prompt",
  "meta_user_context",
  "skills",
  "tool_prompt",
  "system_tool_schemas",
  "mcp_tool_schemas",
  "app_tool_schemas",
  "deferred_tool_schemas",
  "reminders",
  "compact_summary",
  "messages",
] as const;
export type ContextCompositionCategoryId = (typeof CONTEXT_COMPOSITION_CATEGORY_IDS)[number];

/** 每个类别最多返回的条目数。 */
export const CONTEXT_COMPOSITION_MAX_ITEMS = 50;
/** 条目名最长字符数，超出截断。 */
export const CONTEXT_COMPOSITION_MAX_ITEM_NAME_CHARS = 200;

/** 圆环粗类别（contracts 权威闭集，一字不改）。 */
export type ContextCompositionUsageSource = ContextUsageBreakdownSource;

/** 延迟加载工具投影到圆环时，按工具本身的来源归类。 */
export type ContextCompositionToolOrigin = "system" | "mcp";

const USAGE_SOURCE_BY_CATEGORY: Record<
  Exclude<ContextCompositionCategoryId, "deferred_tool_schemas">,
  ContextCompositionUsageSource
> = {
  system_prompt: "system_prompt",
  meta_user_context: "meta_user_context",
  skills: "skills",
  tool_prompt: "tool_prompt",
  system_tool_schemas: "system_tool_schemas",
  mcp_tool_schemas: "mcp_tool_schemas",
  // 页面工具在改前被算作内置工具；圆环保持原来的归类（ACode 无 MCP Apps，恒 0）。
  app_tool_schemas: "system_tool_schemas",
  // 提醒在圆环里属于「其他」。
  reminders: "meta_user_context",
  compact_summary: "messages",
  messages: "messages",
};

/** 细类别 → 圆环粗类别的唯一映射（纯函数）。 */
export function contextCompositionUsageSource(
  id: ContextCompositionCategoryId,
  toolOrigin: ContextCompositionToolOrigin = "system",
): ContextCompositionUsageSource {
  if (id === "deferred_tool_schemas") {
    return toolOrigin === "mcp" ? "mcp_tool_schemas" : "system_tool_schemas";
  }
  return USAGE_SOURCE_BY_CATEGORY[id];
}

/** 条目名截断到上限。 */
export function truncateContextCompositionItemName(name: string): string {
  return name.length > CONTEXT_COMPOSITION_MAX_ITEM_NAME_CHARS
    ? name.slice(0, CONTEXT_COMPOSITION_MAX_ITEM_NAME_CHARS)
    : name;
}