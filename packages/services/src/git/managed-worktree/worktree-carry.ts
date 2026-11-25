// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename (.zcode->.acode patch files); split leaf (400-line gate);
// diff 一律 --no-ext-diff --no-textconv（ACode 硬化矩阵不覆盖 external diff/textconv）；
// git apply 走 infra 透传（spec git-posture-gateway.md R4-10）。
// Spec: apps/acode-cli/specs/managed-worktree-port.md §5。
// fork 带入未提交改动：只读快照（以 commit 为基准）→ 新 worktree 中按暂存区划分应用。
import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { copyOne, stderrDetail, type WorktreeRun } from "./worktree-copy.js";

/** fork 带入改动时的临时补丁文件，写在 bucket 中（worktree 之外），应用后删除。 */
const CARRY_STAGED_PATCH = ".acode-carry-staged.patch";
const CARRY_UNSTAGED_PATCH = ".acode-carry-unstaged.patch";
const FILE_LIST_OUTPUT_BYTES = 32 * 1024 * 1024;
const FILE_LIST_TIMEOUT_MS = 2 * 60_000;

export interface CarriedChanges {
  staged: string;
  unstaged: string;
  untracked: string[];
  count: number;
}

/**
 * 读取 fork 要带入的改动。只执行只读命令，不改动父目录；以 commit 为基准，
 * 保证在以同一 commit 检出的 worktree 中应用时不会冲突。
 */
export async function readCarriedChanges(
  run: WorktreeRun,
  checkoutRoot: string,
  commit: string,
): Promise<CarriedChanges> {
  const read = async (args: string[]) => {
    const result = await run(checkoutRoot, args, FILE_LIST_TIMEOUT_MS, {
      maxOutputBytes: FILE_LIST_OUTPUT_BYTES,
    });
    if (result.exitCode !== 0 || result.outputTruncated)
      throw new Error(`git ${args[0]} failed: ${stderrDetail(result) || "output too large"}`);
    return result.stdout;
  };
  // 补丁必须能应用到原始文件：external diff 与 textconv 显式禁用。
  const staged = await read(["diff", "--cached", "--no-ext-diff", "--no-textconv", "--binary", commit]);
  const unstaged = await read(["diff", "--no-ext-diff", "--no-textconv", "--binary"]);
  const changed = new Set([
    ...(await read(["diff", "--cached", "--name-only", "-z", commit])).split("\0"),
    ...(await read(["diff", "--name-only", "-z"])).split("\0"),
  ]);
  const untracked = (await read(["ls-files", "--others", "--exclude-standard", "-z"]))
    .split("\0")
    .filter(Boolean);
  for (const path of untracked) changed.add(path);
  changed.delete("");
  return { staged, unstaged, untracked, count: changed.size };
}

/** 在新 worktree 中按暂存区划分应用补丁，并复制未跟踪文件；补丁文件放在 bucket 中、worktree 之外。 */
export async function applyCarriedChanges(
  run: WorktreeRun,
  checkoutRoot: string,
  bucketDir: string,
  worktreeRoot: string,
  changes: CarriedChanges,
): Promise<void> {
  const apply = async (name: string, patch: string, args: string[]) => {
    if (!patch) return;
    const file = join(bucketDir, name);
    await writeFile(file, patch);
    try {
      const applied = await run(worktreeRoot, ["apply", ...args, "--binary", file], undefined, {
        posture: "infra",
      });
      if (applied.exitCode !== 0)
        throw new Error(`git apply failed: ${stderrDetail(applied) || applied.exitCode}`);
    } finally {
      await rm(file, { force: true });
    }
  };
  await apply(CARRY_STAGED_PATCH, changes.staged, ["--index"]);
  await apply(CARRY_UNSTAGED_PATCH, changes.unstaged, []);
  for (const path of changes.untracked) await copyOne(checkoutRoot, worktreeRoot, path);
}