// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename; permanent-deletion (archive purge UI) deferred,
// measure/purge faces only. Spec: packages/services/specs/project-storage-port.md (B2-b).
/**
 * cli-session-data 模块清单（architecture-governance managed 模块）。
 * 层：app。修改 requires 时同步更新 architecture-policy.yaml（检查器会校验两者一致）。
 */
export const cliSessionDataModule = {
  id: "cli-session-data",
  requires: ["shared", "zcode-cli"],
  provides: ["cli-session-data"],
  publicEntrypoints: ["index.ts", "contract.ts"],
} as const;
