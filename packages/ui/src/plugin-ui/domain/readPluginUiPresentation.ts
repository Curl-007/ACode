// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；MCP App 呈现的读取与 JSON 文本恢复。
import {
  MCP_APPS_UI_RESOURCE_SCHEME,
  mcpToolDisplayUiSchema,
  type McpToolDisplayUi,
} from "@acode/shared/mcp-apps";

/** 工具行 raw.display 的 MCP App 呈现；旧快照或手改数据校验不过时按「无 UI」处理。 */
export function readPluginUiPresentation(
  raw: unknown,
): (McpToolDisplayUi & { serverName: string }) | null {
  if (typeof raw !== "object" || raw === null) return null;
  const display = (raw as { display?: unknown }).display;
  if (typeof display !== "object" || display === null) return null;
  const record = display as Record<string, unknown>;
  if (record.kind !== "mcp_tool" || typeof record.serverName !== "string") return null;
  const parsed = mcpToolDisplayUiSchema.safeParse(record.ui);
  if (!parsed.success) return null;
  // 卡片只承载 ui:// 资源；schema 不约束 scheme（工具级 meta 归一化才约束），这里再挡一道。
  if (!parsed.data.resourceUri.startsWith(MCP_APPS_UI_RESOURCE_SCHEME)) return null;
  return { serverName: record.serverName, ...parsed.data };
}

/** 解析 display.ui 里以 JSON 文本持久化的 structuredContent / widgetMeta / content；非法 JSON 视为缺失。 */
export function parseJsonText(text: string | undefined): unknown {
  if (typeof text !== "string" || text.length === 0) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
