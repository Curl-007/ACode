// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename; B2-c 追加 useTaskWorktreePlacement（会话 cwd 与受管 worktree 位置）；
// CreatingRows 侧栏行依赖项目侧栏（B2），仍待立项。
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
  useTaskWorktreePlacement,
  type TaskWorktreePlacement,
} from "./useTaskWorktreePlacement.js";
export {
  useManagedWorktreeCreations,
  useManagedWorktreeSettlements,
} from "./useManagedWorktreeCreations.js";