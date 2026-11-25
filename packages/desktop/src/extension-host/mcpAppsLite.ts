// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: B1 内联 MCP Apps 规范最小常量（与上游 shared/mcp-apps/contract.ts 同值），
// B5 MCP Apps 沙箱移植后改引 @acode/shared/mcp-apps 并删除本文件（spec: extension-host-port.md §10）。
/** UI 资源 mimeType（MCP Apps 规范 MUST）。 */
export const MCP_APPS_RESOURCE_MIME_TYPE = "text/html;profile=mcp-app";
const MCP_APPS_EXTENSION_ID = "io.modelcontextprotocol/ui";

/** MCP client `initialize` 里的 ui 扩展能力声明。 */
export function buildMcpAppsClientCapabilities(): {
  extensions: { [extensionId: string]: { mimeTypes: string[] } };
} {
  return { extensions: { [MCP_APPS_EXTENSION_ID]: { mimeTypes: [MCP_APPS_RESOURCE_MIME_TYPE] } } };
}
