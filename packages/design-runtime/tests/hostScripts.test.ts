import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildDesignPageSignalsScript,
  buildDesignRuntimeCommandScript,
  buildDesignRuntimeInstallScript,
  parseDesignPageInfo,
  parseDesignPageSignals,
  parseDesignRuntimeEvents,
  parseDesignRuntimeReply,
  parsePageElementSnapshot,
} from "../src/hostScripts.js";
import { DESIGN_PAGE_LIMITS, DESIGN_RUNTIME_VERSION } from "../src/contract.js";

// 页面可以伪造任何返回值/事件：宿主侧解析逐字段校验、字符串与数组按 DESIGN_PAGE_LIMITS
// 截断（packages/ui/specs/browser-design-mode-port.md §1 通信安全语义）。

test("脚本构造：安装脚本带版本与 bridgeKey；命令脚本走 acode 运行时全局；缺运行时返回 missing", () => {
  const install = buildDesignRuntimeInstallScript("__acodeDesign");
  assert.ok(install.includes(DESIGN_RUNTIME_VERSION));
  assert.ok(install.includes("__acodeDesign"));
  const command = buildDesignRuntimeCommandScript({ type: "dispose" });
  assert.ok(command.includes("window.__acodeDesignRuntime"));
  assert.ok(command.includes('"missing"'));
  assert.ok(buildDesignPageSignalsScript().includes(String(DESIGN_PAGE_LIMITS.cssVariables)));
});

test("parseDesignRuntimeReply：非对象/失败形状归一为 invalid 或 missing", () => {
  assert.deepEqual(parseDesignRuntimeReply(null), { ok: false, reason: "invalid" });
  assert.deepEqual(parseDesignRuntimeReply({ ok: false, reason: "missing" }), {
    ok: false,
    reason: "missing",
  });
  assert.deepEqual(parseDesignRuntimeReply({ ok: true, result: 42 }), { ok: true, result: 42 });
});

test("parsePageElementSnapshot：缺 tagName 无效；超长字符串截断", () => {
  assert.equal(parsePageElementSnapshot({ pageUrl: "x" }), null);
  const snapshot = parsePageElementSnapshot({
    tagName: "h1",
    text: "x".repeat(DESIGN_PAGE_LIMITS.longText + 500),
    selector: "s".repeat(DESIGN_PAGE_LIMITS.shortText + 100),
  })!;
  assert.equal(snapshot.text?.length, DESIGN_PAGE_LIMITS.longText);
  assert.equal(snapshot.selector?.length, DESIGN_PAGE_LIMITS.shortText);
});

test("parseDesignRuntimeEvents：无效项丢弃、超量截断、selection 上限", () => {
  assert.deepEqual(parseDesignRuntimeEvents("not-array"), []);
  const events = parseDesignRuntimeEvents([
    { type: "bogus" },
    { type: "mode-changed", mode: "off" },
    { type: "mode-changed", mode: "hack" },
    { type: "slide-changed", index: 99, count: 3 },
  ]);
  assert.equal(events.length, 2);
  assert.deepEqual(events[0], { type: "mode-changed", mode: "off" });
  // index 被钳到 count-1
  assert.deepEqual(events[1], { type: "slide-changed", index: 2, count: 3 });
  const many = parseDesignRuntimeEvents(
    Array.from({ length: DESIGN_PAGE_LIMITS.eventsPerMessage + 10 }, () => ({
      type: "mode-changed",
      mode: "off",
    })),
  );
  assert.equal(many.length, DESIGN_PAGE_LIMITS.eventsPerMessage);
});

test("selection-changed：坏 source path 整条作废成 #invalid（写回必然找不到）", () => {
  const [event] = parseDesignRuntimeEvents([
    {
      type: "selection-changed",
      selections: [
        {
          element: { tagName: "h1" },
          editable: { color: "red" },
          kind: "heading",
          source: { steps: [{ tag: "body" }], id: null, className: null },
          size: { width: 10, height: 10 },
          styleAttribute: null,
        },
      ],
    },
  ]);
  assert.equal(event?.type, "selection-changed");
  if (event?.type === "selection-changed") {
    assert.deepEqual(event.selections[0]?.source.steps, [
      { tag: "#invalid", index: -1, siblings: -1 },
    ]);
  }
});

test("parseDesignPageSignals：变量名必须 -- 前缀、数组限量、slideCount 钳上限", () => {
  const signals = parseDesignPageSignals({
    isDesignDocument: true,
    cssVariableNames: ["--a", "bad", ...Array.from({ length: 40 }, (_, i) => `--v${i}`)],
    variants: Array.from({ length: 40 }, (_, i) => `v${i}`),
    slideCount: 99999,
  })!;
  assert.equal(signals.isDesignDocument, true);
  assert.ok(!signals.cssVariableNames.includes("bad"));
  // 先按上限截断数组、再过滤非 -- 前缀："bad" 占掉一个名额
  assert.equal(signals.cssVariableNames.length, DESIGN_PAGE_LIMITS.cssVariables - 1);
  assert.equal(signals.variants.length, DESIGN_PAGE_LIMITS.variants);
  assert.equal(signals.slideCount, DESIGN_PAGE_LIMITS.slideCount);
  assert.equal(parseDesignPageSignals(null), null);
});

test("parseDesignPageInfo：cssVariables 必须是数组；currentSlide 钳到 slideCount-1", () => {
  assert.equal(parseDesignPageInfo({ variants: [] }), null);
  const info = parseDesignPageInfo({
    variants: ["a"],
    cssVariables: [{ name: "--x", value: "1px" }, { name: "bad", value: "2px" }],
    slideCount: 2,
    currentSlide: 9,
  })!;
  assert.deepEqual(info.cssVariables, [{ name: "--x", value: "1px" }]);
  assert.equal(info.currentSlide, 1);
});