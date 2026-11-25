import assert from "node:assert/strict";
import { test } from "node:test";
import { createRequire } from "node:module";
import { transpileModule, ModuleKind } from "typescript";
import { readFile } from "node:fs/promises";

// 设计模式 desktop 侧（packages/ui/specs/browser-design-mode-port.md）：
// - main 取帧裁剪换算 resolveGuestCaptureCropRect：按实测「帧 / CSS 视口」比例（不读宿主 DPR），
//   边界向外取整、超出视口裁掉、完全不可见 null；
// - preload 桥 readEmbeddedBrowserDesignMessage：只认自己窗口、带命名空间、非空数组、≤256KB；
// - readEmbeddedBrowserDesignUndoKey：只认 isTrusted 真实按键、非 repeat/alt、目标非可编辑元素。
// 两个模块都含 electron 运行时导入，按 embedded-browser-pane-governance.test.mjs 的
// transpile+inject 模式加载（electron stub 只提供模块顶层需要的形状）。
const nodeRequire = createRequire(import.meta.url);
const sharedModule = await import("@acode/shared");

async function loadWithElectronStub(relativePath, electronStub) {
  const source = await readFile(new URL(relativePath, import.meta.url), "utf8");
  const output = transpileModule(source, {
    compilerOptions: { module: ModuleKind.CommonJS },
  }).outputText;
  const exports = {};
  new Function("require", "exports", output)((name) => {
    if (name.startsWith("node:")) return nodeRequire(name);
    if (name === "electron") return electronStub;
    if (name === "@acode/shared") return sharedModule;
    throw new Error(`unexpected runtime import: ${name}`);
  }, exports);
  return exports;
}

const capture = await loadWithElectronStub("../src/main/desktopCaptureBrowserGuestPage.ts", {
  ipcMain: { handle: () => {} },
  webContents: { fromId: () => null },
});

const CLIP = { x: 10, y: 20, width: 100, height: 50, viewportWidth: 800, viewportHeight: 600 };

test("resolveGuestCaptureCropRect：2x 帧按实测比例换算，边界向外取整", () => {
  const rect = capture.resolveGuestCaptureCropRect(CLIP, { width: 1600, height: 1200 });
  assert.deepEqual(rect, { x: 20, y: 40, width: 200, height: 100 });
  // Windows 125% 小数缩放：left/top 向下、right/bottom 向上取整，不缺边
  const fractional = capture.resolveGuestCaptureCropRect(
    { ...CLIP, x: 10.4, y: 20.4, width: 100.4, height: 50.4 },
    { width: 1000, height: 750 },
  );
  assert.deepEqual(fractional, { x: 13, y: 25, width: 126, height: 64 });
});

test("resolveGuestCaptureCropRect：超出视口裁掉；完全不可见/非法输入 null", () => {
  const clipped = capture.resolveGuestCaptureCropRect(
    { ...CLIP, x: 790, width: 100 },
    { width: 800, height: 600 },
  );
  assert.deepEqual(clipped, { x: 790, y: 20, width: 10, height: 50 });
  assert.equal(capture.resolveGuestCaptureCropRect({ ...CLIP, x: 900 }, { width: 800, height: 600 }), null);
  assert.equal(
    capture.resolveGuestCaptureCropRect({ ...CLIP, viewportWidth: 0 }, { width: 800, height: 600 }),
    null,
  );
  assert.equal(
    capture.resolveGuestCaptureCropRect({ ...CLIP, x: Number.NaN }, { width: 800, height: 600 }),
    null,
  );
});

// preload 桥：模块顶层只在函数里用 window，electron stub 为空对象即可
const bridge = await loadWithElectronStub("../src/preload/embeddedBrowserDesignBridge.ts", {});
const { EMBEDDED_BROWSER_DESIGN_BRIDGE } = sharedModule;

test("readEmbeddedBrowserDesignMessage：来源/命名空间/形状/大小四道校验", () => {
  const targetWindow = {};
  const events = [{ type: "mode-changed", mode: "off" }];
  const good = {
    source: targetWindow,
    data: { [EMBEDDED_BROWSER_DESIGN_BRIDGE.messageKey]: 1, events },
  };
  assert.deepEqual(bridge.readEmbeddedBrowserDesignMessage(good, targetWindow), events);
  // 别的窗口发来的（iframe / opener）不收
  assert.equal(bridge.readEmbeddedBrowserDesignMessage({ ...good, source: {} }, targetWindow), null);
  // 缺命名空间键
  assert.equal(bridge.readEmbeddedBrowserDesignMessage({ source: targetWindow, data: { events } }, targetWindow), null);
  // events 非数组 / 空数组
  assert.equal(
    bridge.readEmbeddedBrowserDesignMessage(
      { source: targetWindow, data: { [EMBEDDED_BROWSER_DESIGN_BRIDGE.messageKey]: 1, events: [] } },
      targetWindow,
    ),
    null,
  );
  // 超 256KB（UTF-8 字节计）
  const huge = [{ type: "x", text: "汉".repeat(100 * 1024) }];
  assert.equal(
    bridge.readEmbeddedBrowserDesignMessage(
      { source: targetWindow, data: { [EMBEDDED_BROWSER_DESIGN_BRIDGE.messageKey]: 1, events: huge } },
      targetWindow,
    ),
    null,
  );
});

test("readEmbeddedBrowserDesignUndoKey：isTrusted + Cmd/Ctrl+Z；repeat/alt/可编辑目标排除", () => {
  const base = {
    isTrusted: true,
    repeat: false,
    altKey: false,
    metaKey: false,
    ctrlKey: true,
    shiftKey: false,
    key: "z",
    composedPath: () => [],
  };
  assert.deepEqual(bridge.readEmbeddedBrowserDesignUndoKey(base), { redo: false });
  assert.deepEqual(bridge.readEmbeddedBrowserDesignUndoKey({ ...base, shiftKey: true }), { redo: true });
  assert.equal(bridge.readEmbeddedBrowserDesignUndoKey({ ...base, isTrusted: false }), null);
  assert.equal(bridge.readEmbeddedBrowserDesignUndoKey({ ...base, repeat: true }), null);
  assert.equal(bridge.readEmbeddedBrowserDesignUndoKey({ ...base, altKey: true }), null);
  assert.equal(bridge.readEmbeddedBrowserDesignUndoKey({ ...base, key: "a" }), null);
  // composedPath 里有输入框：归页面撤销输入，不通知宿主。
  // Node 环境没有 HTMLElement/Element 全局：注入最小类桩模拟 DOM 判定分支。
  class FakeElement {}
  class FakeHTMLElement extends FakeElement {
    constructor(isContentEditable) {
      super();
      this.isContentEditable = isContentEditable;
      this.tagName = "DIV";
    }
  }
  globalThis.Element = FakeElement;
  globalThis.HTMLElement = FakeHTMLElement;
  try {
    const input = new FakeHTMLElement(false);
    input.tagName = "INPUT";
    assert.equal(
      bridge.readEmbeddedBrowserDesignUndoKey({ ...base, composedPath: () => [input] }),
      null,
    );
    assert.equal(
      bridge.readEmbeddedBrowserDesignUndoKey({
        ...base,
        composedPath: () => [new FakeHTMLElement(true)],
      }),
      null,
    );
    assert.deepEqual(
      bridge.readEmbeddedBrowserDesignUndoKey({
        ...base,
        composedPath: () => [new FakeHTMLElement(false)],
      }),
      { redo: false },
    );
  } finally {
    delete globalThis.Element;
    delete globalThis.HTMLElement;
  }
});