import { parentPort, workerData } from "node:worker_threads";
import { z } from "zod";
import { prepareTasksIndexStorage, createSettingService } from "@acode/services/storage-startup";
import {
  classifyDatabaseStartupError,
  databaseStartupErrorDetails,
  databaseMigrationFactsSchema,
} from "@acode/shared";

const data = z
  .object({ path: z.string().min(1) })
  .strict()
  .parse(workerData);
try {
  // Worker 必须携带旧设置完成项目首次迁移（上游 v4 B2），否则后续 Host 只能看到空项目种子。
  const settings = await createSettingService().get();
  await prepareTasksIndexStorage(
    data.path,
    (phase, migration) => parentPort?.postMessage({ type: "progress", phase, migration }),
    settings,
  );
  parentPort?.postMessage({ type: "done" });
} catch (error) {
  const migration = databaseMigrationFactsSchema.safeParse(
    error && typeof error === "object"
      ? (error as { startupMigration?: unknown }).startupMigration
      : undefined,
  );
  parentPort?.postMessage({
    type: "failed",
    migration: migration.success ? migration.data : undefined,
    errorCode: classifyDatabaseStartupError(error),
    ...databaseStartupErrorDetails(error),
  });
} finally {
  parentPort?.close();
}
