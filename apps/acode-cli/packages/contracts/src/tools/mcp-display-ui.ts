import { z } from "zod";
import {
  MCP_APPS_CONTENT_MAX_BYTES,
  MCP_APPS_STRUCTURED_CONTENT_MAX_BYTES,
  MCP_APPS_SURFACE_ID_MAX_CHARS,
  MCP_APPS_SURFACE_ID_PATTERN,
  MCP_APPS_WIDGET_META_MAX_BYTES,
} from "@acode/shared/mcp-apps";

/** display 载荷里 server/tool/插件名的字符上限；与 tool-result-metadata 的常量同值（那边是 owner）。 */
const MCP_TOOL_DISPLAY_MAX_NAME_CHARS = 256;

/**
 * `display.ui`：MCP App 呈现（上游 v4 plugin-ui）。与 `@acode/shared/mcp-apps` 的
 * `mcpToolDisplayUiSchema` 逐字段同形——两边都是 strict，少加一处会让整条 display 被剥掉。
 * structuredContent / widgetMeta / content 是 JSON 文本：超限时整个省略（半截 JSON 没有意义），
 * `truncated` + `truncatedBytes` 记被丢弃的字节数。
 */
export const mcpToolDisplayUiPayloadSchema = z
  .object({
    pluginId: z.string().min(1).max(MCP_TOOL_DISPLAY_MAX_NAME_CHARS),
    resourceUri: z.string().min(1).max(2048),
    preferredDisplayMode: z.enum(["inline", "fullscreen", "pip"]).optional(),
    prefersBorder: z.boolean().optional(),
    csp: z
      .object({
        connectDomains: z.array(z.string().min(1).max(512)).optional(),
        resourceDomains: z.array(z.string().min(1).max(512)).optional(),
        frameDomains: z.array(z.string().min(1).max(512)).optional(),
        baseUriDomains: z.array(z.string().min(1).max(512)).optional(),
      })
      .strict()
      .optional(),
    structuredContent: z.string().max(MCP_APPS_STRUCTURED_CONTENT_MAX_BYTES).optional(),
    widgetMeta: z.string().max(MCP_APPS_WIDGET_META_MAX_BYTES).optional(),
    content: z.string().max(MCP_APPS_CONTENT_MAX_BYTES).optional(),
    truncated: z.boolean().optional(),
    truncatedBytes: z.number().int().nonnegative().optional(),
    isError: z.literal(true).optional(),
    showInline: z.literal(true).optional(),
    surface: z
      .string()
      .min(1)
      .max(MCP_APPS_SURFACE_ID_MAX_CHARS)
      .regex(MCP_APPS_SURFACE_ID_PATTERN)
      .optional(),
  })
  .strict();
export type McpToolDisplayUiPayload = z.infer<typeof mcpToolDisplayUiPayloadSchema>;
