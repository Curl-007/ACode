import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildPromptWithWebElementContexts,
  buildWebElementScreenshotFileName,
  parsePromptWebElementContexts,
  webElementScreenshotFiles,
  type WebElementContextComposerAttachment,
} from "../src/lib/webElementContext.js";
import {
  buildElementMentionMarkdown,
  parseMentionMarkdown,
} from "../src/mentions/mentionMarkdown.js";

// 元素引用提示词契约（packages/ui/specs/browser-design-mode-port.md §2）：
// `## Element N` 与 element-N.png 共用稳定编号；inline 引用带 Reference 行，
// 历史回读按原 id 还原成 inline；正文 token `[@名](acode-element://id)` 还原为 element part。

function context(
  overrides: Partial<WebElementContextComposerAttachment> = {},
): WebElementContextComposerAttachment {
  return {
    id: "el-1",
    ordinal: 1,
    workspacePath: "C:/work",
    pageUrl: "file:///C:/work/a.html",
    pageTitle: "Landing",
    tagName: "H1",
    text: "Hello",
    capturedAt: 1,
    ...overrides,
  };
}

test("提示词按 ordinal 编号；inline 引用带 Reference 行", () => {
  const prompt = buildPromptWithWebElementContexts("make it brighter", [
    context({ id: "a", ordinal: 2, inline: true }),
    context({ id: "b", ordinal: 5 }),
  ]);
  assert.ok(prompt.includes("## Element 2"));
  assert.ok(prompt.includes("## Element 5"));
  assert.ok(prompt.includes("Reference: acode-element://a"));
  // 非 inline 不带 Reference
  assert.ok(!prompt.includes("Reference: acode-element://b"));
});

test("回读：ordinal 保留、Reference 行还原 inline 与原 id", () => {
  const prompt = buildPromptWithWebElementContexts("hi", [
    context({ id: "keep-me", ordinal: 3, inline: true }),
  ]);
  const parsed = parsePromptWebElementContexts(prompt, { workspacePath: "C:/work" });
  assert.equal(parsed.webElementContexts.length, 1);
  const item = parsed.webElementContexts[0]!;
  assert.equal(item.id, "keep-me");
  assert.equal(item.ordinal, 3);
  assert.equal(item.inline, true);
  assert.equal(parsed.visibleContent, "hi");
});

test("截图文件名与附件 File：element-N.png、无截图为空", () => {
  assert.equal(buildWebElementScreenshotFileName(4), "element-4.png");
  assert.deepEqual(webElementScreenshotFiles(context()), []);
  const withShot = context({
    ordinal: 4,
    screenshot: { data: new ArrayBuffer(8), mimeType: "image/png" },
  });
  const files = webElementScreenshotFiles(withShot);
  assert.equal(files.length, 1);
  assert.equal(files[0]!.name, "element-4.png");
  assert.equal(files[0]!.type, "image/png");
});

test("元素 token markdown 往返：build → parse 还原 element part", () => {
  const markdown = buildElementMentionMarkdown("标题 A", "el-9");
  assert.ok(markdown.includes("acode-element://el-9"));
  const parts = parseMentionMarkdown(`改一下 ${markdown} 的字号`);
  const element = parts.find((part) => part.type === "element");
  assert.ok(element);
  assert.equal(element.label, "标题 A");
});