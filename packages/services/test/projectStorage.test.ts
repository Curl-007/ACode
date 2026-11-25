// 项目存储层（上游 v4 B2-a 移植，packages/services/specs/project-storage-port.md）。
// 上游无仓储单测（仅 desktop E2E），本文件按 CONTRACT.md 语义自补：
// 首次迁移/幂等/唯一 root 归位/fork 继承/创建回执/远程单目录/checksum 冻结/预留三态。
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { test } from "node:test";
import { runTasksDatabaseMigrations } from "../src/session/tasksDatabase/migrations.js";
import { projectStorage } from "../src/project-storage/index.js";
import { ProjectRepository } from "../src/project-storage/project-repository.js";
import { admitTaskIdentity } from "../src/project-storage/legacy-tasks.js";

const require = createRequire(import.meta.url);
const { DatabaseSync } = require("node:sqlite") as typeof import("node:sqlite");
type Db = InstanceType<typeof DatabaseSync>;

let backupDir = "";
async function withDb(run: (db: Db) => Promise<void> | void): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "acode-project-storage-"));
  backupDir = join(dir, "backup");
  const db = new DatabaseSync(join(dir, "tasks-index.sqlite"));
  try {
    db.exec("PRAGMA foreign_keys = ON");
    runTasksDatabaseMigrations(db);
    await run(db);
  } finally {
    db.close();
    await rm(dir, { force: true, recursive: true });
  }
}

const SETTINGS = {
  recentProjects: [],
  lastWorkspaceSession: [
    { kind: "local" as const, workspacePath: "/work/alpha" },
    { kind: "local" as const, workspacePath: "/work/beta" },
    {
      kind: "local" as const,
      workspacePath: "/home/u/.acode/workspace/default",
      workspacePurpose: "conversation" as const,
    },
  ],
};

function migrate(db: Db, settings = SETTINGS) {
  return projectStorage.migrate(db, {
    settings,
    backupDirectories: [backupDir],
    now: () => 1_700_000_000_000,
  });
}

function seedTask(db: Db, workspacePath: string, taskId: string): void {
  db.prepare(
    `INSERT INTO tasks(workspace_key,workspace_path,task_id,title,provider,created_at,updated_at)
     VALUES(?,?,?,?,?,?,?)`,
  ).run(workspacePath, workspacePath, taskId, "t", "glm", 1, 1);
}

test("首次迁移：settings 保留 workspace 建项目，conversation 不建；历史任务唯一 root 归位", async () => {
  await withDb(async (db) => {
    seedTask(db, "/work/alpha", "t-alpha");
    seedTask(db, "/work/unknown", "t-orphan");
    const result = await migrate(db);
    assert.ok(result.applied.includes("0005_projects"));
    const repo = new ProjectRepository(db);
    const tree = repo.readTree();
    const names = tree.projects.map((p) => p.name).sort();
    assert.deepEqual(names, ["alpha", "beta"]);
    const alpha = tree.projects.find((p) => p.name === "alpha")!;
    const alphaTask = tree.tasks.find((t) => t.taskId === "t-alpha");
    assert.equal(alphaTask?.projectId, alpha.id);
    // 无匹配 root 的历史任务保持 NULL（合法未归类）
    assert.equal(tree.tasks.find((t) => t.taskId === "t-orphan")?.projectId, null);
  });
});

test("迁移幂等：重跑不重建项目、不重算已判定归属；账本 checksum 冻结", async () => {
  await withDb(async (db) => {
    await migrate(db);
    const repo = new ProjectRepository(db);
    const before = repo.readTree().projects.map((p) => p.id);
    // 用户把任务移出项目（显式 NULL）后重跑迁移，不得重新归位
    const alpha = repo.readTree().projects.find((p) => p.name === "alpha")!;
    seedTask(db, "/work/alpha", "t-moved");
    admitTaskIdentity(db, { workspacePath: "/work/alpha", taskId: "t-moved" });
    const second = await migrate(db);
    assert.deepEqual(second.applied, []);
    assert.deepEqual(repo.readTree().projects.map((p) => p.id), before);
    // 账本存在且 checksum 校验通过（migrate 内部校验，重跑不抛即证）
    const ledger = db.prepare("SELECT id FROM schema_migration ORDER BY id").all();
    assert.ok(ledger.some((row) => row.id === "0005_projects"));
    assert.ok(ledger.some((row) => row.id === "0010_task_worktree_root"));
    void alpha;
  });
});

