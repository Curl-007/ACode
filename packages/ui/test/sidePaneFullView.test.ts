// Modified by ACode: ported from zai-org/ZCode v4.0.0 with local modifications.
// 侧边面板全屏（spec: packages/ui/specs/side-pane-full-view.md）。
// 状态规则与记忆读写是纯函数/纯读写；界面接线用源码事实钉住（本仓无 React 组件测试设施）。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  buildTaskSidePaneMemoryKey,
  readTaskSidePaneMemoryState,
  saveTaskSidePaneMemoryState,
} from "../src/lib/taskSidePaneMemory.js";
import { shouldClearFullView } from "../src/side-pane-full-view/useSidePaneFullView.js";
import zhCN from "../src/i18n/locales/zh-CN.js";
import enUS from "../src/i18n/locales/en-US.js";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const panel = read("../src/app-shell/AnimatedSidePanePanel.tsx");

test("关闭清除：只有「开着且全屏 → 关闭」这一种迁移清记忆", () => {
  assert.equal(shouldClearFullView({ wasOpen: true, isOpen: false, fullView: true }), true);
  assert.equal(shouldClearFullView({ wasOpen: true, isOpen: false, fullView: false }), false);
  assert.equal(shouldClearFullView({ wasOpen: false, isOpen: false, fullView: true }), false);
  assert.equal(shouldClearFullView({ wasOpen: false, isOpen: true, fullView: true }), false);
  assert.equal(shouldClearFullView({ wasOpen: true, isOpen: true, fullView: true }), false);
});

test("记忆按 workspace：同一 workspace 读回，未写过的 key 是停靠态", () => {
  const key = buildTaskSidePaneMemoryKey({
    workspacePath: "/tmp/acode-full-view-test",
    taskId: null,
  });
  assert.ok(key);
  assert.equal(readTaskSidePaneMemoryState(key).sidePaneFullView, false);
  saveTaskSidePaneMemoryState(key, { sidePaneFullView: true });
  assert.equal(readTaskSidePaneMemoryState(key).sidePaneFullView, true);
  saveTaskSidePaneMemoryState(key, { sidePaneFullView: false });
  assert.equal(readTaskSidePaneMemoryState(key).sidePaneFullView, false);
});

test("记忆是 workspace 级：不同 taskId 命中同一条（切 task 不清面板）", () => {
  const a = buildTaskSidePaneMemoryKey({ workspacePath: "/tmp/ws-a", taskId: "t1" });
  const b = buildTaskSidePaneMemoryKey({ workspacePath: "/tmp/ws-a", taskId: "t2" });
  assert.equal(a, b);
});

test("接线：tab 条挂全屏开关，内容外框承载 fixed 全屏，全屏时隐藏拖动条并禁用 resize", () => {
  assert.match(panel, /<SidePaneFullViewToggle fullView=\{fullView\.fullView\} onToggle=\{fullView\.toggle\} \/>/u);
  assert.match(panel, /useSidePaneFullView\(\{/u);
  assert.match(panel, /data-side-pane-full-view=\{fullView\.fullView \? "true" : undefined\}/u);
  assert.match(panel, /fullView\.fullView && "fixed inset-0 z-50"/u);
  assert.match(panel, /\{isVisible && !fullView\.fullView \? \(/u);
  assert.match(panel, /disabled=\{isResizeDisabled \|\| fullView\.fullView\}/u);
  // Panel 本身不进 fixed：库按 offsetWidth 之和算组尺寸（spec §3 与上游同一条纪律）。
  assert.doesNotMatch(panel, /<ResizablePanel[\s\S]{0,400}fixed inset-0/u);
});

test("i18n：全屏开关两个文案键两种语言齐全", () => {
  for (const id of ["sidePane.fullView.enter", "sidePane.fullView.exit"] as const) {
    assert.equal(typeof zhCN[id], "string", `zh-CN 缺 ${id}`);
    assert.equal(typeof enUS[id], "string", `en-US 缺 ${id}`);
  }
});
