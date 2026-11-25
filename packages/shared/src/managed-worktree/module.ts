// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename (.zcode->.acode). Spec: managed-worktree-port.md.
export const moduleDefinition = {
  id: "managed-worktree-shared",
  requires: ["shared"],
  provides: ["managed-worktree-layout", "workspace-hook-trust-identity"],
} as const;
