// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；plugin-host-queries 模块清单（architecture-governance managed 模块）。
// 层：domain。范围：扩展进程的 App → CLI 插件只读查询线格式（敏感选项读取、composer `@` 候选项）。
// 只放 schema 与类型；CLI 侧实现与 App 侧客户端随 B5-b 落地。
export const pluginHostQueriesModule = {
  id: "plugin-host-queries",
  requires: [],
  provides: ["plugin-host-queries"],
  publicEntrypoints: ["contract.ts"],
} as const;
