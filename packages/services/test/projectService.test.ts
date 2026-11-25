// Host 项目服务（上游 v4 B2-b 移植，packages/services/specs/project-storage-port.md）。
// prepareSession 固化 cwd / 主目录复检 / 草稿幂等 / restoreProject / 归档调度 /
// 彻底删除数据的目录扣除规则。
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { test } from "node:test";
import { runTasksDatabaseMigrations } from "../src/session/tasksDatabase/migrations.js";
import { projectStorage } from "../src/project-storage/index.js";
import { createProjectService } from "../src/project/index.js";
import { createTaskAutoArchiveScheduler } from "../src/project/autoArchiveScheduler.js";
import { admitTaskIdentity } from "../src/project-storage/legacy-tasks.js";

const require = createRequire(import.meta.url);
const { DatabaseSync } = require("node:sqlite") as typeof import("node:sqlite");

async function withProject(
  run: (ctx: {
    service: ReturnType<typeof createProjectService>;
    db: InstanceType<typeof DatabaseSync>;
    dir: string;
  }) => Promise<void>,
): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "acode-project-service-"));
  const db = new DatabaseSync(join(dir, "tasks-index.sqlite"));
  try {
    db.exec("PRAGMA foreign_keys = ON");
    runTasksDatabaseMigrations(db);
    await projectStorage.migrate(db, {
      settings: { recentProjects: [], lastWorkspaceSession: [] },
      backupDirectories: [join(dir, "backup")],
    });
    const service = createProjectService({
      repository: async () => projectStorage.repository(db),
      workspaceDirectory: join(dir, "workspace"),
    });
    await run({ service, db, dir });
  } finally {
    db.close();
    await rm(dir, { force: true, recursive: true });
  }
}

test("prepareSession：项目主目录固化；空项目初始化 root；主目录缺失拒绝", async () => {
  await withProject(async ({ service, dir }) => {
    const root = join(dir, "repo");
    await mkdir(root, { recursive: true });
    const project = await service.saveProject({ name: "p", roots: [root] });
    const dirs = await service.prepareSession({ projectId: project.id });
    assert.equal(dirs.workspacePath, root);
    assert.equal(dirs.projectId, project.id);
    // 空项目：workspaceDirectory 下确定性建目录并初始化 root
    const empty = await service.saveProject({ name: "empty" });
    const emptyDirs = await service.prepareSession({ projectId: empty.id });
    assert.ok(emptyDirs.workspacePath.endsWith(empty.id));
    // 主目录被移走 → 拒绝，不复活
    await rm(root, { recursive: true, force: true });
    await assert.rejects(
      () => service.prepareSession({ projectId: project.id }),
      /primaryRootMissing|primaryRootUnavailable/u,
    );
  });
});

test("prepareSession 草稿：同 draftId 幂等同目录；reuseDraft 缺失拒绝；无 projectId 全局任务空归属", async () => {
  await withProject(async ({ service }) => {
    const draftId = "11111111-2222-4333-8444-555555555555";
    const first = await service.prepareSession({ draftId });
    const retry = await service.prepareSession({ draftId });
    assert.equal(retry.workspacePath, first.workspacePath);
    assert.equal(first.projectId, null);
    await rm(first.workspacePath, { recursive: true, force: true });
    // reuseDraft 缺失：stat ENOENT 原样上抛（上游同款，不静默重建）
    await assert.rejects(
      () => service.prepareSession({ draftId, reuseDraft: true }),
      /directory-required|ENOENT/u,
    );
    const independent = await service.prepareSession();
    assert.notEqual(independent.workspacePath, first.workspacePath);
  });
});

test("restoreProject：软删后按原 roots 恢复；未删除幂等返回", async () => {
  await withProject(async ({ service, dir }) => {
    const root = join(dir, "repo");
    await mkdir(root, { recursive: true });
    const project = await service.saveProject({ name: "p", roots: [root] });
    await service.deleteProject(project.id);
    const restored = await service.restoreProject(project.id);
    assert.equal(restored.id, project.id);
    assert.equal(restored.deleted, false);
    assert.deepEqual(restored.roots.map((r) => r.rootPath), [root]);
    const again = await service.restoreProject(project.id);
    assert.equal(again.deleted, false);
  });
});

test("saveProject 目录校验：不存在/非目录拒绝；reuseExistingRoot 复用既有项目", async () => {
  await withProject(async ({ service, dir }) => {
    const root = join(dir, "repo");
    await mkdir(root, { recursive: true });
    await assert.rejects(
      () => service.saveProject({ name: "bad", roots: [join(dir, "missing")] }),
      /directory-required|ENOENT/u,
    );
    const file = join(dir, "file.txt");
    await writeFile(file, "x");
    await assert.rejects(
      () => service.saveProject({ name: "bad", roots: [file] }),
      /directory-required/u,
    );
    const first = await service.saveProject({ name: "p", roots: [root] });
    const reused = await service.saveProject({ roots: [root], reuseExistingRoot: true });
    assert.equal(reused.id, first.id);
  });
});

test("自动归档调度：cutoff 之前的非活跃任务归档；活跃/置顶豁免；扫描串行", async () => {
  await withProject(async ({ service, db, dir }) => {
    const root = join(dir, "repo");
    await mkdir(root, { recursive: true });
    const project = await service.saveProject({ name: "p", roots: [root] });
    const seed = (taskId: string, updatedAt: number, pinned = 0) => {
      db.prepare(
        `INSERT INTO tasks(workspace_key,workspace_path,task_id,title,provider,created_at,updated_at,pinned)
         VALUES(?,?,?,?,?,?,?,?)`,
      ).run(root, root, taskId, "t", "glm", 1, updatedAt, pinned);
      admitTaskIdentity(db, { workspacePath: root, taskId });
      db.prepare("UPDATE tasks SET cli_updated_at=? WHERE task_id=?").run(updatedAt, taskId);
    };
    seed("old", 1_000);
    seed("recent", Date.now());
    seed("pinned-old", 1_000, 1);
    seed("active-old", 1_000);
    const archivedEvents: string[][] = [];
    const scheduler = createTaskAutoArchiveScheduler({
      readPolicy: async () => ({
        cutoff: Date.now() - 86_400_000,
        activeTasks: [{ workspacePath: root, taskId: "active-old" }],
      }),
      repository: async () => projectStorage.repository(db),
      afterChange: async (archived) => {
        archivedEvents.push(archived.map((t) => t.taskId));
      },
      intervalMs: 60_000,
    });
    const archived = await scheduler.scan();
    scheduler.dispose();
    assert.deepEqual(archived.map((t) => t.taskId), ["old"]);
    assert.deepEqual(archivedEvents, [["old"]]);
    void project;
  });
});

test("measureProjectData/deleteProjectData：无 data 端口报 unavailable；软删前置", async () => {
  await withProject(async ({ service, dir }) => {
    const root = join(dir, "repo");
    await mkdir(root, { recursive: true });
    const project = await service.saveProject({ name: "p", roots: [root] });
    await assert.rejects(
      () => service.measureProjectData([project.id]),
      /data-unavailable/u,
    );
    await assert.rejects(
      () => service.deleteProjectData(project.id),
      /data-unavailable|data-requires-removed/u,
    );
  });
});