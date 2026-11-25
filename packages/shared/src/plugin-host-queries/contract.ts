// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename（zcode→acode）；只落线格式，CLI 侧实现随 B5-b。
import { z } from "zod";

// 扩展进程的 App → CLI 插件只读查询线格式（上游 plugin-host-queries）：
// 敏感选项读取（plugins/readUserOptions）与 composer `@` 候选项（plugins/mentionItems）。
// App（services）与 CLI（bootstrap）共用这里的严格 schema。

const nonEmptyString = z.string().trim().min(1);
const pluginOptionValueSchema = z.union([z.string(), z.number(), z.boolean()]);

/**
 * 查询失败时 `ProtocolRequestError.data` 的形状。App 只按 `code` 分支，不读错误文本；
 * 错误里不带选项值。
 */
export const acodePluginQueryErrorDataSchema = z.object({ code: nonEmptyString }).strict();
export type ACodePluginQueryErrorData = z.infer<typeof acodePluginQueryErrorDataSchema>;

// ── plugins/readUserOptions ──
// 本插件 user 层的有效值（清单默认值 ⊕ user 层选项，含敏感值）。只给 App 的扩展 settings 能力用。
export const ACODE_PLUGIN_READ_USER_OPTIONS_ERROR_CODES = {
  /** 插件不在 user 视图的发现结果里（JSON-RPC -32602）。 */
  pluginNotFound: "plugin_not_found",
} as const;

export const acodePluginsReadUserOptionsParamsSchema = z
  .object({ pluginId: nonEmptyString })
  .strict();
export type ACodePluginsReadUserOptionsParams = z.infer<
  typeof acodePluginsReadUserOptionsParamsSchema
>;
export const acodePluginsReadUserOptionsResultSchema = z
  .object({ values: z.record(z.string(), pluginOptionValueSchema) })
  .strict();
export type ACodePluginsReadUserOptionsResult = z.infer<
  typeof acodePluginsReadUserOptionsResultSchema
>;

// ── plugins/mentionItems ──
// 输入框 `@` 面板里 `tool` target 的候选项：CLI 在会话现有的 MCP 连接上调插件工具，
// 按下面的严格 schema 校验 `structuredContent.items`。不设计取消，App 只采用最新 seq 的结果。
export const ACODE_PLUGIN_MENTION_LIMITS = {
  maxItems: 50,
  idMaxChars: 200,
  labelMaxChars: 120,
  descriptionMaxChars: 500,
  iconMaxChars: 100,
  insertTextMaxChars: 4000,
  queryMaxChars: 1000,
  toolNameMaxChars: 200,
} as const;

/**
 * 稳定错误码。引用类（插件、工具找不到或不可调）用 JSON-RPC -32602；
 * 执行类（授权被拒、工具报错、结果不合 schema）用 -32000。会话不在内存用 -32004（sessionUnavailable）。
 */
export const ACODE_PLUGIN_MENTION_ERROR_CODES = {
  pluginUnavailable: "plugin_mention_plugin_unavailable",
  toolNotFound: "plugin_mention_tool_not_found",
  toolNotAppVisible: "plugin_mention_tool_not_app_visible",
  /** 会话的 MCP App 授权链拒绝了这次调用（deny 规则、用户拒绝、hook 拒绝）。 */
  toolDenied: "plugin_mention_tool_denied",
  toolFailed: "plugin_mention_tool_failed",
  resultInvalid: "plugin_mention_result_invalid",
} as const;
export type ACodePluginMentionErrorCode =
  (typeof ACODE_PLUGIN_MENTION_ERROR_CODES)[keyof typeof ACODE_PLUGIN_MENTION_ERROR_CODES];

export const acodePluginMentionItemSchema = z
  .object({
    id: z.string().min(1).max(ACODE_PLUGIN_MENTION_LIMITS.idMaxChars),
    label: z.string().min(1).max(ACODE_PLUGIN_MENTION_LIMITS.labelMaxChars),
    description: z.string().max(ACODE_PLUGIN_MENTION_LIMITS.descriptionMaxChars).optional(),
    icon: z.string().min(1).max(ACODE_PLUGIN_MENTION_LIMITS.iconMaxChars).optional(),
    // 选中后按原文插入提及块并随消息发给模型。
    insertText: z.string().min(1).max(ACODE_PLUGIN_MENTION_LIMITS.insertTextMaxChars),
  })
  .strict();
export type ACodePluginMentionItem = z.infer<typeof acodePluginMentionItemSchema>;
export const acodePluginMentionItemsSchema = z
  .array(acodePluginMentionItemSchema)
  .max(ACODE_PLUGIN_MENTION_LIMITS.maxItems);

export const acodePluginsMentionItemsParamsSchema = z
  .object({
    sessionId: nonEmptyString,
    pluginId: nonEmptyString,
    /** 插件 MCP server 上的原始工具名，不是模型可见的 `mcp__…` 名。 */
    tool: nonEmptyString.max(ACODE_PLUGIN_MENTION_LIMITS.toolNameMaxChars),
    /** `@` 后的输入，可以是空串。 */
    query: z.string().max(ACODE_PLUGIN_MENTION_LIMITS.queryMaxChars),
  })
  .strict();
export type ACodePluginsMentionItemsParams = z.infer<typeof acodePluginsMentionItemsParamsSchema>;
export const acodePluginsMentionItemsResultSchema = z
  .object({ items: acodePluginMentionItemsSchema })
  .strict();
export type ACodePluginsMentionItemsResult = z.infer<typeof acodePluginsMentionItemsResultSchema>;
