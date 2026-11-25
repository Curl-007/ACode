// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: B1-b requires（plugin-ui/mcp-apps-protocol 随 B5）。
// extension-slots 模块清单（architecture-governance managed 模块）。
// Renderer：贡献表快照 store、composer.status 插槽、启动页「扩展」分区、扩展视图标签页、屏幕会话报告。
export const extensionSlotsModule = {
  id: "extension-slots",
  requires: ["ui", "shared", "services", "extension-host-protocol"],
  provides: ["extension-slots-components"],
  publicEntrypoints: ["index.ts", "contract.ts"],
} as const;
