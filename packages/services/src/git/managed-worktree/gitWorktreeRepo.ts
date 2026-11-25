// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename; dataBaseDir 注入（ACODE_DATA_BASE_DIR 语义归调用方）；
// create/carry/copy/列表解析拆叶（400 行门）；写形显式 posture（git-posture-gateway R4-10）。
// Spec: apps/acode-cli/specs/managed-worktree-port.md。
// 受管 worktree 的 Git 操作。唯一事实源是 `git worktree list --porcelain -z` + 受管目录布局；
// 本模块不缓存、不持久化任何副本。任务占用检查不在这里，由 Host 编排负责。
import { realpath, rmdir } from "node:fs/promises";
import { basename, dirname, relative } from "node:path";
import type {
  CreateManagedWorktreeRequest,
  CreateManagedWorktreeResult,
  ListManagedWorktreesRequest,
  ListManagedWorktreesResult,
  ManagedWorktreeErrorCode,
  ManagedWorktreeInfo,
  ManagedWorktreeStartRefs,
  PruneWorktreesRequest,
  RemoveManagedWorktreeRequest,
  RemoveManagedWorktreeResult,
} from "@acode/shared";
import {
  isSamePath,
  parseManagedWorktreePath,
  resolveManagedWorktreeRoot,
} from "@acode/shared/managed-worktree";
import { createServiceLogger } from "../../logger/serviceLogger.js";
import {
  DEFAULT_GIT_COMMAND_TIMEOUT_MS,
  DEFAULT_GIT_OUTPUT_BYTES,
} from "../config.js";
import type { GitCommandProvider } from "../providers/gitCommandProvider.js";
import type { GitWorktreeCreateOptions, GitWorktreeRepo } from "./contract.js";
import { stderrDetail, type WorktreeRun } from "./worktree-copy.js";
import { createManagedWorktree } from "./worktree-create.js";
import {
  parseWorktreeListPorcelain,
  pathExists,
  toManagedInfo,
  type PorcelainWorktree,
} from "./worktree-list.js";

export { WORKTREE_INCLUDE_FILE } from "./worktree-copy.js";

const log = createServiceLogger("git-worktree");

/** `git worktree remove` 需要删除整棵目录树（含被忽略的依赖目录）。 */
const WORKTREE_REMOVE_TIMEOUT_MS = 5 * 60_000;
const GIT_DIRNAME = ".git";

interface SourceRepository {
  /** sourcePath 所在 checkout 的 toplevel（执行 worktree add 的位置）。 */
  checkoutRoot: string;
  /** 主仓库 toplevel（common dir 的父目录）。 */
  sourceRoot: string;
  /** sourcePath 相对 checkoutRoot 的路径，用于计算 worktree 中的任务 cwd。 */
  relativeCwd: string;
}

function failure(code: ManagedWorktreeErrorCode, detail?: string) {
  return { ok: false as const, error: { code, ...(detail ? { detail } : {}) } };
}

async function realpathOr(path: string): Promise<string> {
  try {
    return await realpath(path);
  } catch {
    return path;
  }
}

