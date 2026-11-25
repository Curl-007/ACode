// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；gen-ui-protocol 模块清单（architecture-governance managed 模块）。
// 纯 domain：Gen UI 的文件/状态作用域、widget 状态、tweak 控件与模型上下文 schema，零 IO。
export const genUiProtocolModule = {
  id: "gen-ui-protocol",
  requires: [],
  provides: ["gen-ui-protocol"],
  publicEntrypoints: ["index.ts", "contract.ts"],
} as const;
