// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename; connection-membership (Source Server profiles) deferred.
// Spec: packages/services/specs/project-storage-port.md (B2-b).
/**
 * remote-projects 模块清单（architecture-governance managed 模块）。
 * 层：adapters。修改 requires 时同步更新 architecture-policy.yaml（检查器会校验两者一致）。
 */
export const remoteProjectsModule = {
  id: "remote-projects",
  requires: ["services", "shared", "project-storage", "rpc"],
  provides: ["remote-projects"],
  publicEntrypoints: ["index.ts", "contract.ts"],
} as const;
