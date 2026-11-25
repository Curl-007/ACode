// 类型包的版本钉在扩展 API 版本上（上游 §17.9）：
// 插件作者按包版本判断能用哪些能力，两处不一致就会装错版本。
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { EXTENSION_API_VERSION } from "@acode/shared/extension-host";

test("包版本等于 EXTENSION_API_VERSION", async () => {
  const manifest = JSON.parse(
    await readFile(new URL("../package.json", import.meta.url), "utf8"),
  ) as { version?: unknown };
  assert.equal(manifest.version, EXTENSION_API_VERSION);
});

test("类型包没有运行时代码：四个入口只有 export type", async () => {
  for (const entry of ["contract", "manifest", "sessions", "protocol-v4"]) {
    const source = await readFile(new URL(`../src/${entry}.ts`, import.meta.url), "utf8");
    // 每行 export 都必须是 export type（含 `export type {` 的多行块）。
    for (const line of source.split("\n")) {
      if (!line.startsWith("export ")) continue;
      assert.match(line, /^export type /, `${entry}.ts 出现非类型导出: ${line}`);
    }
  }
});
