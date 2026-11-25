// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；service.js（node:crypto）不进本 barrel——
// 浏览器安全不变量（spec: session-module-boundary.md），实现只经深引（node.ts）。
export { IManagedWorktreeService } from "./contract.js";
export type {
  ManagedWorktreeGroup,
  ManagedWorktreeWorkspace,
  StartManagedWorktreeCreationResult,
} from "./contract.js";
export type { WorktreeRemovalGate } from "./removal-gate.js";
export type { ManagedWorktreeServicePorts, ManagedWorktreeCommand } from "./ports.js";