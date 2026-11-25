// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename; v4 method namespace (upstream legacy session/releaseUnderDirectory).
// Spec: apps/acode-cli/specs/managed-worktree-port.md §3.
// 受管 worktree 卸载前的驻留会话释放：目录内会话全部去激活；任一 busy → 整批不释放，
// 返回 busy 清单由调用方（removal gate）裁决。只观察/释放已有进程，绝不拉起 CLI。
import { z } from "zod";

const nonEmptyString = z.string().trim().min(1);

export const v4SessionReleaseUnderDirectoryParamsSchema = z
  .object({ directory: nonEmptyString })
  .strict();
export type V4SessionReleaseUnderDirectoryParams = z.infer<
  typeof v4SessionReleaseUnderDirectoryParamsSchema
>;

export const v4SessionReleaseUnderDirectoryResultSchema = z
  .object({ released: z.array(nonEmptyString), busy: z.array(nonEmptyString) })
  .strict();
export type V4SessionReleaseUnderDirectoryResult = z.infer<
  typeof v4SessionReleaseUnderDirectoryResultSchema
>;