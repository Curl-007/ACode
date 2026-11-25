// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename; create split into repo/carry/copy leaves (400-line gate).
// Spec: apps/acode-cli/specs/managed-worktree-port.md.
export type { GitWorktreeCreateOptions, GitWorktreeRepo } from "./contract.js";
export { WORKTREE_INCLUDE_FILE, createGitWorktreeRepo } from "./gitWorktreeRepo.js";
export { parseWorktreeListPorcelain } from "./worktree-list.js";