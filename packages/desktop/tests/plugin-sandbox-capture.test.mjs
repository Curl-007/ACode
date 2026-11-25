// B5-b 沙箱截图参数校验与坐标缩放测试。
import assert from "node:assert/strict";
import test from "node:test";

const { sandboxCaptureSchema, scaleCaptureRect } = await import(
  "../src/main/pluginSandbox/capture.ts"
);

const valid = {
  sandboxId: "sb-1",
  initId: 1,
  viewportSize: { width: 1000, height: 800 },
  captureRect: { x: 100, y: 100, width: 400, height: 200 },
};

test("截图参数：合法请求通过，超出视口或负坐标被拒", () => {
  assert.ok(sandboxCaptureSchema.parse(valid));
  assert.throws(() =>
    sandboxCaptureSchema.parse({
      ...valid,
      captureRect: { x: 900, y: 100, width: 400, height: 200 },
    }),
  );
  assert.throws(() =>
    sandboxCaptureSchema.parse({ ...valid, captureRect: { ...valid.captureRect, x: -1 } }),
  );
  assert.throws(() => sandboxCaptureSchema.parse({ ...valid, extra: true }));
});

test("坐标缩放：按视口与位图尺寸等比缩放并裁到边界内", () => {
  const scaled = scaleCaptureRect(valid, { width: 2000, height: 1600 });
  assert.deepEqual(scaled, { x: 200, y: 200, width: 800, height: 400 });
  // 非整数缩放向上取整左边、向下取整右边，保证不越界。
  const fractional = scaleCaptureRect(
    { ...valid, viewportSize: { width: 3, height: 3 }, captureRect: { x: 0, y: 0, width: 1, height: 1 } },
    { width: 10, height: 10 },
  );
  assert.equal(fractional.width >= 1, true);
  assert.equal(fractional.x + fractional.width <= 10, true);
});

test("坐标缩放：位图尺寸为 0 或缩放后为空时抛错", () => {
  assert.throws(() => scaleCaptureRect(valid, { width: 0, height: 10 }), /empty/);
  // 位图比视口小得多时，窄条会缩成 0 宽 → 视为空。
  assert.throws(
    () =>
      scaleCaptureRect(
        {
          ...valid,
          viewportSize: { width: 1000, height: 1000 },
          captureRect: { x: 0, y: 0, width: 1, height: 1000 },
        },
        { width: 10, height: 10 },
      ),
    /empty/,
  );
});
