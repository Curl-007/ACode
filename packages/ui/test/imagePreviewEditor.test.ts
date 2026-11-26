// 图片圈画编辑器（移植自上游 image-preview-editor，spec: apps/acode-cli/specs/image-preview-editor-port.md）。
// geometry 纯函数 + 接线守护。位图导出（exportAnnotatedImage）依赖 canvas/SVG 序列化，
// 仓库无 jsdom 先例，未在单测覆盖（spec 如实记录）。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  clampOffset,
  redoHistory,
  undoHistory,
  updateHistory,
  zoomAtPoint,
  type Annotation,
} from "../src/image-preview-editor/geometry.js";
import zhCN from "../src/i18n/locales/zh-CN.js";
import enUS from "../src/i18n/locales/en-US.js";

const image = { width: 1000, height: 500 };
const viewport = { width: 400, height: 300 };

test("平移夹取：图片放大后偏移不超过可平移范围，图片小于视口时归零", () => {
  assert.deepEqual(clampOffset({ x: 999, y: -999 }, 1, image, viewport), {
    x: Math.max(0, (1000 - 400) / 2),
    y: -Math.max(0, (500 - 300) / 2),
  });
  const small = { width: 100, height: 100 };
  assert.deepEqual(clampOffset({ x: 50, y: 50 }, 1, small, viewport), { x: 0, y: 0 });
});

test("以锚点缩放：锚点下的图片像素保持不动", () => {
  const next = zoomAtPoint({ scale: 1, offset: { x: 0, y: 0 } }, 2, { x: 100, y: 50 });
  assert.equal(next.scale, 2);
  assert.deepEqual(next.offset, { x: -100, y: -50 });
});

test("撤销/重做历史：past/future 对称，撤销到空集后保持", () => {
  const a: Annotation = { id: "a", tool: "pen", points: [{ x: 0, y: 0 }], color: "#000", width: 2 };
  let history = updateHistory<Annotation>({ past: [], present: [], future: [] }, [a]);
  assert.deepEqual(history.present, [a]);
  assert.equal(history.past.length, 1);
  history = undoHistory(history);
  assert.deepEqual(history.present, []);
  assert.equal(history.future.length, 1);
  history = redoHistory(history);
  assert.deepEqual(history.present, [a]);
  // 空历史撤销/重做是恒等
  const empty = { past: [], present: [], future: [] };
  assert.equal(undoHistory(empty), empty);
  assert.equal(redoHistory(empty), empty);
});

test("接线守护：图片走圈画编辑器，入队仍只有 addAttachmentFiles 一条通道", () => {
  const dialog = readFileSync(
    new URL("../src/ChatMediaAttachmentPreviewDialog.tsx", import.meta.url),
    "utf8",
  );
  assert.match(dialog, /isImage && attachment\?\.url \? \(\s*<ImagePreviewSurface/u);
  assert.match(dialog, /surfaceRef\.current\.requestClose\(/u);
  const hook = readFileSync(
    new URL("../src/v4/composer/useComposerAttachments.ts", import.meta.url),
    "utf8",
  );
  assert.match(
    hook,
    /registerImageComposerTarget\(\{ append: \(file\) => addAttachmentFiles\(\[file\]\)\.length > 0 \}\)/u,
  );
});

test("编辑器文案两语言齐备", () => {
  const keys = [
    "imageEditor.tools",
    "imageEditor.select",
    "imageEditor.pen",
    "imageEditor.text",
    "imageEditor.rectangle",
    "imageEditor.ellipse",
    "imageEditor.arrow",
    "imageEditor.color",
    "imageEditor.undo",
    "imageEditor.redo",
    "imageEditor.textValue",
    "imageEditor.applyText",
    "imageEditor.saveFailed",
    "imageEditor.noComposer",
    "imageEditor.addedToChat",
    "imageEditor.unsavedTitle",
    "imageEditor.unsavedDescription",
    "imageEditor.keepEditing",
    "imageEditor.discard",
    "preview.image.annotate",
    "preview.image.resetZoom",
  ];
  for (const key of keys) {
    assert.equal(typeof zhCN[key], "string", `zh-CN 缺 ${key}`);
    assert.equal(typeof enUS[key], "string", `en-US 缺 ${key}`);
  }
});
