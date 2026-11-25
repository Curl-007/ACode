// App 会话控制窗口导航三层桥测试（上游 v4 B3-c）。
// 被测：packages/desktop/src/main/appControlNavigationWindow.ts（窗口 surface / host 绑定）
//       packages/desktop/src/host/appControlNavigationBridge.ts（host 端口）
//       packages/desktop/src/renderer/src/appControlNavigationRenderer.ts（renderer owner）
// house style：直接 import 真实 .ts 源，electron 面全部用 stub，不启动 Electron。
import assert from "node:assert/strict";
import test from "node:test";

const main = await import("../src/main/appControlNavigationWindow.ts");
const host = await import("../src/host/appControlNavigationBridge.ts");
const renderer = await import("../src/renderer/src/appControlNavigationRenderer.ts");

const target = { workspacePath: "/w", taskId: "sess_1" };

function surfaceHarness() {
  const sent = [];
  const surface = main.createAppControlNavigationWindow({
    uiTarget: "window:7",
    send: (message) => sent.push(message),
  });
  return { surface, sent };
}

function replies() {
  const out = [];
  return { out, source: { reply: (message) => out.push(message) } };
}

test("窗口 surface：未登记 renderer 时拒绝；登记后下发 open 并以 opened 回执", () => {
  const { surface, sent } = surfaceHarness();
  const a = replies();
  surface.open(a.source, { type: "app-navigation-open", requestId: "r1", target });
  assert.deepEqual(a.out[0].result, { status: "unavailable", reason: "renderer-unavailable" });

  surface.register("gen-1");
  surface.open(a.source, { type: "app-navigation-open", requestId: "r2", target });
  assert.equal(sent.at(-1).type, "open");
  assert.equal(sent.at(-1).generation, "gen-1");

  surface.complete({ requestId: "r2", generation: "gen-1", result: { status: "opened" } });
  assert.deepEqual(a.out.at(-1), {
    type: "app-navigation-result",
    requestId: "r2",
    result: { status: "opened", uiTarget: "window:7" },
  });
});

test("窗口 surface：uiTarget 不匹配、重复 requestId 与旧 generation 回执都拒绝", () => {
  const { surface, sent } = surfaceHarness();
  const a = replies();
  surface.register("gen-1");

  surface.open(a.source, {
    type: "app-navigation-open",
    requestId: "r1",
    uiTarget: "window:9",
    target,
  });
  assert.equal(a.out.at(-1).result.reason, "ui-target-unavailable");

  surface.open(a.source, { type: "app-navigation-open", requestId: "r2", target });
  surface.open(a.source, { type: "app-navigation-open", requestId: "r2", target });
  assert.equal(a.out.at(-1).result.reason, "duplicate-request");

  // 换代后旧 generation 的回执不能结束新等待。
  surface.register("gen-2");
  assert.ok(sent.some((message) => message.type === "cancel" && message.requestId === "r2"));
  assert.equal(a.out.at(-1).result.reason, "renderer-replaced");
  surface.complete({ requestId: "r2", generation: "gen-1", result: { status: "opened" } });
  assert.equal(
    a.out.filter((message) => message.requestId === "r2").length,
    2,
    "旧 generation 回执必须被忽略",
  );
});

test("窗口 surface：dispose 结束全部等待者，之后不再下发", () => {
  const { surface, sent } = surfaceHarness();
  const a = replies();
  surface.register("gen-1");
  surface.open(a.source, { type: "app-navigation-open", requestId: "r1", target });
  const before = sent.length;
  surface.dispose();
  assert.deepEqual(a.out.at(-1).result, { status: "unavailable", reason: "window-closed" });
  surface.open(a.source, { type: "app-navigation-open", requestId: "r2", target });
  assert.equal(sent.length, before + 1, "dispose 后 open 只发 cancel/回执，不再下发 open");
});

