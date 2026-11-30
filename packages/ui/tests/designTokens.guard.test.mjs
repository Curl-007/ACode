import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

// 设计令牌守护：源码里出现的语义颜色类必须能在 styles.css 的 @theme 里找到定义。
//
// 根因（2026-11-30 实测发现）：`bg-warning-surface` / `bg-destructive-surface` 等类被组件引用，
// 但 `--color-warning-surface` 从未在 @theme 声明。Tailwind 对未声明的颜色 token 不报错、
// 不生成任何 CSS，于是这些类静默变成空样式——扩展日志的 warn/error 行没有底色，
// 「删除全部」按钮没有危险色。typecheck / lint / 架构检查全都拦不住，只能靠这条机械比对。
//
// 判定方式：取类名的「颜色命名空间」（`bg-warning-surface` → `warning`）。只有落在本仓
// 语义色族里的命名空间才要求必须有定义；`border-b-0`、`stroke-width`、`fill-mode`
// 这类结构/排版工具类不在检查范围，无需逐个排除。

const uiSrc = fileURLToPath(new URL("../src/", import.meta.url));
const stylesPath = fileURLToPath(new URL("../src/styles.css", import.meta.url));

/** 本仓语义颜色族的命名空间（token 的第一段）。 */
const SEMANTIC_NAMESPACES = new Set([
  "background",
  "foreground",
  "card",
  "surface",
  "popover",
  "menu",
  "input",
  "border",
  "primary",
  "secondary",
  "accent",
  "brand",
  "tag",
  "toast",
  "tooltip",
  "hover",
  "selected",
  "panel",
  "header",
  "sidebar",
  "tab",
  "terminal",
  "diff",
  "git",
  "interaction",
  "idle",
  "workflow",
  "trajectory",
  "usage",
  "context",
  "plugin",
  "session",
  "skill",
  "file",
  "command",
  "subagent",
  "markdown",
  "find",
  "icon",
  "warning",
  "destructive",
  "success",
  "ring",
  "outline",
  "danger",
  "subtle",
  "focused",
  "muted",
  "on",
]);

/** 已登记的既有偏差：本批修复范围之外的历史拼写，新增项必须显式登记。 */
const KNOWN_LEGACY = new Set([
  "muted",
  "muted-foreground",
  "border-focused",
  "danger",
  "subtle",
  "on-surface",
  "on-surface-muted",
  "diff-preview",
  "preview",
  "outline",
  "btn-alt-bg",
  "btn-alt-text",
  "remote-foreground-muted",
]);

/** 递归收集 .tsx 源文件。 */
async function tsxFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map((entry) =>
      entry.isDirectory()
        ? tsxFiles(`${dir}/${entry.name}`)
        : entry.name.endsWith(".tsx")
          ? [`${dir}/${entry.name}`]
          : [],
    ),
  );
  return nested.flat();
}

/** 从 styles.css 的 @theme 块提取已声明的 --color-* 名字。 */
function declaredColorTokens(css) {
  return new Set([...css.matchAll(/--color-([a-z0-9-]+)\s*:/g)].map((m) => m[1]));
}

/** 前缀匹配：`foreground-subtle` 这类复合 token 要能命中 `foreground`。 */
function tokenDeclared(token, declared) {
  if (declared.has(token)) return true;
  const parts = token.split("-");
  for (let i = parts.length - 1; i >= 1; i -= 1) {
    if (declared.has(parts.slice(0, i).join("-"))) return true;
  }
  return false;
}

test("源码引用的语义颜色类都在 @theme 中有定义（否则 Tailwind 静默不生成 CSS）", async () => {
  const css = await readFile(stylesPath, "utf8");
  const declared = declaredColorTokens(css);
  assert.ok(declared.size > 100, `@theme 颜色令牌提取异常（仅 ${declared.size} 个）——正则可能失配`);

  const files = await tsxFiles(uiSrc);
  assert.ok(files.length > 500, `源文件扫描异常（仅 ${files.length} 个）`);

  const offenders = [];
  for (const file of files) {
    const raw = await readFile(file, "utf8");
    // 剔除任意值段（`ring-[var(--color-input-border-focused)]`、`w-[calc(...)]`）：
    // 括号内是 CSS 表达式，不是 Tailwind 令牌名，扫进去只会产生误报。
    const source = raw.replace(/\[[^\]]*\]/g, "[]");
    for (const match of source.matchAll(
      /\b((?:bg|text|border|ring|fill|stroke|outline|decoration)-[a-z][a-z0-9-]*)(?:\/\d+)?/g,
    )) {
      const cls = match[1];
      const token = cls.slice(cls.indexOf("-") + 1);
      const namespace = token.split("-")[0];
      // 只看本仓语义色族；结构类（border-b-0 / stroke-width / fill-mode）自然被排除。
      if (!SEMANTIC_NAMESPACES.has(namespace)) continue;
      // Tailwind 内置色板（red-400 / sky-500）不需要声明。
      if (/^[a-z]+-\d{2,3}$/.test(token)) continue;
      if (tokenDeclared(token, declared)) continue;
      offenders.push({ cls, token, file: file.slice(uiSrc.length) });
    }
  }

  const unexpected = offenders.filter((entry) => !KNOWN_LEGACY.has(entry.token));

  assert.deepEqual(
    unexpected.slice(0, 20).map((entry) => `${entry.file}: ${entry.cls}`),
    [],
    `有 ${unexpected.length} 处颜色类在 @theme 中未定义（Tailwind 会静默不生成）`,
  );
});

test("焦点环令牌 --color-ring 在四个主题块中都有定义", async () => {
  const css = await readFile(stylesPath, "utf8");
  // 四个主题块：@theme（默认浅色）/ .dark / .theme-zai-light / .theme-zai-dark
  const definitions = css.match(/--color-ring\s*:/g) ?? [];
  assert.equal(
    definitions.length,
    4,
    `--color-ring 应定义 4 次（四个主题块），实际 ${definitions.length} 次。缺失时 ring-ring 系列焦点环不显示。`,
  );
});

test("全局焦点 reset 不带 !important（否则压掉所有组件的焦点环）", async () => {
  const css = await readFile(stylesPath, "utf8");
  const resetMatch = css.match(/@layer base\s*\{[^}]*\*:focus[\s\S]*?\}\s*\}/);
  assert.ok(resetMatch, "未找到 @layer base 中的全局焦点 reset");
  assert.ok(
    !resetMatch[0].includes("!important"),
    "焦点 reset 带 !important：cascade layer 中 base 层会反压 utilities，所有 focus-visible:ring-* 失效",
  );
});
