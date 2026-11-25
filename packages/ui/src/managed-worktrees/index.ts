// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename; CreatingRows/useTaskWorktreePlacement 随 B2-c 侧栏批次
// （依赖 viewWorktreeCreation store 面与 useIndexedTaskMeta，登记于 managed-worktree-port.md §7）。
// Spec: apps/acode-cli/specs/managed-worktree-port.md.
export type * from "./contract.js";
export { ForkDestinationMenu } from "./ForkDestinationMenu.js";
export { ManagedWorktreeCreationView } from "./ManagedWorktreeCreationView.js";
export { WorktreeBranchPicker, WorktreeToggle } from "./WorktreeComposerControls.js";
export { WorktreeCreatedMarker } from "./WorktreeCreatedMarker.js";
export { WorktreeOutputBlock } from "./WorktreeOutputBlock.js";
export {
  ForkDestinationContext,
  useForkDestination,
  type ForkDestinationValue,
} from "./managedWorktreeContexts.js";
export { formatManagedWorktreeError } from "./managedWorktreeErrors.js";
export { formatWorktreeLabel } from "./worktreeLabel.js";
export { useWorktreeSupport, type WorktreeSupport } from "./useWorktreeSupport.js";
export {
  useManagedWorktreeCreations,
  useManagedWorktreeSettlements,
} from "./useManagedWorktreeCreations.js";