import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildCssVariableTweakControls,
  formatTweakValue,
  parseCssColor,
  toHexColor,
} from "../src/designMessages.js";

test("parseCssColor：#rgb/#rrggbb/#rrggbbaa/rgb()/rgba()，忽略透明度", () => {
  assert.deepEqual(parseCssColor("#f00"), { red: 255, green: 0, blue: 0 });
  assert.deepEqual(parseCssColor("#00ff0080"), { red: 0, green: 255, blue: 0 });
  assert.deepEqual(parseCssColor("rgba(1, 2, 3, 0.5)"), { red: 1, green: 2, blue: 3 });
  assert.equal(parseCssColor("navy"), null);
  assert.equal(parseCssColor(""), null);
});

test("toHexColor 钳通道并补零", () => {
  assert.equal(toHexColor({ red: 300, green: -1, blue: 15 }), "#ff000f");
});

test("buildCssVariableTweakControls：颜色/数字出控件，字体名等不出；半透明变量保留 alpha", () => {
  const controls = buildCssVariableTweakControls([
    { name: "--accent", value: "#ff0000" },
    { name: "--tint", value: "rgba(255, 0, 0, 0.5)" },
    { name: "--gap", value: "8px" },
    { name: "--scale", value: "1.25rem" },
    { name: "--font", value: "Inter, sans-serif" },
  ]);
  assert.deepEqual(
    controls.map((control) => control.id),
    ["--accent", "--tint", "--gap", "--scale"],
  );
  const tint = controls.find((control) => control.id === "--tint")!;
  assert.equal(tint.type, "color");
  assert.equal(tint.value, "rgba(255, 0, 0, 0.5)");
  const gap = controls.find((control) => control.id === "--gap")!;
  assert.equal(gap.type, "number");
  if (gap.type === "number") {
    assert.equal(gap.unit, "px");
    assert.equal(gap.step, 1);
  }
  const scale = controls.find((control) => control.id === "--scale")!;
  if (scale.type === "number") assert.equal(scale.step, 0.05);
});

test("formatTweakValue：数字按步长取整带回单位；颜色原样", () => {
  const [gap] = buildCssVariableTweakControls([{ name: "--gap", value: "8px" }]);
  assert.equal(formatTweakValue(gap!, 12.4), "12px");
  const [scale] = buildCssVariableTweakControls([{ name: "--s", value: "1.25rem" }]);
  // 按步长的小数位取整（0.05 → 2 位），不是吸附到步长倍数
  assert.equal(formatTweakValue(scale!, 1.234), "1.23rem");
  const [color] = buildCssVariableTweakControls([{ name: "--c", value: "#ff0000" }]);
  assert.equal(formatTweakValue(color!, "#00FF00"), "#00FF00");
});