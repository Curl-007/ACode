// context-inspector 构建（上游 v4 B1-b 示例）：esbuild 打 ESM 扩展入口 + IIFE 页面脚本内联。
// 用法：node examples/plugins/context-inspector/build.mjs（在仓库根目录，依赖根 esbuild）。
import { build } from "esbuild";
import { readFile, rm, mkdir } from "node:fs/promises";
import { join } from "node:path";

import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL(".", import.meta.url));
const dist = join(root, "dist");
await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });

await build({
  entryPoints: [join(root, "src/extension.ts")],
  outfile: join(dist, "extension.js"),
  bundle: true,
  format: "esm",
  platform: "node",
  target: "node22",
  // 类型导入已被 esbuild 擦除；shared 的纯 schema 若被引用则内联，产物自包含。
  external: ["@acode/shared", "@acode/shared/extension-host"],
});

const result = await build({
  entryPoints: [join(root, "src/view/main.ts")],
  bundle: true,
  format: "iife",
  platform: "browser",
  target: "es2022",
  write: false,
});
const script = result.outputFiles[0].text;
const html = await readFile(join(root, "src/view/index.html"), "utf8");
await import("node:fs/promises").then(({ writeFile }) =>
  writeFile(join(dist, "view.html"), html.replace("/*__SCRIPT__*/", () => script)),
);
console.log("context-inspector built: dist/extension.js + dist/view.html");
