// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename only. Spec: packages/services/specs/project-storage-port.md.
import type { DatabaseSync } from "node:sqlite";
import type { SqliteMigrationsContract } from "./contract.js";

export async function exampleSqliteMigrations(
  port: SqliteMigrationsContract,
  db: DatabaseSync,
  backupDirectory: string,
): Promise<void> {
  await port.migrate(
    db,
    [
      {
        id: "example_add_title",
        appVersion: "1",
        touchedTables: ["example"],
        sql: "create table if not exists example (id text primary key, title text)",
      },
    ],
    { database: "example", backupDirectories: [backupDirectory] },
  );
}
