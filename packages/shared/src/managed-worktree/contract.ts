// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename (.zcode->.acode). Spec: managed-worktree-port.md.
// 受管 worktree 共享契约：目录布局（纯路径）与 Hook Trust identity 解析的输入/端口类型。
export type { ManagedWorktreePathParts } from "./layout.js";
export type {
  ResolveWorkspaceHookTrustIdentityInput,
  WorkspaceHookTrustIdentityFs,
} from "./trust-identity.js";
