// Modified by ACode: ported from zai-org/ZCode v4.0.0 with local modifications.
// 动态工作流三档模式图标（spec: packages/ui/specs/dynamic-workflow-mode-icons.md）。
// 用 renderToStaticMarkup 断言实际产出的 SVG 形状，而不是读组件内部结构。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  DynamicWorkflowAlwaysOnIcon,
  DynamicWorkflowOffIcon,
  DynamicWorkflowOnCommandIcon,
} from "../src/components/icons/dynamicWorkflowModeIcons.js";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const section = read("../src/settings/DynamicWorkflowSection.tsx");

const markup = (icon: Parameters<typeof createElement>[0]) =>
  renderToStaticMarkup(createElement(icon, { className: "size-4" }));

const RECT = /<rect[^>]*>/gu;
const PATH = /<path[^>]*>/gu;

test("三个图标都渲染成 Lucide SVG，且继承 currentColor", () => {
  for (const icon of [
    DynamicWorkflowAlwaysOnIcon,
    DynamicWorkflowOnCommandIcon,
    DynamicWorkflowOffIcon,
  ]) {
    const html = markup(icon);
    assert.match(html, /^<svg[^>]*stroke="currentColor"/u, "颜色必须继承主题前景色");
    assert.equal((html.match(RECT) ?? []).length, 2, "两个方框");
    assert.ok((html.match(PATH) ?? []).length >= 1, "至少一条连线");
  }
});

test("按需档：第二个方框是虚线，其他两档没有虚线", () => {
  const onCommand = markup(DynamicWorkflowOnCommandIcon);
  const dashed = onCommand.match(/<rect[^>]*stroke-dasharray="2 2"[^>]*>/u);
  assert.ok(dashed, "按需档应有虚线方框");
  // 虚线方框是第二个（x=13），不是第一个（x=3）。
  assert.match(dashed[0], /x="13"/u);

  for (const icon of [DynamicWorkflowAlwaysOnIcon, DynamicWorkflowOffIcon]) {
    assert.doesNotMatch(markup(icon), /stroke-dasharray/u, "其他两档不应有虚线");
  }
});

test("关闭档比始终开启多一道从右上到左下的斜线", () => {
  const alwaysOn = markup(DynamicWorkflowAlwaysOnIcon);
  const off = markup(DynamicWorkflowOffIcon);
  assert.equal((alwaysOn.match(PATH) ?? []).length, 1, "始终开启只有连线");
  assert.equal((off.match(PATH) ?? []).length, 2, "关闭多一道斜线");
  assert.match(off, /<path d="M4 20 20 4"/u);
  assert.doesNotMatch(alwaysOn, /M4 20 20 4/u);
});

test("两个方框尺寸与圆角一致，只差 x/y 位置", () => {
  const rects = markup(DynamicWorkflowAlwaysOnIcon).match(RECT) ?? [];
  for (const rect of rects) {
    assert.match(rect, /width="8"/u);
    assert.match(rect, /height="8"/u);
    assert.match(rect, /rx="2"/u);
  }
  assert.match(rects[0] ?? "", /x="3"[^>]*y="3"/u);
  assert.match(rects[1] ?? "", /x="13"[^>]*y="13"/u);
});

test("图标可传 className 与 aria-hidden（调用方控制尺寸与可访问性）", () => {
  const html = renderToStaticMarkup(
    createElement(DynamicWorkflowOnCommandIcon, { "aria-hidden": true, className: "size-4" }),
  );
  assert.match(html, /class="[^"]*size-4"/u);
  assert.match(html, /aria-hidden="true"/u);
});

test("接线守护：三档映射齐备、图标 aria-hidden、CircleIcon 仍是选中指示器", () => {
  assert.match(
    section,
    /const MODE_ICONS: Record<DynamicWorkflowMode, ComponentType<SVGProps<SVGSVGElement>>> = \{\s*disabled: DynamicWorkflowOffIcon,\s*onDemand: DynamicWorkflowOnCommandIcon,\s*alwaysOn: DynamicWorkflowAlwaysOnIcon,/u,
  );
  assert.match(section, /const ModeIcon = MODE_ICONS\[mode\];/u);
  assert.match(section, /<ModeIcon\s+aria-hidden\s+data-mode-icon=\{mode\}/u);
  // 选中语义仍由 CircleIcon 承担，图标不参与 aria-checked。
  assert.match(section, /<CircleIcon\s+aria-hidden/u);
  assert.match(section, /aria-checked=\{selected\}/u);
  assert.match(section, /role="radio"/u);
});
