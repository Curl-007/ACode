// MCP App 呈现投影（上游 v4 plugin-ui，spec: docs/upstream-v4-feature-parity-2026-11-23.md §9.1）。
// 从 result-display.ts 拆出的独立叶子（那边贴住 max-lines）：工具声明了 `ui://` 资源时，把
// resourceUri/呈现偏好与结果里的 structuredContent/_meta/content 投影进 display.ui。
import {
  MCP_APPS_CONTENT_MAX_BYTES,
  MCP_APPS_STRUCTURED_CONTENT_MAX_BYTES,
  MCP_APPS_WIDGET_META_MAX_BYTES,
  type McpToolUiDescriptor,
} from "@acode/shared/mcp-apps";
import { MCP_TOOL_DISPLAY_MAX_NAME_CHARS, type ToolResultDisplayPayload } from "@acode/contracts";
import { boundDisplayText } from "./display-text.js";
import { isRecord } from "./utils.js";

export interface McpDisplayUiInput {
  serverName: string;
  toolName: string;
  description?: string;
  official?: boolean;
  pluginId?: string;
  ui?: McpToolUiDescriptor;
}

/**
 * display.ui 的唯一构造点。归属 pluginId 只做展示与键位：插件 MCP 用它，非插件 server 用
 * serverName 顶替。structuredContent / _meta / content 以 JSON 文本进入持久化 metadata——
 * 三个字段都按 UTF-8 字节封顶，超限整个省略（不产生半截 JSON），记 truncatedBytes。
 */
export function createMcpToolDisplayUi(
  metadata: McpDisplayUiInput,
  output: unknown,
): Extract<ToolResultDisplayPayload, { kind: "mcp_tool" }>["ui"] | undefined {
  const ui = metadata.ui;
  if (!ui) return undefined;
  const pluginId = boundDisplayText(
    metadata.pluginId ?? metadata.serverName,
    MCP_TOOL_DISPLAY_MAX_NAME_CHARS,
  ).value;
  if (!pluginId) return undefined;
  const record = isRecord(output) ? output : undefined;
  const structured = boundJsonText(record?.structuredContent, MCP_APPS_STRUCTURED_CONTENT_MAX_BYTES);
  const meta = boundJsonText(record?._meta, MCP_APPS_WIDGET_META_MAX_BYTES);
  const content = boundJsonText(
    Array.isArray(record?.content) ? record.content : undefined,
    MCP_APPS_CONTENT_MAX_BYTES,
  );
  const dropped = [structured, meta, content].filter(
    (item): item is { truncated: true; bytes: number } => item?.truncated === true,
  );
  const truncatedBytes = dropped.reduce((sum, item) => sum + item.bytes, 0);
  return {
    pluginId,
    resourceUri: ui.resourceUri,
    ...(ui.preferredDisplayMode ? { preferredDisplayMode: ui.preferredDisplayMode } : {}),
    ...(ui.prefersBorder !== undefined ? { prefersBorder: ui.prefersBorder } : {}),
    ...(ui.csp ? { csp: ui.csp } : {}),
    ...(structured && !structured.truncated ? { structuredContent: structured.text } : {}),
    ...(meta && !meta.truncated ? { widgetMeta: meta.text } : {}),
    ...(content && !content.truncated ? { content: content.text } : {}),
    ...(dropped.length > 0 ? { truncated: true, truncatedBytes } : {}),
    // MCP isError 的调用在 v4 行上仍是 success（模型视角已完成），页面靠这个字段区分。
    ...(record?.isError === true ? { isError: true as const } : {}),
    ...(ui.surface ? { surface: ui.surface } : {}),
    // 只投影 true；false / 缺省都不占字段。
    ...(ui.showInline === true ? { showInline: true as const } : {}),
  };
}

/** JSON 文本按 UTF-8 字节封顶：≤ 上限返回文本，超限只返回字节数（不截断字符串）。 */
function boundJsonText(
  value: unknown,
  maxBytes: number,
): { text: string; truncated: false } | { truncated: true; bytes: number } | undefined {
  if (value === undefined || value === null) return undefined;
  let text: string;
  try {
    text = JSON.stringify(value);
  } catch {
    return undefined;
  }
  if (typeof text !== "string") return undefined;
  const bytes = Buffer.byteLength(text, "utf8");
  if (bytes <= maxBytes) return { text, truncated: false };
  return { truncated: true, bytes };
}
