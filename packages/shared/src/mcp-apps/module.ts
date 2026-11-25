// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；mcp-apps-protocol 模块清单（architecture-governance managed 模块）。
// 纯 domain：MCP Apps 的 ACode 扩展常量、`_meta` 归一化、display.ui schema 与沙箱契约类型，零 IO。
export const mcpAppsProtocolModule = {
  id: "mcp-apps-protocol",
  requires: [],
  provides: ["mcp-apps-protocol"],
  publicEntrypoints: ["index.ts", "contract.ts"],
} as const;
