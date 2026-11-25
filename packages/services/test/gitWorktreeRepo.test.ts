// 受管 worktree Git 端口（上游 v4 A1，specs/managed-worktree-port.md §6）：
// 两步创建（infra add --no-checkout + populate checkout --detach）/ 受管判定 /
// dirty 预检 / carryChanges / .worktreeinclude 拷贝 / 删除回滚。
// 真实 git 临时仓库夹具（git 不可用则 skip，形态同 gitRefRangeDiff.test.ts）。
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { createGitWorktreeRepo } from "../src/git/managed-worktree/index.js";
import { createGitCommandProvider } from "../src/git/providers/gitCommandProvider.js";
import { parseWorktreeListPorcelain } from "../src/git/managed-worktree/worktree-list.js";

const gitProbe = spawnSync("git", ["--version"], { stdio: "ignore" });
const gitAvailable = gitProbe.status === 0;
const skip = gitAvailable ? false : "git unavailable";

const createdRoots: string[] = [];
after(async () => {
  for (const root of createdRoots) {
    await rm(root, { recursive: true, force: true, maxRetries: 5 });
  }
});

function git(args: string[], cwd: string): string {
  const result = spawnSync("git", args, { cwd, env: process.env, encoding: "utf8" });
  assert.equal(result.status, 0, `git ${args.join(" ")} failed: ${result.stderr}`);
  return result.stdout.trim();
}

async function createFixture(): Promise<{ base: string; repo: string; seed: string }> {
  // Windows tmpdir 可能是 8.3 短路径（ADMINI~1）；repo 内部一律 realpath 归一，夹具同源。
  const base = await realpath(await mkdtemp(join(tmpdir(), "acode-managed-wt-")));
  createdRoots.push(base);
  const repo = join(base, "repo");
  git(["init", "-q", "-b", "main", repo], base);
  git(["config", "user.email", "refrange@test.local"], repo);
  git(["config", "user.name", "worktree-test"], repo);
  await writeFile(join(repo, "a.txt"), "one\n");
  git(["add", "-A"], repo);
  git(["commit", "-q", "-m", "seed"], repo);
  return { base, repo, seed: git(["rev-parse", "HEAD"], repo) };
}

function makeRepo(base: string) {
  return createGitWorktreeRepo({
    commandProvider: createGitCommandProvider(),
    dataBaseDir: () => join(base, "data"),
  });
}

test("porcelain -z 解析：多记录/路径含空格/prunable/bare", () => {
  const output =
    "worktree /main repo\0HEAD " + "a".repeat(40) + "\0branch refs/heads/main\0\0" +
    "worktree /wt two\0HEAD " + "b".repeat(40) + "\0detached\0prunable gitdir file points to non-existent location\0\0";
  const records = parseWorktreeListPorcelain(output);
  assert.equal(records.length, 2);
  assert.equal(records[0]!.path, "/main repo");
  assert.equal(records[0]!.branchName, "main");
  assert.equal(records[1]!.path, "/wt two");
  assert.equal(records[1]!.branchName, null);
  assert.ok(records[1]!.prunable);
});

test("create：两步检出成功，list 命中受管条目，remove 后 bucket 清理", { skip }, async () => {
  const { base, repo, seed } = await createFixture();
  const worktreeRepo = makeRepo(base);
  const outputs: string[] = [];
  let allocated = "";
  const created = await worktreeRepo.create(
    { sourcePath: repo },
    { onOutput: (text) => outputs.push(text), onPathAllocated: (path) => (allocated = path) },
  );
  assert.ok(created.ok, JSON.stringify(created));
  assert.equal(created.worktree.head, seed);
  assert.equal(created.worktree.branchName, null);
  assert.ok(allocated.length > 0);
  // 内容已物化（populate checkout --detach）。
  const content = spawnSync("git", ["show", "HEAD:a.txt"], { cwd: created.cwd, encoding: "utf8" });
  assert.equal(content.stdout, "one\n");
  assert.ok(outputs.join("").includes("Worktree created at"));

  const listed = await worktreeRepo.list({ sourcePath: repo });
  assert.equal(listed.sourceRoot, repo);
  assert.equal(listed.worktrees.length, 1);
  assert.equal(listed.worktrees[0]!.state, "ok");
  assert.equal(listed.worktrees[0]!.dirty, false);

  const resolved = await worktreeRepo.resolveManagedWorktree(created.cwd);
  assert.ok(resolved);
  assert.equal(resolved.sourceRoot, repo);
  // 用户自建 worktree（受管根之外）不是受管条目。
  const manual = join(base, "manual-wt");
  git(["worktree", "add", "--detach", manual, seed], repo);
  assert.equal(await worktreeRepo.resolveManagedWorktree(manual), null);
  git(["worktree", "remove", "--force", manual], repo);

  const removed = await worktreeRepo.remove({ path: created.worktree.path });
  assert.ok(removed.ok, JSON.stringify(removed));
  assert.equal((await worktreeRepo.list({ sourcePath: repo })).worktrees.length, 0);
});