test("host 端口：openSession 经 post 发出并等待回执；取消与 dispose 结束等待", async () => {
  const posted = [];
  const bridge = host.createAppControlNavigationBridge({ post: (message) => posted.push(message) });
  const binding = { signal: new AbortController().signal, assertCurrent() {} };
  const opened = bridge.openSession({
    session: { workspacePath: "/w", sessionId: "sess_1" },
    binding,
  });
  const requestId = posted[0].requestId;
  assert.equal(posted[0].type, "app-navigation-open");
  assert.deepEqual(posted[0].target, target);
  bridge.receive({ type: "app-navigation-result", requestId, result: { status: "opened" } });
  assert.deepEqual(await opened, { status: "opened" });

  const controller = new AbortController();
  const cancelled = bridge.openSession({
    session: { workspacePath: "/w", sessionId: "sess_1" },
    binding: { signal: controller.signal, assertCurrent() {} },
  });
  controller.abort();
  assert.deepEqual(await cancelled, { status: "unavailable", reason: "cancelled" });
  assert.equal(posted.at(-1).type, "app-navigation-cancel");

  const pending = bridge.openSession({
    session: { workspacePath: "/w", sessionId: "sess_1" },
    binding: { signal: new AbortController().signal, assertCurrent() {} },
  });
  bridge.dispose();
  assert.deepEqual(await pending, { status: "unavailable", reason: "host-disposed" });
});

test("host 端口：代际失效在发请求前与回执前都拒绝", async () => {
  const posted = [];
  const bridge = host.createAppControlNavigationBridge({ post: (message) => posted.push(message) });
  const stale = bridge.openSession({
    session: { workspacePath: "/w", sessionId: "sess_1" },
    binding: {
      signal: new AbortController().signal,
      assertCurrent() {
        throw new Error("stale");
      },
    },
  });
  assert.deepEqual(await stale, { status: "unavailable", reason: "stale-connection" });
  assert.equal(posted.length, 0);

  let current = true;
  const opened = bridge.openSession({
    session: { workspacePath: "/w", sessionId: "sess_1" },
    binding: {
      signal: new AbortController().signal,
      assertCurrent() {
        if (!current) throw new Error("stale");
      },
    },
  });
  current = false;
  bridge.receive({
    type: "app-navigation-result",
    requestId: posted[0].requestId,
    result: { status: "opened" },
  });
  assert.deepEqual(await opened, { status: "unavailable", reason: "stale-connection" });
});

test("renderer owner：新请求 superseded 旧请求；旧 generation 帧被忽略；卸载后不再回执", async () => {
  const listeners = [];
  const replies = [];
  const registrations = [];
  const transport = {
    subscribe(handler) {
      listeners.push(handler);
      return () => listeners.splice(listeners.indexOf(handler), 1);
    },
    register: (generation) => registrations.push(["register", generation]),
    unregister: (generation) => registrations.push(["unregister", generation]),
    reply: (message) => replies.push(message),
  };
  const inflight = [];
  const unregister = renderer.registerAppControlNavigationHandler(
    transport,
    (_target, signal) =>
      new Promise((resolve) => {
        inflight.push({ resolve, signal });
      }),
    "gen-1",
  );
  assert.deepEqual(registrations, [["register", "gen-1"]]);

  listeners[0]({ type: "open", requestId: "r1", generation: "gen-1", target });
  listeners[0]({ type: "open", requestId: "r2", generation: "gen-1", target });
  assert.equal(inflight[0].signal.aborted, true);
  assert.deepEqual(replies[0].result, { status: "unavailable", reason: "superseded" });

  listeners[0]({ type: "open", requestId: "r3", generation: "gen-2", target });
  assert.equal(inflight.length, 2, "旧 generation 帧不得启动新请求");

  inflight[1].resolve({ status: "opened" });
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(replies.at(-1), {
    requestId: "r2",
    generation: "gen-1",
    result: { status: "opened" },
  });

  const cancelled = renderer.registerAppControlNavigationHandler(
    transport,
    (_target, signal) =>
      new Promise((resolve) => {
        signal.addEventListener("abort", () => resolve({ status: "unavailable" }), { once: true });
      }),
    "gen-3",
  );
  const listener = listeners.at(-1);
  listener({ type: "open", requestId: "r4", generation: "gen-3", target });
  const beforeDispose = replies.length;
  cancelled();
  await Promise.resolve();
  await Promise.resolve();
  // 卸载后等待者已清空：main 侧已收到注销，迟到结果不得再回执。
  assert.equal(replies.length, beforeDispose);
  assert.deepEqual(registrations.at(-1), ["unregister", "gen-3"]);
  unregister();
});
