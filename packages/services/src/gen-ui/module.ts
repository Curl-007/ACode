// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；gen-ui 服务模块清单（architecture-governance managed 模块）。
// app 层：Gen UI 文档读取、widget 状态存储与沙箱准备；沙箱登记由 desktop 注入。
export const genUiModule = {
  id: "gen-ui",
  requires: ["gen-ui-protocol", "mcp-apps-protocol", "rpc", "services", "shared"],
  provides: ["gen-ui"],
  publicEntrypoints: ["index.ts", "contract.ts"],
} as const;
