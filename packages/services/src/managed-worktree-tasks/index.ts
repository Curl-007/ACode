// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename. Spec: apps/acode-cli/specs/managed-worktree-port.md.
export { IManagedWorktreeService } from "./contract.js";
export type {
  ManagedWorktreeGroup,
  ManagedWorktreeWorkspace,
  StartManagedWorktreeCreationResult,
} from "./contract.js";
export { createManagedWorktreeService } from "./service.js";
export {
  createWorktreeRemovalGate,
  WORKTREE_REMOVING_ERROR,
  type WorktreeRemovalGate,
} from "./removal-gate.js";
export type { ManagedWorktreeServicePorts, ManagedWorktreeCommand } from "./ports.js";