// B5-b relay shell 纯逻辑测试：shell 身份推导、allow 过滤、init 单次性、双向原样转发、dispose。
import assert from "node:assert/strict";
import test from "node:test";

const {
  resolvePluginSandboxShellIdentity,
  sanitizePluginSandboxIframeAllow,
  createPluginSandboxRelay,
} = await import("../src/renderer/src/plugin-sandbox/relay.ts");

const appIdentity = "a".repeat(64);

test("shell 身份：只认 shell-<64 位 hex>，并推导插件 origin/URL", () => {
  const identity = resolvePluginSandboxShellIdentity(
    `acode-sandbox://shell-${appIdentity}/instance/sb1/`,
  );
  assert.deepEqual(identity, {
    sandboxId: "sb1",
    pluginOrigin: `acode-sandbox://plugin-${appIdentity}`,
    pluginUrl: `acode-sandbox://plugin-${appIdentity}/instance/sb1/index.html`,
  });
  assert.equal(resolvePluginSandboxShellIdentity(`acode-sandbox://plugin-${appIdentity}/instance/sb1/`), null);
  assert.equal(resolvePluginSandboxShellIdentity("acode-sandbox://shell-abc/instance/sb1/"), null);
  assert.equal(resolvePluginSandboxShellIdentity("https://example.com/"), null);
  assert.equal(resolvePluginSandboxShellIdentity(`acode-sandbox://shell-${appIdentity}/`), null);
});

test("allow 过滤：只保留四个已知 token，去重且保序", () => {
  assert.equal(sanitizePluginSandboxIframeAllow("camera; microphone"), "camera; microphone");
  assert.equal(
    sanitizePluginSandboxIframeAllow("camera; evil; camera; clipboard-write"),
    "camera; clipboard-write",
  );
  assert.equal(sanitizePluginSandboxIframeAllow(undefined), "");
  assert.equal(sanitizePluginSandboxIframeAllow(42), "");
});

function harness() {
  const frames = [];
  const logs = [];
  const errors = [];
  const relay = createPluginSandboxRelay({
    sandboxId: "sb1",
    pluginOrigin: `acode-sandbox://plugin-${appIdentity}`,
    pluginUrl: `acode-sandbox://plugin-${appIdentity}/instance/sb1/index.html`,
    createPluginFrame: (src, allow) => {
      const frame = { src, allow, sent: [], removed: false };
      frame.postMessage = (message, targetOrigin) => frame.sent.push([message, targetOrigin]);
      frame.remove = () => (frame.removed = true);
      frames.push(frame);
      return frame;
    },
    showError: (message) => errors.push(message),
    log: (message) => logs.push(message),
  });
  return { relay, frames, logs, errors };
}

function fakePort() {
  const port = { sent: [], closed: false, onmessage: null, started: false };
  port.postMessage = (message) => port.sent.push(message);
  port.close = () => (port.closed = true);
  port.start = () => (port.started = true);
  return port;
}

test("init：建 iframe、设 allow、双向原样转发", () => {
  const { relay, frames } = harness();
  const port = fakePort();
  relay.handleInit(
    { type: "init", sandboxId: "sb1", initId: 3, allow: "camera; evil" },
    [port],
  );
  assert.equal(relay.initId, 3);
  assert.equal(frames.length, 1);
  assert.equal(frames[0].allow, "camera");
  assert.equal(port.started, true);
  // guest → 宿主端口。
  relay.handleFrameMessage({ jsonrpc: "2.0", id: 1 });
  assert.deepEqual(port.sent, [{ jsonrpc: "2.0", id: 1 }]);
  // 宿主端口 → 插件 iframe，带 pluginOrigin。
  port.onmessage({ data: { jsonrpc: "2.0", id: 2 } });
  assert.deepEqual(frames[0].sent, [
    [{ jsonrpc: "2.0", id: 2 }, `acode-sandbox://plugin-${appIdentity}`],
  ]);
});

test("init：别的 sandboxId 忽略；缺端口报错；重复 init 保留首个", () => {
  const { relay, frames, errors, logs } = harness();
  relay.handleInit({ type: "init", sandboxId: "other", initId: 1 }, [fakePort()]);
  assert.equal(frames.length, 0);
  assert.equal(logs.length, 1);

  relay.handleInit({ type: "init", sandboxId: "sb1", initId: 1 }, []);
  assert.equal(errors.length, 1);
  assert.equal(frames.length, 0);

  const first = fakePort();
  relay.handleInit({ type: "init", sandboxId: "sb1", initId: 5 }, [first]);
  const duplicate = fakePort();
  relay.handleInit({ type: "init", sandboxId: "sb1", initId: 6 }, [duplicate]);
  assert.equal(frames.length, 1, "只建一个 iframe");
  assert.equal(duplicate.closed, true, "重复端口被关闭");
  assert.equal(relay.initId, 5);
});

test("init：结构不合法的帧被忽略", () => {
  const { relay, frames } = harness();
  for (const bad of [null, {}, { type: "init" }, { type: "init", sandboxId: "sb1" }]) {
    relay.handleInit(bad, [fakePort()]);
  }
  assert.equal(frames.length, 0);
});

test("dispose：关端口、移除 iframe，之后不再转发", () => {
  const { relay, frames } = harness();
  const port = fakePort();
  relay.handleInit({ type: "init", sandboxId: "sb1", initId: 1 }, [port]);
  relay.dispose();
  assert.equal(port.closed, true);
  assert.equal(frames[0].removed, true);
  relay.handleFrameMessage({ jsonrpc: "2.0" });
  assert.deepEqual(port.sent, [], "dispose 后不再转发");
  relay.handleInit({ type: "init", sandboxId: "sb1", initId: 2 }, [fakePort()]);
  assert.equal(frames.length, 1, "dispose 后不再建 frame");
});
