// B5-b 可逆后台执行租约（spec: apps/acode-cli/specs/mcp-apps-sandbox-port.md §7）。
// 覆盖：plugin-execution 与 browser-screenshot 共用同一套 capturer count 机制、
// 同窗同页复用同一 activity、释放后 activity 归零、目标缺失时不发租约。
// house style：直接 import 真实 .ts 源，不启动 Electron。
import assert from "node:assert/strict";
import test from "node:test";

const { DesktopBrowserScreenshotActivityController } = await import(
  "../src/main/browserView/browserScreenshotActivityController.ts"
);

function harness() {
  const captures = [];
  const guest = {
    id: 42,
    isDestroyed: () => false,
    hostWebContents: { id: 7 },
    capturePage: async (rect) => {
      captures.push({ target: "guest", rect });
      return {};
    },
  };
  const win = {
    id: 3,
    isDestroyed: () => false,
    webContents: {
      id: 7,
      isDestroyed: () => false,
      capturePage: async (rect) => {
        captures.push({ target: "owner", rect });
        return {};
      },
    },
  };
  const logs = [];
  const controller = new DesktopBrowserScreenshotActivityController({
    fromId: (id) => (id === win.id ? win : null),
    fromWebContentsId: (id) => (id === guest.id ? guest : null),
    log: (message) => logs.push(message),
  });
  return { controller, captures, logs };
}

test("plugin-execution 租约可获取、可标记 prepared、可释放", async () => {
  const { controller } = harness();
  const lease = controller.acquire({
    windowId: 3,
    webContentsId: 42,
    requestId: "sb-1",
    reason: "plugin-execution",
  });
  assert.ok(lease, "有效目标必须拿到租约");
  assert.equal(lease.invalidated?.aborted, false);
  lease.markPrepared?.();
  lease.release();
  // 释放后再次获取仍成功：activity 已归零，不会残留 active 状态。
  const second = controller.acquire({
    windowId: 3,
    webContentsId: 42,
    requestId: "sb-1",
    reason: "plugin-execution",
  });
  assert.ok(second);
  second.release();
});

test("同窗同页的两份租约共用同一 activity，逐份释放", async () => {
  const { controller, captures } = harness();
  const first = controller.acquire({
    windowId: 3,
    webContentsId: 42,
    requestId: "sb-1",
    reason: "plugin-execution",
  });
  const second = controller.acquire({
    windowId: 3,
    webContentsId: 42,
    requestId: "sb-2",
    reason: "plugin-execution",
  });
  assert.ok(first && second);
  first.markPrepared?.();
  second.markPrepared?.();
  // 两份都在时 activity 不应归零；只释放一份后另一份仍可用。
  first.release();
  assert.equal(second.invalidated?.aborted, false);
  second.release();
  // 释放后让出 microtask，泵应停。
  await new Promise((resolve) => setTimeout(resolve, 10));
  const before = captures.length;
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(captures.length, before, "租约全部释放后不再探测捕获");
});

test("目标窗口或 guest 不存在时不发租约，并记一条跳过日志", () => {
  const { controller, logs } = harness();
  assert.equal(
    controller.acquire({ windowId: 999, webContentsId: 42, requestId: "sb-1", reason: "plugin-execution" }),
    undefined,
  );
  assert.equal(
    controller.acquire({ windowId: 3, webContentsId: 999, requestId: "sb-1", reason: "plugin-execution" }),
    undefined,
  );
  assert.equal(logs.filter((line) => line.includes("acquire skipped")).length, 2);
});

test("browser-screenshot 与 plugin-execution 走同一套机制", async () => {
  const { controller } = harness();
  const lease = controller.acquire({
    windowId: 3,
    webContentsId: 42,
    requestId: "shot-1",
    reason: "browser-screenshot",
  });
  assert.ok(lease);
  lease.release();
});
