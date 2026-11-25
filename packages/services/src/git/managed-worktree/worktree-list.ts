// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename; split leaf (400-line gate).
// Spec: apps/acode-cli/specs/managed-worktree-port.md.
// `git worktree list --porcelain -z` 解析与受管条目判定。纯解析 + 注入式查询，不缓存副本。
import { stat } from "node:fs/promises";
import { join } from "node:path";
import type { ManagedWorktreeInfo } from "@acode/shared";
import { parseManagedWorktreePath } from "@acode/shared/managed-worktree";

const GIT_DIRNAME = ".git";

export interface PorcelainWorktree {
  path: string;
  head: string | null;
  branchName: string | null;
  prunable: boolean;
  bare: boolean;
}

/** 解析 `git worktree list --porcelain -z`：字段以 NUL 分隔，记录之间多一个空字段。 */
export function parseWorktreeListPorcelain(output: string): PorcelainWorktree[] {
  const records: PorcelainWorktree[] = [];
  let current: PorcelainWorktree | null = null;
  for (const field of output.split("\0")) {
    if (field === "") {
      if (current) records.push(current);
      current = null;
      continue;
    }
    const spaceIndex = field.indexOf(" ");
    const key = spaceIndex < 0 ? field : field.slice(0, spaceIndex);
    const value = spaceIndex < 0 ? "" : field.slice(spaceIndex + 1);
    if (key === "worktree") {
      if (current) records.push(current);
      current = { path: value, head: null, branchName: null, prunable: false, bare: false };
      continue;
    }
    if (!current) continue;
    if (key === "HEAD") current.head = value || null;
    else if (key === "branch") current.branchName = value.replace(/^refs\/heads\//, "");
    else if (key === "prunable") current.prunable = true;
    else if (key === "bare") current.bare = true;
  }
  if (current) records.push(current);
  return records;
}

export async function pathExists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

/** porcelain 记录 → 受管条目：布局命中 + .git 反向链接文件校验；非受管返回 null。 */
export async function toManagedInfo(
  record: PorcelainWorktree,
  sourceRoot: string,
  realManagedRoot: string,
  helpers: {
    realpathOr(path: string): Promise<string>;
    isDirty(worktreeRoot: string): Promise<boolean | null>;
  },
): Promise<ManagedWorktreeInfo | null> {
  if (record.bare) return null;
  const exists = !record.prunable && (await pathExists(record.path));
  const candidate = exists ? await helpers.realpathOr(record.path) : record.path;
  const parts = parseManagedWorktreePath(realManagedRoot, candidate);
  // 只认 <root>/<bucket>/<name> 根本身；用户自建 worktree 或更深的路径都不是受管条目。
  if (!parts || parts.relativePath !== "") return null;
  if (exists) {
    const dotGit = await stat(join(candidate, GIT_DIRNAME)).catch(() => null);
    if (!dotGit?.isFile()) return null;
  }
  return {
    path: candidate,
    bucket: parts.bucket,
    sourceRoot,
    head: exists ? record.head : null,
    branchName: exists ? record.branchName : null,
    state: exists ? "ok" : "missing",
    dirty: exists ? await helpers.isDirty(candidate) : null,
  };
}