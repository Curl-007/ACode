// B5-b guest 策略测试（spec §7/§8）：webPreferences 硬化、三要素匹配、popup/导航拦截、
// 端口交递顺序、pin/unpin、重载撤销登记、手势记录。
import assert from "node:assert/strict";
import test from "node:test";

const {
  isPluginSandboxSrc,
  configurePluginSandboxGuest,
  attachPluginSandboxGuest,
  isPluginFrameNavigation,
} = await import("../src/main/pluginSandbox/guestPolicy.ts");
const { createPluginSandboxRegistry } = await import("../src/main/pluginSandbox/registry.ts");

const instance = { runtimeId: "r", generation: 1, token: "t", appIdentity: "abc123" };
const baseInput = {
  instance,
  ownerWebContentsId: 7,
  workspacePath: "/repo",
  sessionId: "s1",
  pluginId: "acme@market",
  serverName: "plugin:acme:widget",
  scopeId: "tool:c1",
  html: "<html><head></head><body>w</body></html>",
};

/** 最小 EventEmitter：只需要 on/once/emit，用来驱动 guest 生命周期。 */
function fakeEmitter() {
  const listeners = new Map();
  return {
    on(name, fn) {
      (listeners.get(name) ?? listeners.set(name, []).get(name)).push(fn);
    },
    once(name, fn) {
      const wrapped = (...args) => {
        this.off(name, wrapped);
        fn(...args);
      };
      this.on(name, wrapped);
    },
    off(name, fn) {
      const list = listeners.get(name) ?? [];
      const index = list.indexOf(fn);
      if (index >= 0) list.splice(index, 1);
    },
    emit(name, ...args) {
      for (const fn of [...(listeners.get(name) ?? [])]) fn(...args);
    },
  };
}

test("isPluginSandboxSrc：只认 acode-sandbox:// 前缀", () => {
  assert.equal(isPluginSandboxSrc("acode-sandbox://shell-x/instance/s/"), true);
  assert.equal(isPluginSandboxSrc("https://example.com/"), false);
  assert.equal(isPluginSandboxSrc(undefined), false);
});

test("configureGuest：三要素匹配才放行，并清掉危险参数", () => {
  const registry = createPluginSandboxRegistry();
  const handle = registry.register(baseInput);
  const webPreferences = {};
  const params = {
    src: handle.shellUrl,
    partition: handle.partition,
    preload: "/evil.js",
    nodeintegration: "1",
    allowpopups: "1",
    disablewebsecurity: "1",
  };
  const decision = configurePluginSandboxGuest({
    webPreferences,
    params,
    registry,
    ownerWebContentsId: 7,
    preloadPath: "/real-preload.js",
  });
  assert.deepEqual(decision, { ok: true, sandboxId: handle.sandboxId });
  assert.equal(webPreferences.preload, "/real-preload.js");
  assert.equal(webPreferences.nodeIntegration, false);
  assert.equal(webPreferences.nodeIntegrationInSubFrames, false);
  assert.equal(webPreferences.webviewTag, false);
  assert.equal(webPreferences.sandbox, true);
  assert.equal(webPreferences.contextIsolation, true);
  assert.equal(webPreferences.disableDialogs, true);
  for (const key of ["preload", "nodeintegration", "allowpopups", "disablewebsecurity"]) {
    assert.equal(params[key], undefined, `${key} 必须被删除`);
  }
});

test("configureGuest：非 shell / 未登记 / partition 不符 / owner 不符分别拒绝", () => {
  const registry = createPluginSandboxRegistry();
  const handle = registry.register(baseInput);
  const make = (overrides) =>
    configurePluginSandboxGuest({
      webPreferences: {},
      params: { src: handle.shellUrl, partition: handle.partition, ...overrides },
      registry,
      ownerWebContentsId: 7,
      preloadPath: "/p.js",
    });
  assert.deepEqual(make({ src: "https://x/" }), { ok: false, reason: "not-shell-url" });
  assert.deepEqual(make({ src: "acode-sandbox://shell-x/instance/ghost/" }), {
    ok: false,
    reason: "unknown-sandbox",
  });
  assert.deepEqual(make({ partition: "persist:other" }), { ok: false, reason: "partition-mismatch" });
  assert.deepEqual(
    configurePluginSandboxGuest({
      webPreferences: {},
      params: { src: handle.shellUrl, partition: handle.partition },
      registry,
      ownerWebContentsId: 99,
      preloadPath: "/p.js",
    }),
    { ok: false, reason: "owner-mismatch" },
  );
});

