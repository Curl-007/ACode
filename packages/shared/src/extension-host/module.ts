// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename; P1/P2a 面（docs/plugins/extension-host.md §4）。
// extension-host-protocol 模块清单（architecture-governance managed 模块）。
// domain 层：扩展进程、Window Host、Renderer 三方共用的纯 schema、类型与纯函数，不依赖任何进程。
export const extensionHostProtocolModule = {
  id: "extension-host-protocol",
  requires: ["plugin-host-queries", "shared", "session-control"],
  provides: ["extension-host-protocol"],
  publicEntrypoints: ["index.ts", "contract.ts"],
} as const;