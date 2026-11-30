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

/**
 * 已登记的既有偏差。2026-11-30 的令牌收敛做了两件事：
 *  1. 把 muted / secondary-foreground 这类 shadcn 词汇在 styles.css 里声明为
 *     指向本仓语义令牌的兼容别名（vendored 组件按原意渲染，上游文件不必逐个改写）；
 *  2. 把 danger / on-surface / border-outline / btn-alt-* 等本仓独有的历史拼写
 *     全部改写到了语义令牌。
 * 因此这里已经清空。新增项必须显式登记，不允许静默累积。
 */
const KNOWN_LEGACY = new Set([]);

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
      /(?<![a-z0-9-])((?:bg|text|border|ring|fill|stroke|outline|decoration)-[a-z][a-z0-9-]*)(?:\/\d+)?/g,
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

test("shadcn 词汇别名在四个主题块中都有定义", async () => {
  const css = await readFile(stylesPath, "utf8");
  // vendored 的 components/ui/* 与 ai-elements/* 用 bg-muted / text-muted-foreground /
  // text-secondary-foreground；缺任一条，对应类就静默不生成 CSS。
  for (const token of ["--color-muted", "--color-muted-foreground", "--color-secondary-foreground"]) {
    const count = (css.match(new RegExp(`${token}\\s*:`, "g")) ?? []).length;
    assert.equal(count, 4, `${token} 应定义 4 次（四个主题块），实际 ${count} 次`);
  }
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

test("不使用裸 rounded 工具类（DESIGN.md 明令禁止的歧义写法）", async () => {
  // 只在「类名字符串」语境里匹配：前后必须是空白、引号或反引号。
  // 不加这个约束会把 roundedAlpha、roundedDurationMs 这类普通标识符算成违规。
  const BARE = /(?<=[\s"'`])rounded(?=[\s"'`])/g;
  const offenders = [];
  for (const file of await tsxFiles(uiSrc)) {
    const source = await readFile(file, "utf8");
    for (const match of source.matchAll(BARE)) {
      offenders.push(`${file.slice(uiSrc.length)}:${match.index}`);
    }
  }
  assert.deepEqual(offenders.slice(0, 20), [], `有 ${offenders.length} 处裸 rounded，请改为 rounded-sm`);
});

test("不使用 rounded-3xl（半径层级止于 2xl）", async () => {
  const offenders = [];
  for (const file of await tsxFiles(uiSrc)) {
    const source = await readFile(file, "utf8");
    if (source.includes("rounded-3xl")) offenders.push(file.slice(uiSrc.length));
  }
  assert.deepEqual(offenders, [], "DESIGN.md 的半径层级最高是 rounded-2xl，3xl 无定义");
});

test("Badge 默认半径统一，调用点不再逐处覆盖 rounded-*", async () => {
  const offenders = [];
  for (const file of await tsxFiles(uiSrc)) {
    const source = await readFile(file, "utf8");
    // 只看 <Badge ...> 起始标签内部（到第一个 > 为止）。
    for (const match of source.matchAll(/<Badge\b[^>]*?className=(?:"([^"]*)"|\{cn\(\s*"([^"]*)")/g)) {
      const classes = match[1] ?? match[2] ?? "";
      const radius = classes.match(/(?<![a-z0-9-])rounded-[a-z0-9]+/g);
      if (radius) offenders.push(`${file.slice(uiSrc.length)}: ${radius.join(",")}`);
    }
  }
  assert.deepEqual(
    offenders.slice(0, 20),
    [],
    `有 ${offenders.length} 处 Badge 覆盖了半径，应统一走 badge.tsx 基类`,
  );
});
