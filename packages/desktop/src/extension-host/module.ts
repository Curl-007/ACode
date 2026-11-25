// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: B5-a 起经 @acode/shared/mcp-apps 取 MCP Apps 常量（requires 加 shared）；
// 监管器在 main/（unmanaged desktop 域）。
// extension-host 模块清单（architecture-governance managed 模块）。
// adapters 层：扩展进程入口、注册表、ctx 运行时；Main 侧监管器（崩溃预算、存活探测、环境变量白名单、重新加载）。
export const extensionHostModule = {
  id: "extension-host",
  requires: ["extension-host-protocol", "mcp-apps-protocol", "rpc", "desktop", "shared"],
  provides: ["extension-host-process", "extension-host-supervisor"],
  publicEntrypoints: ["index.ts", "contract.ts", "../main/extensionHostSupervisor.ts"],
} as const;
