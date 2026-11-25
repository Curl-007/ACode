// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename. Spec: apps/acode-cli/specs/managed-worktree-port.md.
export const moduleDefinition = {
  id: "managed-worktree-tasks",
  requires: [
    "shared",
    "services",
    "project-storage",
    "managed-worktree-shared",
    "managed-worktree-repo",
    "rpc",
  ],
  provides: ["managed-worktree-service"],
} as const;