// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename; settings Pick narrowed (no sourceServers/connectionProfiles).
// Spec: packages/services/specs/project-storage-port.md.
/**
 * project-storage 模块清单（architecture-governance managed 模块）。
 * 层：adapters。修改 requires 时同步更新 architecture-policy.yaml（检查器会校验两者一致）。
 */
export const projectStorageModule = {
  id: "project-storage",
  requires: ["shared", "sqlite-migrations", "services", "session"],
  provides: ["project-storage"],
  publicEntrypoints: ["index.ts", "contract.ts", "startup-entry.ts"],
} as const;
