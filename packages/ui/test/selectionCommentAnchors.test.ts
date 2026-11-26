// 选区批注的锚点与接线守护（spec: apps/acode-cli/specs/conversation-selection-comment.md）。
// 锚点的描述/还原依赖真实 DOM Range，仓库没有组件渲染测试先例（无 jsdom）；
// 这里覆盖可断言的纯逻辑与源码结构不变量，真机行为由既有 Electron harness 手工验证。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  CODE_BLOCK_HOST_SELECTOR,
  normalizeSelectionText,
  SELECTABLE_REGION_SELECTOR,
} from "../src/selection-comment/textAnchor.js";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

test("选区文字比较口径：空白不参与（Selection 与 Range 的块间换行差异）", () => {
  assert.equal(normalizeSelectionText("a b\n\nc"), "abc");
  assert.equal(normalizeSelectionText("  行一\n行二  "), "行一行二");
  assert.equal(normalizeSelectionText(""), "");
});

test("DOM 契约与 A3 一致：可选区选择器与消息层标记", () => {
  assert.equal(SELECTABLE_REGION_SELECTOR, "[data-conversation-selectable]");
  assert.equal(CODE_BLOCK_HOST_SELECTOR, "diffs-container");
  const timeline = read("../src/v4/ConversationTimeline.tsx");
  assert.match(timeline, /data-v4-timeline-message-layer="true"/u);
  const marks = read("../src/selection-comment/ConversationAnnotationMarks.tsx");
  assert.match(marks, /data-v4-timeline-message-layer="true"/u);
});

test("批注入口受能力门控：不支持时仍显示「添加到当前任务」", () => {
  const tooltip = read("../src/v4/ConversationSelectionTooltip.tsx");
  assert.match(tooltip, /useSelectionCommentSupport\(/u);
  assert.match(tooltip, /commentSupported \? \{ onComment: startComment \} : \{\}/u);
  const menu = read("../src/v4/SelectionActionMenu.tsx");
  // 两个动作互斥：onComment 在场时不再渲染 add-to-task。
  assert.match(menu, /onComment \? \([\s\S]*comment[\s\S]*\) : \([\s\S]*add-to-task/u);
});

test("发送载荷只带 comment：anchor 是渲染层字段，不进 conversationQuotes", () => {
  const composer = read("../src/v4/ConversationComposer.tsx");
  const mapping = composer.match(/conversationQuotes: currentConversationSelections\.map\([\s\S]*?\),\n/u);
  assert.ok(mapping, "找不到 conversationQuotes 映射");
  assert.match(mapping![0], /comment/u);
  assert.ok(!/anchor/u.test(mapping![0]), "anchor 不得进入发送载荷");
});

test("批注层只读作用域：编辑/删除都走同一份存储", () => {
  const layer = read("../src/selection-comment/ConversationAnnotationLayer.tsx");
  assert.match(layer, /useConversationAnnotationScope\(/u);
  assert.match(layer, /updateConversationSelectionCommentInScope\(/u);
  assert.match(layer, /deleteConversationAnnotationWithUndo\(/u);
});
