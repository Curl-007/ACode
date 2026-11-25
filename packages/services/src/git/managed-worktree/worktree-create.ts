// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename; split leaf (400-line gate); create 两步化
// （infra add --no-checkout + populate checkout --detach，spec git-posture-gateway.md R4-10）。
// Spec: apps/acode-cli/specs/managed-worktree-port.md §5。
// 受管 worktree 创建：起点校验 → bucket 原子占用 → 两步检出 → carry/拷贝 → 失败回滚。
import { randomBytes } from "node:crypto";
import { mkdir, realpath, rm, writeFile } from "node:fs/promises";
import { basename, join, sep } from "node:path";
import type {
  CreateManagedWorktreeRequest,
  CreateManagedWorktreeResult,
  ManagedWorktreeErrorCode,
} from "@acode/shared";
import {
  MANAGED_WORKTREE_SPOTLIGHT_MARKER,
  managedWorktreeDirectoryName,
} from "@acode/shared/managed-worktree";
import { createServiceLogger } from "../../logger/serviceLogger.js";
import { normalizeGitPath } from "../config.js";
import type { GitWorktreeCreateOptions } from "./contract.js";
import { applyCarriedChanges, readCarriedChanges, type CarriedChanges } from "./worktree-carry.js";
import {
  WORKTREE_INCLUDE_FILE,
  copyIncludedFiles,
  stderrDetail,
  type WorktreeRun,
} from "./worktree-copy.js";
import { pathExists } from "./worktree-list.js";

const log = createServiceLogger("git-worktree");

/** add + 物化 checkout 是一次完整检出，大仓库可能需要几十秒；普通 15s 超时会误判失败。 */
const WORKTREE_ADD_TIMEOUT_MS = 10 * 60_000;
/** bucket 冲突时的最大重试次数；4 位 hex 共 65536 个，正常远小于这个次数就能命中空位。 */
const MAX_BUCKET_ATTEMPTS = 64;
const BUCKET_BYTES = 2;
const HEAD_REF = "HEAD";

export interface CreateWorktreeContext {
  run: WorktreeRun;
  /** 已解析的源仓库（checkoutRoot / sourceRoot / relativeCwd）。 */
  source: { checkoutRoot: string; sourceRoot: string; relativeCwd: string };
  /** 受管根目录（未 realpath）。 */
  managedRoot: string;
  platform: NodeJS.Platform;
}

function failure(code: ManagedWorktreeErrorCode, detail?: string) {
  return { ok: false as const, error: { code, ...(detail ? { detail } : {}) } };
}

async function ensureManagedRoot(ctx: CreateWorktreeContext): Promise<string> {
  const root = ctx.managedRoot;
  await mkdir(root, { recursive: true });
  if (ctx.platform === "darwin") {
    const marker = join(root, MANAGED_WORKTREE_SPOTLIGHT_MARKER);
    if (!(await pathExists(marker))) await writeFile(marker, "");
  }
  return await realpath(root);
}