export function createGitWorktreeRepo(options: {
  commandProvider: GitCommandProvider;
  /** 数据根目录（与 CLI 一致：ACODE_DATA_BASE_DIR 优先，否则 homedir；解析归调用方）。 */
  dataBaseDir: () => string;
  platform?: NodeJS.Platform;
}): GitWorktreeRepo {
  const { commandProvider } = options;
  const platform = options.platform ?? process.platform;

  const run: WorktreeRun = (cwd, args, timeoutMs = DEFAULT_GIT_COMMAND_TIMEOUT_MS, extra = {}) =>
    commandProvider.run({
      cwd,
      args,
      timeoutMs,
      maxOutputBytes: extra.maxOutputBytes ?? DEFAULT_GIT_OUTPUT_BYTES,
      ...(extra.posture ? { posture: extra.posture } : {}),
      ...(extra.onOutput ? { onOutput: ({ text }) => extra.onOutput?.(text) } : {}),
    });

  function managedRoot(): string {
    return resolveManagedWorktreeRoot(options.dataBaseDir());
  }

  async function resolveSourceRepository(sourcePath: string): Promise<SourceRepository | null> {
    const realSource = await realpathOr(sourcePath);
    const result = await run(realSource, [
      "rev-parse",
      "--path-format=absolute",
      "--show-toplevel",
      "--git-common-dir",
    ]);
    if (result.exitCode !== 0) return null;
    const [toplevel, commonDir] = result.stdout.split(/\r?\n/).filter(Boolean);
    if (!toplevel || !commonDir) return null;
    const checkoutRoot = await realpathOr(toplevel);
    const realCommon = await realpathOr(commonDir);
    // 只支持普通仓库（common dir = <toplevel>/.git）；bare 仓库没有可作为源的工作区。
    if (basename(realCommon) !== GIT_DIRNAME) return null;
    return {
      checkoutRoot,
      sourceRoot: dirname(realCommon),
      relativeCwd: relative(checkoutRoot, realSource),
    };
  }

  async function listPorcelain(sourceRoot: string): Promise<PorcelainWorktree[] | null> {
    const result = await run(sourceRoot, ["worktree", "list", "--porcelain", "-z"]);
    if (result.exitCode !== 0) return null;
    return parseWorktreeListPorcelain(result.stdout);
  }

  /** 与删除预检同一判定：有修改或未跟踪文件即为 dirty；读取失败按 null（未知）处理。 */
  async function isDirty(worktreeRoot: string): Promise<boolean | null> {
    const status = await run(worktreeRoot, [
      "status",
      "--porcelain",
      "-z",
      "--untracked-files=normal",
    ]);
    return status.exitCode === 0 ? status.stdout.length > 0 : null;
  }

  async function list(request: ListManagedWorktreesRequest): Promise<ListManagedWorktreesResult> {
    const source = await resolveSourceRepository(request.sourcePath);
    if (!source) return { sourceRoot: null, worktrees: [] };
    const root = managedRoot();
    if (!(await pathExists(root))) return { sourceRoot: source.sourceRoot, worktrees: [] };
    const realManagedRoot = await realpathOr(root);
    const records = (await listPorcelain(source.sourceRoot)) ?? [];
    const worktrees: ManagedWorktreeInfo[] = [];
    for (const record of records) {
      const info = await toManagedInfo(record, source.sourceRoot, realManagedRoot, {
        realpathOr,
        isDirty,
      });
      if (info) worktrees.push(info);
    }
    return { sourceRoot: source.sourceRoot, worktrees };
  }

  async function create(
    request: CreateManagedWorktreeRequest,
    createOptions: GitWorktreeCreateOptions = {},
  ): Promise<CreateManagedWorktreeResult> {
    const source = await resolveSourceRepository(request.sourcePath);
    if (!source) return failure("not-repository");
    return createManagedWorktree(
      { run, source, managedRoot: managedRoot(), platform },
      request,
      createOptions,
    );
  }

  async function resolveManagedWorktree(
    path: string,
  ): Promise<{ worktreeRoot: string; sourceRoot: string } | null> {
    const root = managedRoot();
    if (!(await pathExists(root))) return null;
    const parts = parseManagedWorktreePath(await realpathOr(root), await realpathOr(path));
    if (!parts || !(await pathExists(parts.worktreeRoot))) return null;
    const source = await resolveSourceRepository(parts.worktreeRoot);
    if (!source || !isSamePath(source.checkoutRoot, parts.worktreeRoot)) return null;
    const records = (await listPorcelain(source.sourceRoot)) ?? [];
    const registered = await Promise.all(records.map((record) => realpathOr(record.path)));
    if (!registered.some((registeredPath) => isSamePath(registeredPath, parts.worktreeRoot))) {
      return null;
    }
    return { worktreeRoot: parts.worktreeRoot, sourceRoot: source.sourceRoot };
  }

  async function remove(
    request: RemoveManagedWorktreeRequest,
  ): Promise<RemoveManagedWorktreeResult> {
    const managed = await resolveManagedWorktree(request.path);
    if (!managed || !isSamePath(managed.worktreeRoot, await realpathOr(request.path))) {
      return failure("not-managed");
    }
    if (!request.force) {
      // 预检只为给出结构化原因；真正的保护仍是不带 --force 的 git worktree remove。
      const dirty = await isDirty(managed.worktreeRoot);
      if (dirty === null) return failure("git-failed");
      if (dirty) return failure("worktree-dirty");
    }
    // force 只由编排层在「没有任务使用」时传入，用于清理中断留下的残留。
    const removed = await run(
      managed.sourceRoot,
      ["worktree", "remove", ...(request.force ? ["--force"] : []), managed.worktreeRoot],
      WORKTREE_REMOVE_TIMEOUT_MS,
      { posture: "infra" },
    );
    if (removed.exitCode !== 0 || removed.timedOut) {
      return failure("git-failed", stderrDetail(removed));
    }
    // bucket 只放一个 worktree；为空才删除，非空（例如 Windows 上删除未完成）保留现场。
    await rmdir(dirname(managed.worktreeRoot)).catch(() => undefined);
    log.info(
      undefined,
      `managed worktree removed source=${managed.sourceRoot} path=${managed.worktreeRoot}`,
    );
    return { ok: true };
  }

  async function prune(request: PruneWorktreesRequest): Promise<void> {
    const source = await resolveSourceRepository(request.sourcePath);
    if (!source) return;
    await run(source.sourceRoot, ["worktree", "prune"], undefined, { posture: "infra" });
  }

  async function listStartRefs(request: {
    sourcePath: string;
  }): Promise<ManagedWorktreeStartRefs | null> {
    const source = await resolveSourceRepository(request.sourcePath);
    if (!source) return null;
    // 起点从 sourcePath 所在 checkout 解析，与 create 使用的 checkoutRoot 保持一致。
    const [headResult, branchResult, refsResult] = await Promise.all([
      run(source.checkoutRoot, ["rev-parse", "--verify", "--quiet", "HEAD"]),
      run(source.checkoutRoot, ["symbolic-ref", "--quiet", "--short", "HEAD"]),
      run(source.checkoutRoot, [
        "for-each-ref",
        "--format=%(refname)",
        "refs/heads",
        "refs/remotes",
      ]),
    ]);
    const sha = headResult.exitCode === 0 ? headResult.stdout.trim() : "";
    const localBranches: string[] = [];
    const remoteBranches: string[] = [];
    for (const ref of refsResult.stdout.split(/\r?\n/).filter(Boolean)) {
      if (ref.startsWith("refs/heads/")) localBranches.push(ref.slice("refs/heads/".length));
      // <remote>/HEAD 是符号引用，不是可选的起点分支。
      else if (ref.startsWith("refs/remotes/") && !ref.endsWith("/HEAD"))
        remoteBranches.push(ref.slice("refs/remotes/".length));
    }
    return {
      head: sha
        ? {
            sha,
            branchName: branchResult.exitCode === 0 ? branchResult.stdout.trim() || null : null,
          }
        : null,
      localBranches,
      remoteBranches,
    };
  }

  return { list, create, remove, prune, resolveManagedWorktree, listStartRefs, isDirty };
}