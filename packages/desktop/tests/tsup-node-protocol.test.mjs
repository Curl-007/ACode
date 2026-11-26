// 守护：desktop tsup 产物必须保留 node: 协议。
//
// 背景（2026-11-26 debug 构建实测）：tsup 默认 removeNodeProtocol=true，会把
// require("node:sqlite") 改写成 require("sqlite")。sqlite 是 node:-only 内建，没有裸名
// 别名，main/host/scheduler 产物启动即 ERR_MODULE_NOT_FOUND: Cannot find package
// 'sqlite'（B2 项目存储/任务索引把该依赖拉进 services 图后触发）。单测走 tsx 不会暴露，
// 只有编译产物启动才复现，因此用源码级守卫钉死各 tsup target 的开关。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const desktopRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const tsupSource = readFileSync(join(desktopRoot, "tsup.config.ts"), "utf8");

/** 截取 `name: "<target>"` 到下一个 target 声明之间的配置块。 */
function readTsupTargetBlock(target) {
  const start = tsupSource.indexOf(`name: "${target}"`);
  assert.notEqual(start, -1, `tsup.config.ts 缺少 target: ${target}`);
  const next = tsupSource.indexOf('name: "', start + 1);
  return tsupSource.slice(start, next === -1 ? undefined : next);
}

test("会内联 @acode/services 的 tsup target 保留 node: 协议", () => {
  // preload 是沙箱 CJS bundle，不加载 services；其余四个 target 都可能把 node:sqlite
  // （B2 项目存储 / 任务索引 / scheduler）带进运行时。
  for (const target of ["main", "host", "scheduler", "extension-host"]) {
    const block = readTsupTargetBlock(target);
    if (!block.includes('"@acode/services"')) {
      // extension-host 只内联 shared/rpc，但保留同一开关以覆盖未来依赖变化。
      assert.match(block, /removeNodeProtocol:\s*false/u, `${target} 需要 removeNodeProtocol: false`);
      continue;
    }
    assert.match(
      block,
      /removeNodeProtocol:\s*false/u,
      `${target} 会内联 services（含 node:sqlite），必须保留 node: 协议`,
    );
  }
});