test("create：非法起点 / 非仓库 → 结构化失败；dirty worktree 非 force 删除拒绝", { skip }, async () => {
  const { base, repo } = await createFixture();
  const worktreeRepo = makeRepo(base);
  const badRef = await worktreeRepo.create({ sourcePath: repo, startRef: "no-such-ref" });
  assert.ok(!badRef.ok && badRef.error.code === "invalid-start-ref");
  const notRepo = await worktreeRepo.create({ sourcePath: base });
  assert.ok(!notRepo.ok && notRepo.error.code === "not-repository");

  const created = await worktreeRepo.create({ sourcePath: repo });
  assert.ok(created.ok);
  await writeFile(join(created.cwd, "a.txt"), "changed\n");
  assert.equal(await worktreeRepo.isDirty(created.cwd), true);
  const denied = await worktreeRepo.remove({ path: created.worktree.path });
  assert.ok(!denied.ok && denied.error.code === "worktree-dirty");
  const forced = await worktreeRepo.remove({ path: created.worktree.path, force: true });
  assert.ok(forced.ok);
});

test("carryChanges：暂存/未暂存/未跟踪改动带入新 worktree；与 startRef 互斥", { skip }, async () => {
  const { base, repo } = await createFixture();
  const worktreeRepo = makeRepo(base);
  await writeFile(join(repo, "a.txt"), "staged-change\n");
  git(["add", "a.txt"], repo);
  await writeFile(join(repo, "b.txt"), "untracked\n");
  const created = await worktreeRepo.create({ sourcePath: repo, carryChanges: true });
  assert.ok(created.ok, JSON.stringify(created));
  const a = spawnSync("git", ["show", ":a.txt"], { cwd: created.cwd, encoding: "utf8" });
  assert.equal(a.stdout, "staged-change\n");
  const b = spawnSync("git", ["status", "--porcelain"], { cwd: created.cwd, encoding: "utf8" });
  assert.ok(b.stdout.includes("b.txt"));
  await worktreeRepo.remove({ path: created.worktree.path, force: true });

  const conflict = await worktreeRepo.create({
    sourcePath: repo,
    carryChanges: true,
    startRef: "main",
  });
  assert.ok(!conflict.ok && conflict.error.code === "invalid-start-ref");
});

test(".worktreeinclude：被忽略的声明文件拷贝进新 worktree，未声明的忽略文件不拷贝", { skip }, async () => {
  const { base, repo } = await createFixture();
  const worktreeRepo = makeRepo(base);
  await writeFile(join(repo, ".gitignore"), "*.env\n*.log\n");
  await writeFile(join(repo, ".worktreeinclude"), "*.env\n");
  git(["add", ".gitignore", ".worktreeinclude"], repo);
  git(["commit", "-q", "-m", "include"], repo);
  await writeFile(join(repo, "keep.env"), "SECRET=placeholder\n");
  // 被 .gitignore 忽略但不在 .worktreeinclude 清单的文件：不得拷贝。
  await writeFile(join(repo, "skip.log"), "x\n");
  const created = await worktreeRepo.create({ sourcePath: repo });
  assert.ok(created.ok, JSON.stringify(created));
  const kept = spawnSync("git", ["ls-files", "--others", "--ignored", "--exclude-standard"], {
    cwd: created.cwd,
    encoding: "utf8",
  });
  assert.ok(kept.stdout.includes("keep.env"));
  assert.ok(!kept.stdout.includes("skip.log"));
  await worktreeRepo.remove({ path: created.worktree.path, force: true });
});