// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；plugin-sandbox 模块清单（architecture-governance managed 模块）。
// app 层：Main 进程内的 MCP Apps 沙箱（注册表、CSP、权限闸门、protocol、guest 策略、session 硬化）。
export const pluginSandboxModule = {
  id: "plugin-sandbox",
  requires: ["mcp-apps-protocol", "shared", "desktop"],
  provides: ["plugin-sandbox"],
  publicEntrypoints: ["index.ts"],
} as const;
