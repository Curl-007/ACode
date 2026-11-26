// 全页覆盖层窗口控件 + 原生媒体控件配色（spec: packages/ui/specs/desktop-chrome-and-media.md）。
// 组件依赖 React 运行时，这里做源码级接线守护 + CSS 规则断言。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const overlay = read("../src/DesktopOverlayWindowControls.tsx");
const welcome = read("../src/WelcomeScreen.tsx");
const styles = read("../src/styles.css");
const mediaCss = read("../src/nativeMediaControls.css");

test("覆盖层：只在桌面 Windows/Linux 显示，且整块是 no-drag", () => {
  assert.match(overlay, /hidden h-12 items-center px-2 \[app-region:no-drag\]/u);
  assert.match(overlay, /platform-windows-desktop:flex platform-linux-desktop:flex/u);
  // 复用既有窗控组件，不另写一套按钮。
  assert.match(overlay, /import \{ DesktopWindowControls \} from "@\/DesktopWindowControls\.js"/u);
  assert.match(overlay, /<DesktopWindowControls \/>/u);
  // 位置与 Settings 页 / 引导页一致：right-1 top-1 z-30。
  assert.match(overlay, /absolute right-1 top-1 z-30/u);
});

test("欢迎页挂上了覆盖层（Windows/Linux frame:false 下唯一窗口入口）", () => {
  assert.match(welcome, /import \{ DesktopOverlayWindowControls \} from "@\/DesktopOverlayWindowControls\.js"/u);
  assert.match(welcome, /<DesktopOverlayWindowControls \/>/u);
});

test("原生媒体控件：styles.css 引入了 nativeMediaControls.css", () => {
  assert.match(styles, /@import "\.\/nativeMediaControls\.css";/u);
});

test("原生媒体控件：只作用于带 controls 的元素，浅色默认 + .dark 覆盖", () => {
  // 无控件媒体（缩略图、封面）不受影响。
  assert.match(mediaCss, /video\[controls\],\s*\naudio\[controls\] \{\s*\n\s*color-scheme: light;/u);
  assert.match(mediaCss, /\.dark video\[controls\],\s*\n\.dark audio\[controls\] \{\s*\n\s*color-scheme: dark;/u);
  // 不得出现裸 video/audio 选择器（会改变无控件媒体的渲染）。
  assert.doesNotMatch(mediaCss, /^\s*(video|audio)\s*[,{]/mu);
});

test("媒体控件实际使用点都在本仓存在（改动可被看到）", () => {
  const previewDialog = read("../src/ChatMediaAttachmentPreviewDialog.tsx");
  const previewPane = read("../src/previewPaneMediaContent.tsx");
  assert.match(previewDialog, /<video[\s\S]{0,120}?controls/u);
  assert.match(previewPane, /controls/u);
});
