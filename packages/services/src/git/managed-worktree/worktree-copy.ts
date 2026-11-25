// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename; split leaf (400-line gate); run 注入带 posture。
// Spec: apps/acode-cli/specs/managed-worktree-port.md.
// .worktreeinclude 声明的被忽略文件拷贝：清单取候选 → check-ignore 过滤 → 写时复制。
import { constants as fsConstants } from "node:fs";
import { copyFile, lstat, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { GitCommandExecutionResult } from "../providers/gitCommandProvider.js";
import type { GitPosture } from "@acode/shared";
import { pathExists } from "./worktree-list.js";

/** 源仓库根目录中声明「新 worktree 需要拷贝哪些被忽略文件」的清单。 */
export const WORKTREE_INCLUDE_FILE = ".worktreeinclude";
/** 清单可能展开到很多文件；列举命令单独放宽输出与超时，避免默认 512KB 截断。 */
const FILE_LIST_OUTPUT_BYTES = 32 * 1024 * 1024;
const FILE_LIST_TIMEOUT_MS = 2 * 60_000;
/** check-ignore 按参数批量传入候选路径，控制单条命令行长度（Windows 命令行上限约 32K）。 */
const CHECK_IGNORE_BATCH = 100;
const COPY_CONCURRENCY = 16;
/** 写时复制优先（APFS / btrfs / xfs），不支持时由 Node 退回普通拷贝；EXCL 保证不覆盖已有文件。 */
const COPY_MODE = fsConstants.COPYFILE_EXCL | fsConstants.COPYFILE_FICLONE;

export class WorktreeCopyError extends Error {
  constructor(
    readonly relativePath: string,
    cause: unknown,
  ) {
    super(`${relativePath}: ${cause instanceof Error ? cause.message : String(cause)}`);
  }
}

export type WorktreeRun = (
  cwd: string,
  args: string[],
  timeoutMs?: number,
  extra?: {
    maxOutputBytes?: number;
    onOutput?: (text: string) => void;
    /** 缺省 read 档；写形（worktree add/remove/prune/apply）显式声明 infra，物化 checkout 声明 populate。 */
    posture?: GitPosture;
  },
) => Promise<GitCommandExecutionResult>;

export function stderrDetail(result: GitCommandExecutionResult, limit = 2_000): string {
  return (result.stderr || result.stdout).trim().slice(0, limit);
}

/** 目标路径的任一父目录是符号链接时拒绝，防止写到 worktree 之外。 */
async function assertNoSymlinkParent(worktreeRoot: string, relativePath: string): Promise<void> {
  let current = worktreeRoot;
  for (const segment of dirname(relativePath)
    .split(/[\\/]/)
    .filter((part) => part && part !== ".")) {
    current = join(current, segment);
    const info = await lstat(current).catch(() => null);
    if (!info) return;
    if (info.isSymbolicLink()) throw new Error("path passes through a symbolic link");
  }
}

export async function copyOne(
  sourceRoot: string,
  worktreeRoot: string,
  relativePath: string,
): Promise<boolean> {
  const from = join(sourceRoot, relativePath);
  // lstat：符号链接本身不跟随，直接跳过；只拷贝普通文件。
  const info = await lstat(from).catch(() => null);
  if (!info?.isFile()) return false;
  try {
    await assertNoSymlinkParent(worktreeRoot, relativePath);
    const to = join(worktreeRoot, relativePath);
    await mkdir(dirname(to), { recursive: true });
    await copyFile(from, to, COPY_MODE);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return false;
    throw new WorktreeCopyError(relativePath, error);
  }
}

/**
 * 计算需要拷贝的相对路径：被 .worktreeinclude 匹配、未跟踪，并且被仓库标准规则忽略。
 * 先用清单取候选（通常很少），再用 check-ignore 过滤，不列举仓库里全部被忽略的文件。
 */
async function listIncludedIgnoredFiles(run: WorktreeRun, sourceRoot: string): Promise<string[]> {
  if (!(await pathExists(join(sourceRoot, WORKTREE_INCLUDE_FILE)))) return [];
  const candidates = await run(
    sourceRoot,
    ["ls-files", "--others", "--ignored", `--exclude-from=${WORKTREE_INCLUDE_FILE}`, "-z"],
    FILE_LIST_TIMEOUT_MS,
    { maxOutputBytes: FILE_LIST_OUTPUT_BYTES },
  );
  if (candidates.exitCode !== 0 || candidates.outputTruncated)
    throw new WorktreeCopyError(WORKTREE_INCLUDE_FILE, stderrDetail(candidates));
  const paths = candidates.stdout.split("\0").filter(Boolean);
  const ignored: string[] = [];
  for (let index = 0; index < paths.length; index += CHECK_IGNORE_BATCH) {
    const batch = paths.slice(index, index + CHECK_IGNORE_BATCH);
    // git 2.46 实测：check-ignore 的 -z 输出仅 --stdin 形支持（fatal: -z only makes
    // sense with --stdin）；位置参数批改用换行分隔 + core.quotePath=false（防非 ASCII
    // 路径被 C 引号转义）。上游 -z 形在 ACode git 版本域不可用，语义等价替换。
    const checked = await run(sourceRoot, [
      "-c", "core.quotePath=false", "check-ignore", "--", ...batch,
    ]);
    // exit 1 = 这一批都没有被忽略；其他非 0 是真实错误。
    if (checked.exitCode === 1) continue;
    if (checked.exitCode !== 0)
      throw new WorktreeCopyError(WORKTREE_INCLUDE_FILE, stderrDetail(checked));
    ignored.push(...checked.stdout.split(/\r?\n/).filter(Boolean));
  }
  return ignored;
}

export async function copyIncludedFiles(
  run: WorktreeRun,
  sourceRoot: string,
  worktreeRoot: string,
): Promise<number> {
  const paths = await listIncludedIgnoredFiles(run, sourceRoot);
  let copied = 0;
  let next = 0;
  const worker = async () => {
    while (next < paths.length) {
      const relativePath = paths[next++]!;
      if (await copyOne(sourceRoot, worktreeRoot, relativePath)) copied += 1;
    }
  };
  await Promise.all(Array.from({ length: Math.min(COPY_CONCURRENCY, paths.length) }, worker));
  return copied;
}