// sqlite-migrations 公共端口（上游 v4 B2-a 移植，packages/services/specs/project-storage-port.md）。
// checksum 冻结 / previousIds 别名 / 单事务回滚 / 备份产物 / restore 往返。
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { test } from "node:test";
import {
  MigrationChecksumError,
  sqliteMigrations,
  type SqliteMigration,
} from "../src/sqlite-migrations/index.js";

const require = createRequire(import.meta.url);
const { DatabaseSync } = require("node:sqlite") as typeof import("node:sqlite");

async function withDb(run: (db: InstanceType<typeof DatabaseSync>, dir: string) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "acode-sqlite-migrations-"));
  const db = new DatabaseSync(join(dir, "test.sqlite"));
  try {
    await run(db, dir);
  } finally {
    db.close();
    await rm(dir, { force: true, recursive: true });
  }
}

const M1: SqliteMigration = {
  id: "0001_create",
  appVersion: "1.0.0",
  sql: "CREATE TABLE items (id TEXT PRIMARY KEY, value TEXT)",
  touchedTables: ["items"],
};

test("migrate：首次应用记账；重跑幂等；checksum 改动拒绝", async () => {
  await withDb(async (db, dir) => {
    const options = { database: "test", backupDirectories: [join(dir, "backup")] };
    const first = await sqliteMigrations.migrate(db, [M1], options);
    assert.deepEqual(first.applied, ["0001_create"]);
    const second = await sqliteMigrations.migrate(db, [M1], options);
    assert.deepEqual(second.applied, []);
    // checksum 按 sql.trim() 计算（首尾空白不敏感）；改语义内容才触发冻结拒绝
    const tampered = { ...M1, sql: M1.sql + ", extra TEXT" };
    await assert.rejects(
      () => sqliteMigrations.migrate(db, [tampered], options),
      (error: unknown) => error instanceof MigrationChecksumError,
    );
  });
});

test("previousIds 别名：旧 ID 已记账且 checksum 相同则不重跑", async () => {
  await withDb(async (db, dir) => {
    const options = { database: "test", backupDirectories: [join(dir, "backup")] };
    const oldId = { ...M1, id: "0001_legacy_name" };
    await sqliteMigrations.migrate(db, [oldId], options);
    const renamed = { ...M1, previousIds: ["0001_legacy_name"] };
    const result = await sqliteMigrations.migrate(db, [renamed], options);
    assert.deepEqual(result.applied, []);
  });
});

test("apply 失败回滚：部分写入不残留，账本不记", async () => {
  await withDb(async (db, dir) => {
    const options = { database: "test", backupDirectories: [join(dir, "backup")] };
    await sqliteMigrations.migrate(db, [M1], options);
    db.prepare("INSERT INTO items VALUES('keep','original')").run();
    const bad: SqliteMigration = {
      id: "0002_bad",
      appVersion: "1.0.0",
      sql: "CREATE TABLE extra (id TEXT)",
      touchedTables: ["extra"],
      apply: () => {
        db.prepare("INSERT INTO items VALUES('bad','partial')").run();
        throw new Error("boom");
      },
    };
    await assert.rejects(() => sqliteMigrations.migrate(db, [bad], options), /boom/u);
    const rows = db.prepare("SELECT id FROM items").all();
    assert.deepEqual(rows.map((r) => r.id), ["keep"]);
    const ledger = db.prepare("SELECT id FROM schema_migration").all();
    assert.ok(!ledger.some((r) => r.id === "0002_bad"));
  });
});

test("备份产物 + restore 往返：迁移前数据可恢复", async () => {
  await withDb(async (db, dir) => {
    const options = { database: "test", backupDirectories: [join(dir, "backup")] };
    await sqliteMigrations.migrate(db, [M1], options);
    db.prepare("INSERT INTO items VALUES('a','before')").run();
    const drop: SqliteMigration = {
      id: "0002_rewrite",
      appVersion: "1.0.0",
      sql: "UPDATE items SET value='after'",
      touchedTables: ["items"],
    };
    const result = await sqliteMigrations.migrate(db, [drop], options);
    assert.ok(result.backupPath, "有历史数据的迁移必须产生备份");
    assert.equal(result.backupSkipped, false);
    const metadata = JSON.parse(await readFile(join(result.backupPath!, "backup.json"), "utf8"));
    assert.equal(metadata.database, "test");
    await sqliteMigrations.restore(db, result.backupPath!);
    const row = db.prepare("SELECT value FROM items WHERE id='a'").get() as { value: string };
    assert.equal(row.value, "before");
  });
});

test("touchedTables 缺失/非法在任何写入前拒绝", async () => {
  await withDb(async (db, dir) => {
    const options = { database: "test", backupDirectories: [join(dir, "backup")] };
    const bad = { ...M1, touchedTables: [] } as SqliteMigration;
    await assert.rejects(
      () => sqliteMigrations.migrate(db, [bad], options),
      /requires valid touchedTables/u,
    );
  });
});