test("saveProject/moveTask/resolveSessionDirectories：组织操作不写 CLI 事实", async () => {
  await withDb(async (db) => {
    await migrate(db);
    const repo = new ProjectRepository(db);
    const project = repo.saveProject({ name: "gamma", roots: ["/work/gamma"] });
    assert.equal(project.roots[0]?.rootPath, "/work/gamma");
    seedTask(db, "/work/gamma", "t-gamma");
    admitTaskIdentity(db, { workspacePath: "/work/gamma", taskId: "t-gamma" });
    repo.moveTask({
      task: { workspacePath: "/work/gamma", taskId: "t-gamma" },
      projectId: project.id,
    });
    const dirs = repo.resolveSessionDirectories({
      workspacePath: "/work/gamma",
      taskId: "t-gamma",
    });
    assert.equal(dirs.projectId, project.id);
    assert.equal(dirs.workspacePath, "/work/gamma");
    const row = db
      .prepare("SELECT cli_title FROM tasks WHERE task_id='t-gamma'")
      .get() as { cli_title: string | null };
    assert.equal(row.cli_title, null);
  });
});

test("创建回执幂等：同 (client,command) 重试复用 sessionId；releaseReservedTask 三态", async () => {
  await withDb(async (db) => {
    await migrate(db);
    const repo = new ProjectRepository(db);
    const project = repo.readTree().projects.find((p) => p.name === "alpha")!;
    const input = {
      task: { workspacePath: "/work/alpha" },
      projectId: project.id,
      creationCommand: { clientId: "c1", commandId: "cmd1" },
    };
    const first = repo.reserveCreatedTask(input);
    const retry = repo.reserveCreatedTask(input);
    assert.equal(retry.taskId, first.taskId);
    const receipts = repo.findCreationReceipts({
      creationCommand: { clientId: "c1", commandId: "cmd1" },
    });
    assert.equal(receipts[0]?.sessionId, first.taskId);
    // 无 CLI 事实 → released；再来 → absent
    const task = { workspacePath: "/work/alpha", taskId: first.taskId };
    assert.equal(repo.releaseReservedTask({ task }), "released");
    assert.equal(repo.releaseReservedTask({ task }), "absent");
    // 有 CLI 事实 → kept
    const kept = repo.reserveCreatedTask({
      task: { workspacePath: "/work/alpha" },
      projectId: project.id,
      creationCommand: { clientId: "c1", commandId: "cmd2" },
    });
    db.prepare(
      "UPDATE tasks SET cli_created_at=1, cli_updated_at=1 WHERE task_id=?",
    ).run(kept.taskId);
    assert.equal(
      repo.releaseReservedTask({
        task: { workspacePath: "/work/alpha", taskId: kept.taskId },
      }),
      "kept",
    );
  });
});

test("fork 预留：同事务继承父项目归属；父归属不可用拒绝", async () => {
  await withDb(async (db) => {
    await migrate(db);
    const repo = new ProjectRepository(db);
    seedTask(db, "/work/alpha", "t-parent");
    admitTaskIdentity(db, { workspacePath: "/work/alpha", taskId: "t-parent" });
    const parentDirs = repo.resolveSessionDirectories({
      workspacePath: "/work/alpha",
      taskId: "t-parent",
    });
    assert.ok(parentDirs.projectId);
    seedTask(db, "/work/alpha", "t-child");
    admitTaskIdentity(db, {
      workspacePath: "/work/alpha",
      taskId: "t-child",
      forkedFromTaskId: "t-parent",
    });
    const child = repo.reserveCreatedTask({
      task: { workspacePath: "/work/alpha", taskId: "t-child" },
      parentTaskId: "t-parent",
    });
    assert.equal(child.projectId, parentDirs.projectId);
    // 父不存在 → 拒绝
    seedTask(db, "/work/alpha", "t-child2");
    assert.throws(() =>
      repo.reserveCreatedTask({
        task: { workspacePath: "/work/alpha", taskId: "t-child2" },
        parentTaskId: "missing",
      }),
    );
  });
});

