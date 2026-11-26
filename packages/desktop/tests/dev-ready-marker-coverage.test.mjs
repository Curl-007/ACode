// 守护：tsup 每个 target 的 onSuccess marker 目标必须在 write-dev-ready-marker.mjs 白名单里。
//
// 背景（2026-11-26 debug 构建实测）：extension-host 作为独立 tsup target 接入后，
// tsup.config.ts 已调用 createDevReadyMarkerHook("extension-host")，但 marker 脚本白名单
// 没跟上，production build 在 bundle 成功后仍以 "unknown ready marker target" 退出 1。
// scheduler 此前也发生过同类漏登记（脚本内注释有记录），因此做机械对比。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const desktopRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const tsupSource = readFileSync(join(desktopRoot, "tsup.config.ts"), "utf8");
const markerSource = readFileSync(
  join(desktopRoot, "scripts/write-dev-ready-marker.mjs"),
  "utf8",
);

test("tsup target 的 ready marker 目标都有白名单条目", () => {
  const hookTargets = [
    ...tsupSource.matchAll(/createDevReadyMarkerHook\("([^"]+)"\)/gu),
  ].map((match) => match[1]);
  assert.ok(hookTargets.length >= 4, "未扫描到 createDevReadyMarkerHook 调用，匹配规则可能已失效");

  const whitelist = new Set(
    [...markerSource.matchAll(/^\s*"?([a-z][a-z-]*)"?:\s*"\.([a-z-]+)-build-ready",/gmu)].map(
      (match) => match[1],
    ),
  );
  assert.ok(whitelist.size > 0, "未解析到 marker 白名单，匹配规则可能已失效");

  const missing = [...new Set(hookTargets)].filter((target) => !whitelist.has(target));
  assert.deepEqual(
    missing,
    [],
    "以下 tsup target 的 marker 未登记，production build 会在 onSuccess 阶段以 unknown target 失败",
  );
});
