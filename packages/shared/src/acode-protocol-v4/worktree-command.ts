// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: split from command.ts (400-line gate). Spec: managed-worktree-port.md.
import { z } from "zod";

/**
 * 受管 worktree 的创建结果（上游 v4 A1，docs/git/worktree.md §6.6.4）。CLI 把它写成
 * 会话历史中的 timeline part（timelineType = "worktree_creation"），V4 投影为 worktreeCreated 标记。
 */
export const worktreeCreationRecordSchema = z
  .object({
    path: z.string().trim().min(1),
    sha: z.string().trim().min(1),
    ref: z.string().min(1).nullable(),
    output: z.string().max(64 * 1024),
  })
  .strict();
export type WorktreeCreationRecord = z.infer<typeof worktreeCreationRecordSchema>;

/**
 * forkAssistant 把子会话放到同一 workspace 下的另一个 cwd（受管 worktree，§8.2）。
 * childSessionId 由 Host 预分配。strict：未声明字段直接拒绝，不静默丢弃。
 */
export const forkTargetCwdSchema = z
  .object({
    cwd: z.string().trim().min(1),
    childSessionId: z.string().trim().min(1),
    worktreeCreation: worktreeCreationRecordSchema,
  })
  .strict();
export type ForkTargetCwd = z.infer<typeof forkTargetCwdSchema>;