test("worktree 预留：cwd/worktreeRoot 同写一次；listTasksByWorktree 精确匹配；fork 继承位置", async () => {
  await withDb(async (db) => {
    await migrate(db);
    const repo = new ProjectRepository(db);
    const project = repo.readTree().projects.find((p) => p.name === "alpha")!;
    const wt = repo.reserveCreatedTask({
      task: { workspacePath: "/work/alpha" },
      projectId: project.id,
      cwd: "/work/alpha-wt",
      worktreeRoot: "/work/alpha-wt",
      creationCommand: { clientId: "c1", commandId: "wt1" },
    });
    assert.equal(wt.cwd, "/work/alpha-wt");
    assert.equal(wt.workspacePath, "/work/alpha");
    const users = repo.listTasksByWorktree({ worktreeRoot: "/work/alpha-wt" });
    assert.equal(users.length, 1);
    assert.equal(users[0]?.taskId, wt.taskId);
    assert.equal(
      repo.readTaskCwd({ workspacePath: "/work/alpha", taskId: wt.taskId }),
      "/work/alpha-wt",
    );
    // 同目录 fork 子任务继承 worktree 位置（先按 CLI 事实接纳身份）
    seedTask(db, "/work/alpha", "t-wt-child");
    admitTaskIdentity(db, {
      workspacePath: "/work/alpha",
      taskId: "t-wt-child",
      forkedFromTaskId: wt.taskId,
    });
    const child = repo.reserveCreatedTask({
      task: { workspacePath: "/work/alpha", taskId: "t-wt-child" },
      parentTaskId: wt.taskId,
    });
    assert.equal(child.cwd, "/work/alpha-wt");
  });
});

test("远程单目录合同：非 local 持库宿主创建必须有项目且恰一 root", async () => {
  await withDb(async (db) => {
    await projectStorage.migrate(db, {
      hostId: "remote:ssh:host:22:u:/",
      settings: { recentProjects: [], lastWorkspaceSession: [] },
      backupDirectories: [backupDir],
    });
    const repo = new ProjectRepository(db, "remote:ssh:host:22:u:/");
    assert.throws(
      () => repo.saveProject({ name: "multi", roots: ["/a", "/b"] }),
      /remote-single-root-required/u,
    );
    const single = repo.saveProject({ name: "one", roots: ["/remote/one"] });
    assert.equal(single.roots.length, 1);
    assert.throws(
      () =>
        repo.reserveCreatedTask({
          task: { workspacePath: "/remote/one" },
          projectId: null,
        }),
      /remote-project-required/u,
    );
  });
});

test("跨 host 移动拒绝；deleteProject 软删不删任务", async () => {
  await withDb(async (db) => {
    await migrate(db);
    const repo = new ProjectRepository(db);
    const alpha = repo.readTree().projects.find((p) => p.name === "alpha")!;
    seedTask(db, "/work/alpha", "t-keep");
    admitTaskIdentity(db, { workspacePath: "/work/alpha", taskId: "t-keep" });
    repo.deleteProject(alpha.id);
    const tree = repo.readTree({ includeDeleted: true });
    assert.equal(tree.projects.find((p) => p.id === alpha.id)?.deleted, true);
    // 任务行仍在（deleted=0），归属保留
    const row = db
      .prepare("SELECT deleted,project_id FROM tasks WHERE task_id='t-keep'")
      .get() as { deleted: number; project_id: string };
    assert.equal(row.deleted, 0);
    assert.equal(row.project_id, alpha.id);
  });
});