/** 非递归 mkdir 原子占用 bucket；EEXIST 时重新随机，保证并发创建得到不同目录。 */
async function allocateBucket(realManagedRoot: string): Promise<string | null> {
  for (let attempt = 0; attempt < MAX_BUCKET_ATTEMPTS; attempt += 1) {
    const bucketDir = join(realManagedRoot, randomBytes(BUCKET_BYTES).toString("hex"));
    try {
      await mkdir(bucketDir);
      return bucketDir;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
  return null;
}

/** 回滚本次创建：登记过的 worktree 强制移除，再删 bucket 并 prune 半成品登记。 */
async function rollback(ctx: CreateWorktreeContext, bucketDir: string, worktreeRoot: string) {
  await ctx.run(
    ctx.source.sourceRoot,
    ["worktree", "remove", "--force", worktreeRoot],
    undefined,
    { posture: "infra" },
  );
  await rm(bucketDir, { recursive: true, force: true });
  await ctx.run(ctx.source.sourceRoot, ["worktree", "prune"], undefined, { posture: "infra" });
}

/** 起点解析 + 子目录存在性 + carry 快照（create 的前置校验段）。 */
async function prepareCreate(
  ctx: CreateWorktreeContext,
  request: CreateManagedWorktreeRequest,
  emit: (text: string) => void,
): Promise<
  | { ok: true; commit: string; carried: CarriedChanges | null }
  | { ok: false; result: Extract<CreateManagedWorktreeResult, { ok: false }> }
> {
  const { run, source } = ctx;
  if (request.carryChanges && request.startRef?.trim())
    return { ok: false, result: failure("invalid-start-ref") };
  const startRef = request.startRef?.trim() || HEAD_REF;
  const resolved = await run(source.checkoutRoot, [
    "rev-parse",
    "--verify",
    "--quiet",
    "--end-of-options",
    `${startRef}^{commit}`,
  ]);
  const commit = resolved.stdout.trim();
  if (resolved.exitCode !== 0 || !commit)
    return { ok: false, result: failure("invalid-start-ref", startRef) };
  if (source.relativeCwd) {
    // 项目主目录是仓库子目录时，起点 commit 中必须存在该子目录，否则任务 cwd 无从建立。
    const treePath = `${commit}:${normalizeGitPath(source.relativeCwd.split(sep).join("/"))}`;
    const kind = await run(source.checkoutRoot, ["cat-file", "-t", treePath]);
    if (kind.exitCode !== 0 || kind.stdout.trim() !== "tree") {
      return { ok: false, result: failure("start-ref-missing-subdir", source.relativeCwd) };
    }
  }
  // 带入改动的快照在检出前读取：之后父任务的改动不带入。
  let carried: CarriedChanges | null = null;
  if (request.carryChanges) {
    try {
      carried = await readCarriedChanges(run, source.checkoutRoot, commit);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      emit(`[error] Failed to read uncommitted changes: ${detail}\n`);
      return { ok: false, result: failure("carry-failed", detail) };
    }
  }
  return { ok: true, commit, carried };
}

export async function createManagedWorktree(
  ctx: CreateWorktreeContext,
  request: CreateManagedWorktreeRequest,
  createOptions: GitWorktreeCreateOptions = {},
): Promise<CreateManagedWorktreeResult> {
  const { run, source } = ctx;
  const emit = (text: string) => createOptions.onOutput?.(text);
  emit("[info] Starting worktree creation\n");
  const prepared = await prepareCreate(ctx, request, emit);
  if (!prepared.ok) return prepared.result;
  const { commit, carried } = prepared;

  const realManagedRoot = await ensureManagedRoot(ctx);
  const bucketDir = await allocateBucket(realManagedRoot);
  if (!bucketDir) return failure("bucket-exhausted");
  const worktreeRoot = join(bucketDir, managedWorktreeDirectoryName(source.sourceRoot));
  createOptions.onPathAllocated?.(worktreeRoot);

  // ACode 两步创建（posture R4-10）：infra 档 add 必含 --no-checkout（网络+hooks
  // 复合面收口），内容物化由 populate 档 `checkout --detach <sha>` 完成（不建分支）。
  const added = await run(
    source.checkoutRoot,
    ["worktree", "add", "--detach", "--no-checkout", worktreeRoot, commit],
    WORKTREE_ADD_TIMEOUT_MS,
    { onOutput: emit, posture: "infra" },
  );
  const populated =
    added.exitCode === 0 && !added.timedOut
      ? await run(worktreeRoot, ["checkout", "--detach", commit], WORKTREE_ADD_TIMEOUT_MS, {
          onOutput: emit,
          posture: "populate",
        })
      : added;
  if (populated.exitCode !== 0 || populated.timedOut) {
    // 回滚只针对本次占用的 bucket；随后 prune 清掉 git 里可能残留的半成品登记。
    await rm(bucketDir, { recursive: true, force: true });
    await run(source.sourceRoot, ["worktree", "prune"], undefined, { posture: "infra" });
    log.warn(
      undefined,
      `worktree add failed source=${source.sourceRoot} bucket=${basename(bucketDir)}`,
    );
    return failure("git-failed", stderrDetail(populated));
  }

  const realWorktreeRoot = await realpath(worktreeRoot);
  emit(`Worktree created at ${realWorktreeRoot}\n`);
  if (carried) {
    try {
      await applyCarriedChanges(run, source.checkoutRoot, bucketDir, realWorktreeRoot, carried);
      emit(
        `Carried ${carried.count} changed file${carried.count === 1 ? "" : "s"} from ${source.checkoutRoot}\n`,
      );
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      emit(`[error] Failed to carry uncommitted changes: ${detail}\n`);
      await rollback(ctx, bucketDir, realWorktreeRoot);
      return failure("carry-failed", detail);
    }
  }
  try {
    // 拷贝来源始终是源仓库主 checkout（fork 时父任务可能在另一个 worktree 中）。
    const copied = await copyIncludedFiles(run, source.sourceRoot, realWorktreeRoot);
    if (copied > 0)
      emit(`Copied ${copied} file${copied === 1 ? "" : "s"} from ${WORKTREE_INCLUDE_FILE}\n`);
  } catch (error) {
    // 任一文件拷贝失败即整个创建失败：缺文件的 worktree 往往跑不起来，用户修复后可重试。
    const detail = error instanceof Error ? error.message : String(error);
    emit(`[error] Failed to copy ${detail}\n`);
    await rollback(ctx, bucketDir, realWorktreeRoot);
    return failure("copy-failed", detail);
  }
  log.info(
    undefined,
    `managed worktree created source=${source.sourceRoot} path=${realWorktreeRoot}`,
  );
  return {
    ok: true,
    worktree: {
      path: realWorktreeRoot,
      bucket: basename(bucketDir),
      sourceRoot: source.sourceRoot,
      head: commit,
      branchName: null,
      state: "ok",
      dirty: false,
    },
    cwd: source.relativeCwd ? join(realWorktreeRoot, source.relativeCwd) : realWorktreeRoot,
  };
}