// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename (.zcode->.acode). Spec: managed-worktree-port.md.
export * from "./contract.js";
export {
  MANAGED_WORKTREE_BUCKET_LENGTH,
  MANAGED_WORKTREE_HOME_SEGMENTS,
  MANAGED_WORKTREE_SPOTLIGHT_MARKER,
  mapProjectRootsIntoWorktree,
  isManagedWorktreeBucket,
  isPathInside,
  isSamePath,
  managedWorktreeDirectoryName,
  parseManagedWorktreePath,
  resolveManagedWorktreeRoot,
} from "./layout.js";
export {
  resolveManagedWorktreeSourcePath,
  resolveWorkspaceHookTrustIdentity,
} from "./trust-identity.js";
