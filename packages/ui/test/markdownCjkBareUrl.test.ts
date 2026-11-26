// 中文紧贴裸 URL 的边界修正（spec: packages/ui/specs/markdown-cjk-bare-url.md）。
// 纯函数直测：只验证改写结果，不涉及 React / Streamdown。
// 期望值全部由上游同版本实现实测得到（不是手推），见 spec §4。
import assert from "node:assert/strict";
import test from "node:test";
import { normalizeMarkdownCjkBareUrls } from "../src/lib/markdownCjkBareUrl.js";

test("中文紧贴的 http URL 被改写成 autolink，且不吞后续中文", () => {
  assert.equal(
    normalizeMarkdownCjkBareUrls("详见https://example.com/a。"),
    "详见<https://example.com/a>。",
  );
  // 没有 CJK 边界时原样返回（首行快速返回也走这条）。
  assert.equal(
    normalizeMarkdownCjkBareUrls("see https://example.com/a for details"),
    "see https://example.com/a for details",
  );
});

test("强调符被中文截断时能正常配对（上游 Bugfix 1）", () => {
  assert.equal(
    normalizeMarkdownCjkBareUrls("**https://a.site**（说明"),
    "**<https://a.site>**（说明",
  );
});

test("www. 裸域名：只有前面是 ASCII 空白或强调符时才改写", () => {
  // 实测：`看 www...` 里的「看」+空格后是空白，但 canStartBareUrl 对 www 只认
  // 空白/强调符/`(`，空格本身满足；然而 URL 尾部 `吧` 是 CJK 字母而前一个字符不是
  // 强调符，isCjkBoundary 返回 false → 不改写。这是上游既有行为，本仓逐字保留。
  assert.equal(normalizeMarkdownCjkBareUrls("看 www.example.com/path吧"), "看 www.example.com/path吧");
  // 强调符后紧跟的 www 域名 + CJK 标点：`*` 是 EMPHASIS_MARKER，边界成立。
  assert.equal(
    normalizeMarkdownCjkBareUrls("*www.example.com/path（说明"),
    "*[www.example.com/path](http://www.example.com/path)（说明",
  );
});

test("围栏代码块内不改写（含引用块前缀与列表内缩进）", () => {
  const fenced = ["```", "https://example.com/a中", "```"].join("\n");
  assert.equal(normalizeMarkdownCjkBareUrls(fenced), fenced);
  const quoted = ["> ```", "> https://example.com/a中", "> ```"].join("\n");
  assert.equal(normalizeMarkdownCjkBareUrls(quoted), quoted);
});

test("非列表项的 4 空格缩进行整行跳过", () => {
  const indented = "    https://example.com/a中";
  assert.equal(normalizeMarkdownCjkBareUrls(indented), indented);
});

test("行内 code span 内不改写", () => {
  assert.equal(
    normalizeMarkdownCjkBareUrls("`https://example.com/a中`"),
    "`https://example.com/a中`",
  );
});

test("已是链接标签内的 URL 不二次改写", () => {
  assert.equal(
    normalizeMarkdownCjkBareUrls("[文字](https://example.com/a中)"),
    "[文字](https://example.com/a中)",
  );
});

test("只有真被 CJK 边界截断时才改写：纯 ASCII 尾部保持原样", () => {
  // 实测：`!!!` 不是 CJK 边界 → 不改写（GFM 自己会处理尾部标点）。
  assert.equal(
    normalizeMarkdownCjkBareUrls("见https://example.com/a!!!"),
    "见https://example.com/a!!!",
  );
  // CJK 标点作为边界时改写，尾部的 ASCII 标点留在外面。
  assert.equal(
    normalizeMarkdownCjkBareUrls("见https://example.com/a。!!!"),
    "见<https://example.com/a>。!!!",
  );
});
