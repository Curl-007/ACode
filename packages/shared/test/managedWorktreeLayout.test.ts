// 受管 worktree 布局与 trust identity（上游 v4 A1，apps/acode-cli/specs/managed-worktree-port.md §6.1/6.2）。
import assert from "node:assert/strict";
import { join, sep } from "node:path";
import { test } from "node:test";
import {
  isManagedWorktreeBucket,
  isPathInside,
  isSamePath,
  managedWorktreeDirectoryName,
  mapProjectRootsIntoWorktree,
  parseManagedWorktreePath,
  resolveManagedWorktreeRoot,
} from "../src/managed-worktree/index.js";

const ROOT = resolveManagedWorktreeRoot(join(sep, "data-base"));

test("受管根目录 = <dataBaseDir>/.acode/worktrees", () => {
  assert.equal(ROOT, join(sep, "data-base", ".acode", "worktrees"));
});

test("bucket 只认 4 位小写 hex", () => {
  assert.ok(isManagedWorktreeBucket("0a3f"));
  assert.ok(!isManagedWorktreeBucket("0A3F"));
  assert.ok(!isManagedWorktreeBucket("abc"));
  assert.ok(!isManagedWorktreeBucket("abcde"));
  assert.ok(!isManagedWorktreeBucket("ghij"));
});

test("布局解析：合法两级命中、更深路径带 relativePath、越界/畸形返回 null", () => {
  const wt = join(ROOT, "0a3f", "repo");
  const parts = parseManagedWorktreePath(ROOT, wt);
  assert.ok(parts);
  assert.equal(parts.bucket, "0a3f");
  assert.equal(parts.name, "repo");
  assert.equal(parts.worktreeRoot, wt);
  assert.equal(parts.relativePath, "");

  const inner = parseManagedWorktreePath(ROOT, join(wt, "src", "app"));
  assert.ok(inner);
  assert.equal(inner.worktreeRoot, wt);
  assert.equal(inner.relativePath, join("src", "app"));

  assert.equal(parseManagedWorktreePath(ROOT, join(sep, "elsewhere", "0a3f", "repo")), null);
  assert.equal(parseManagedWorktreePath(ROOT, join(ROOT, "0a3f")), null);
  assert.equal(parseManagedWorktreePath(ROOT, join(ROOT, "zzzz", "repo")), null);
});

test("isSamePath / isPathInside 边界", () => {
  const a = join(ROOT, "0a3f", "repo");
  assert.ok(isSamePath(a, join(a, ".")));
  assert.ok(isPathInside(a, join(a, "src")));
  assert.ok(isPathInside(a, a));
  assert.ok(!isPathInside(a, join(ROOT, "0a3f", "repo-sibling")));
  assert.ok(!isPathInside(a, ROOT));
});

test("worktree 目录名 = 源仓库 basename", () => {
  assert.equal(managedWorktreeDirectoryName(join(sep, "projects", "my-repo")), "my-repo");
});

test("mapProjectRootsIntoWorktree：源仓库内 root 映射；等于 cwd 的剔除，外部 root 原样保留", () => {
  const sourceRoot = join(sep, "projects", "repo");
  const worktreeRoot = join(ROOT, "0a3f", "repo");
  const cwd = join(worktreeRoot, "packages", "app");
  const mapped = mapProjectRootsIntoWorktree(
    [sourceRoot, join(sourceRoot, "packages", "app"), join(sep, "elsewhere")],
    { sourceRoot, worktreeRoot, cwd },
  );
  // 主 root 映射为 worktreeRoot；与 cwd 相同的映射剔除（cwd 已是任务目录）；外部 root 保留原路径。
  assert.deepEqual(mapped, [worktreeRoot, join(sep, "elsewhere")]);
});