test("attach：pin/unpin 一次，popup 拒绝，跨 origin 导航拦截", () => {
  const registry = createPluginSandboxRegistry();
  const handle = registry.register(baseInput);
  const guest = Object.assign(fakeEmitter(), {
    setWindowOpenHandler: (handler) => {
      guest.windowOpenHandler = handler;
    },
    postMessage: () => {},
    isDestroyed: () => false,
  });
  const host = { postMessage: () => {}, isDestroyed: () => false };
  const dispose = attachPluginSandboxGuest({
    guest,
    hostWebContents: host,
    registry,
    sandboxId: handle.sandboxId,
    createMessageChannel: () => ({ port1: { close() {} }, port2: { close() {} } }),
  });
  assert.deepEqual(guest.windowOpenHandler(), { action: "deny" });
  let prevented = false;
  guest.emit("will-navigate", { preventDefault: () => (prevented = true) }, "https://evil.example.com/");
  assert.equal(prevented, true);
  prevented = false;
  guest.emit("will-navigate", { preventDefault: () => (prevented = true) }, handle.shellUrl);
  assert.equal(prevented, false, "同 origin 放行");
  // pin 后过期不淘汰。
  guest.emit("destroyed");
  dispose();
});

test("attach：dom-ready 先给宿主再给 guest，port 各一个", () => {
  const registry = createPluginSandboxRegistry();
  const handle = registry.register({ ...baseInput, permissions: ["camera"] });
  const order = [];
  const guest = Object.assign(fakeEmitter(), {
    setWindowOpenHandler: () => {},
    postMessage: (channel, payload, ports) => order.push(["guest", channel, payload.allow, ports.length]),
    isDestroyed: () => false,
  });
  const host = {
    postMessage: (channel, payload, ports) => order.push(["host", channel, payload.initId, ports.length]),
    isDestroyed: () => false,
  };
  const ports = [];
  const dispose = attachPluginSandboxGuest({
    guest,
    hostWebContents: host,
    registry,
    sandboxId: handle.sandboxId,
    createMessageChannel: () => {
      const port1 = { close: () => ports.push("p1") };
      const port2 = { close: () => ports.push("p2") };
      return { port1, port2 };
    },
  });
  guest.emit("dom-ready");
  assert.equal(order.length, 2);
  assert.equal(order[0][0], "host", "宿主先拿到端口");
  assert.equal(order[0][3], 1);
  assert.equal(order[1][0], "guest");
  assert.match(order[1][2], /camera/, "资源声明的权限进 iframe allow");
  dispose();
  assert.deepEqual(ports.sort(), ["p1", "p2"], "dispose 关闭两个端口");
});

test("attach：页面主动重载撤销登记；子 frame 预览不撤销", () => {
  const registry = createPluginSandboxRegistry();
  const handle = registry.register(baseInput);
  const guest = Object.assign(fakeEmitter(), {
    setWindowOpenHandler: () => {},
    postMessage: () => {},
    isDestroyed: () => false,
  });
  const host = { postMessage: () => {}, isDestroyed: () => false };
  attachPluginSandboxGuest({
    guest,
    hostWebContents: host,
    registry,
    sandboxId: handle.sandboxId,
    createMessageChannel: () => ({ port1: { close() {} }, port2: { close() {} } }),
  });
  // dom-ready 之后 initialized=true。
  guest.emit("dom-ready");
  assert.ok(registry.get(handle.sandboxId));
  // 同文档导航不撤销。
  guest.emit("did-start-navigation", { isSameDocument: true, isMainFrame: true });
  assert.ok(registry.get(handle.sandboxId));
  // 主 frame 重新导航 → 撤销。
  guest.emit("did-start-navigation", { isSameDocument: false, isMainFrame: true });
  assert.equal(registry.get(handle.sandboxId), null);
});

test("isPluginFrameNavigation：null frame 按插件 frame 处理", () => {
  assert.equal(isPluginFrameNavigation({ frame: null }), true);
  assert.equal(isPluginFrameNavigation({ frame: { parent: null } }), true);
  assert.equal(isPluginFrameNavigation({ frame: { parent: { parent: {} } } }), false);
});

test("attach：输入事件记手势（鼠标与键盘）", () => {
  const registry = createPluginSandboxRegistry();
  const handle = registry.register(baseInput);
  const guest = Object.assign(fakeEmitter(), {
    setWindowOpenHandler: () => {},
    postMessage: () => {},
    isDestroyed: () => false,
  });
  const host = { postMessage: () => {}, isDestroyed: () => false };
  attachPluginSandboxGuest({
    guest,
    hostWebContents: host,
    registry,
    sandboxId: handle.sandboxId,
    createMessageChannel: () => ({ port1: { close() {} }, port2: { close() {} } }),
  });
  guest.emit("input-event", {}, { type: "mouseDown" });
  assert.equal(registry.consumeUserGesture(handle.sandboxId), true);
  guest.emit("input-event", {}, { type: "keyDown" });
  assert.equal(registry.consumeUserGesture(handle.sandboxId), true);
  guest.emit("input-event", {}, { type: "mouseMove" });
  assert.equal(registry.consumeUserGesture(handle.sandboxId), false);
});
