// 守护：CLI/Desktop agent bundle 的 shared 子路径 alias 必须覆盖源码里的全部
// `@acode/shared/<subpath>` 导入。
//
// 背景（2026-11-26 debug 构建实测）：esbuild 的 `alias` 按前缀改写导入路径。build.mjs
// 注册了通用 `"@acode/shared"` 前缀后，任何未精确登记的 `@acode/shared/extension-host`
// 都会被改写成 `packages/shared/src/index.ts/extension-host`，dev:desktop 的
// build-desktop-agent-cli 阶段直接以 90 个 "Cannot read directory" 失败；tsx/tsc
// 路径走 tsconfig paths 不会暴露这个问题，只有编译产物才会断。
// 同类漏登记在历史上已出现多次（见 build.mjs 内各条既有注释），因此用源码扫描做机械守护。
//
// 覆盖范围：packages/services/src 与 apps/acode-cli/packages/*/src —— 即 agent bundle
// 会被拉进依赖图的源码面。desktop renderer 走 tsup/tsconfig，不在本守护范围。
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { resolveBuildAliases } from "../packages/cli/scripts/build.mjs";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const scanRoots = [
  resolve(repoRoot, "packages/services/src"),
  resolve(repoRoot, "apps/acode-cli/packages"),
];
const sourceFilePattern = /\.(ts|tsx|mts)$/u;
const sharedSubpathPattern = /["'](@acode\/shared\/[A-Za-z0-9_./-]+)["']/gu;

function collectSourceFiles(directory, files = []) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "dist") continue;
    const entryPath = join(directory, entry.name);
    if (entry.isDirectory()) collectSourceFiles(entryPath, files);
    else if (sourceFilePattern.test(entry.name)) files.push(entryPath);
  }
  return files;
}

function collectSharedSubpathImports() {
  const imports = new Map();
  for (const root of scanRoots) {
    for (const file of collectSourceFiles(root)) {
      const source = readFileSync(file, "utf8");
      for (const match of source.matchAll(sharedSubpathPattern)) {
        const specifier = match[1];
        if (!imports.has(specifier)) imports.set(specifier, new Set());
        imports.get(specifier).add(file.slice(repoRoot.length + 1));
      }
    }
  }
  return imports;
}

test("build.mjs 的 shared 子路径 alias 覆盖全部源码导入并指向真实文件", () => {
  const aliases = resolveBuildAliases({});
  const sharedAliases = new Set(
    Object.keys(aliases).filter((key) => key.startsWith("@acode/shared/")),
  );
  const imports = collectSharedSubpathImports();
  assert.ok(imports.size > 0, "扫描结果为空，说明源码扫描范围已失效");

  const missing = [...imports]
    .filter(([specifier]) => !sharedAliases.has(specifier))
    .map(([specifier, files]) => `${specifier}（${[...files].slice(0, 3).join(", ")}）`);
  assert.deepEqual(
    missing,
    [],
    "以下 @acode/shared 子路径缺少 esbuild alias（漏登记会让 dev:desktop 的 agent bundle 构建失败）",
  );

  const brokenTargets = [...sharedAliases].filter((key) => !existsSync(aliases[key]));
  assert.deepEqual(brokenTargets, [], "以下 shared alias 指向不存在的文件");
});
