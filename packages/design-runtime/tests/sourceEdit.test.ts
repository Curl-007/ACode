import assert from "node:assert/strict";
import { test } from "node:test";
import {
  locateSourceCssVariable,
  locateSourceElement,
  mergeStyleDeclarations,
  rewriteSourceCssVariable,
  rewriteSourceElement,
} from "../src/sourceEdit.js";
import type { DesignSourcePath } from "../src/contract.js";

// 源码写回（packages/ui/specs/browser-design-mode-port.md §2）：路径逐级对上才写、
// 只改目标元素的 style/纯文字或 :root 变量，其余字节原样保留。

const PAGE = `<!doctype html>
<html lang="en">
<head><style>:root { --accent: #ff0000; --gap: 8px }</style></head>
<body>
<main><h1 id="title" class="hero">Hello</h1><p style="color: red">Text</p></main>
</body>
</html>`;

/** body > main > h1：html 的子元素是 head/body（index 1 = body）。 */
const H1_PATH: DesignSourcePath = {
  steps: [
    { tag: "body", index: 1, siblings: 2 },
    { tag: "main", index: 0, siblings: 1 },
    { tag: "h1", index: 0, siblings: 2 },
  ],
  id: "title",
  className: "hero",
};

test("locateSourceElement 沿路径找到元素并给出 style/text 范围", () => {
  const location = locateSourceElement(PAGE, H1_PATH);
  assert.ok(location);
  assert.equal(location.style, null);
  assert.equal(location.text?.value, "Hello");
});

test("兄弟数、标签、id/class 任一不符都返回 null（宁可不写）", () => {
  assert.equal(
    locateSourceElement(PAGE, {
      ...H1_PATH,
      steps: [
        { tag: "body", index: 1, siblings: 3 },
        ...H1_PATH.steps.slice(1),
      ],
    }),
    null,
  );
  assert.equal(locateSourceElement(PAGE, { ...H1_PATH, id: "other" }), null);
  assert.equal(locateSourceElement(PAGE, { ...H1_PATH, className: null }), null);
  assert.equal(
    locateSourceElement(PAGE, {
      ...H1_PATH,
      steps: [...H1_PATH.steps.slice(0, 2), { tag: "h2", index: 0, siblings: 2 }],
    }),
    null,
  );
});

test("rewriteSourceElement 插入 style 属性且文件其余字节不动", () => {
  const location = locateSourceElement(PAGE, H1_PATH)!;
  const next = rewriteSourceElement(PAGE, location, { styles: { "font-size": "46px" } });
  assert.ok(next);
  assert.ok(next.includes('<h1 id="title" class="hero" style="font-size: 46px">Hello</h1>'));
  assert.equal(next.replace(' style="font-size: 46px"', ""), PAGE);
});

test("rewriteSourceElement 改文字：HTML 转义、换行保持文本换行", () => {
  const location = locateSourceElement(PAGE, H1_PATH)!;
  const next = rewriteSourceElement(PAGE, location, { text: "A < b & c\nd" })!;
  assert.ok(next.includes(">A &lt; b &amp; c\nd</h1>"));
  // 写回后仍只含文字，可再次定位改字
  const again = locateSourceElement(next, H1_PATH)!;
  assert.equal(again.text?.value, "A < b & c\nd");
});

test("含子元素的元素不能改文字（返回 null 不写）", () => {
  const source = "<html><body><p id='x'>a<span>b</span></p></body></html>";
  // parse5 补出 head：html 的元素子节点是 head/body 两个
  const path: DesignSourcePath = {
    steps: [
      { tag: "body", index: 1, siblings: 2 },
      { tag: "p", index: 0, siblings: 1 },
    ],
    id: "x",
    className: null,
  };
  const location = locateSourceElement(source, path)!;
  assert.equal(location.text, null);
  assert.equal(rewriteSourceElement(source, location, { text: "new" }), null);
});

test("mergeStyleDeclarations：原位替换/追加/删除，同名多条只留第一处新值", () => {
  assert.equal(
    mergeStyleDeclarations("color: red; color: blue; margin: 0", { color: "green" }),
    "color: green; margin: 0",
  );
  assert.equal(mergeStyleDeclarations("margin: 0", { color: "red" }), "margin: 0; color: red");
  assert.equal(mergeStyleDeclarations("color: red; margin: 0", { color: null }), "margin: 0");
});

test("mergeStyleDeclarations：原值带 !important 时新值保留；相关简写带 !important 时新值也带并挪后", () => {
  assert.equal(
    mergeStyleDeclarations("color: red !important", { color: "blue" }),
    "color: blue !important",
  );
  assert.equal(
    mergeStyleDeclarations("background: navy !important", { "background-color": "red" }),
    "background: navy !important; background-color: red !important",
  );
});

test("mergeStyleDeclarations：括号/引号里的分号不拆，声明间注释保留", () => {
  assert.equal(
    mergeStyleDeclarations('background: url(a;b.png); content: ";"; color: red', {
      color: "blue",
    }),
    'background: url(a;b.png); content: ";"; color: blue',
  );
  assert.equal(
    mergeStyleDeclarations("/* keep */ color: red", { color: "blue" }),
    "/* keep */ color: blue",
  );
});

test("locateSourceCssVariable / rewriteSourceCssVariable：只改 :root 那条声明的值", () => {
  const range = locateSourceCssVariable(PAGE, "--accent");
  assert.ok(range);
  assert.equal(PAGE.slice(range.start, range.end), "#ff0000");
  const next = rewriteSourceCssVariable(PAGE, "--accent", "#00ff00")!;
  assert.ok(next.includes("--accent: #00ff00"));
  assert.equal(next.replace("#00ff00", "#ff0000"), PAGE);
});

test("变量声明不止一处（主题切换/媒体查询）时不写", () => {
  const source =
    "<html><head><style>:root { --a: 1px } .dark { --a: 2px }</style></head><body></body></html>";
  assert.equal(locateSourceCssVariable(source, "--a"), null);
  assert.equal(rewriteSourceCssVariable(source, "--a", "3px"), null);
});

test("注释里的同名声明不算数", () => {
  const source =
    "<html><head><style>:root { /* --a: 9px */ --a: 1px }</style></head><body></body></html>";
  const range = locateSourceCssVariable(source, "--a");
  assert.ok(range);
  assert.equal(source.slice(range.start, range.end), "1px");
});