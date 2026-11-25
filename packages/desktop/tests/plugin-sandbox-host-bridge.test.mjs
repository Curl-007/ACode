// B5-b host 侧登记桥测试：只持在途关联、回执按 requestId 配对、关闭时全部拒绝。
import assert from "node:assert/strict";
import test from "node:test";

const { createPluginSandboxRegistrationBridge } = await import(
  "../src/host/pluginSandbox/index.ts"
);

const handle = {
  instance: { runtimeId: "r", generation: 1, token: "t", appIdentity: "a".repeat(64) },
  sandboxId: "sb-1",
  initId: 1,
  shellUrl: "acode-sandbox://shell-x/instance/sb-1/",
  partition: "persist:plugin-sandbox-v2-x",
};
const input = {
  instance: handle.instance,
  ownerWebContentsId: 1,
  sessionId: "s1",
  pluginId: "acme@market",
  serverName: "plugin:acme:widget",
  scopeId: "tool:c1",
  html: "<p>x</p>",
};

test("登记消息带 requestId 发出；回执按 requestId 解析", async () => {
  const sent = [];
  const bridge = createPluginSandboxRegistrationBridge({
    send: (message) => sent.push(message),
    createRequestId: () => "req-1",
  });
  const pending = bridge.register(input);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].type, "plugin-sandbox-register-request");
  assert.equal(sent[0].requestId, "req-1");
  bridge.accept({ requestId: "req-1", ok: true, ...handle });
  assert.deepEqual(await pending, handle);
});

test("resourceMeta 原样回传；ok=true 但缺字段按失败", async () => {
  const bridge = createPluginSandboxRegistrationBridge({
    send: () => {},
    createRequestId: () => "req-1",
  });
  const pending = bridge.register(input);
  bridge.accept({ requestId: "req-1", ok: true, ...handle, resourceMeta: { prefersBorder: true } });
  assert.deepEqual((await pending).resourceMeta, { prefersBorder: true });

  const bridge2 = createPluginSandboxRegistrationBridge({
    send: () => {},
    createRequestId: () => "req-2",
  });
  const pending2 = bridge2.register(input);
  bridge2.accept({ requestId: "req-2", ok: true, sandboxId: "sb-1" });
  await assert.rejects(pending2, /插件 UI 沙箱登记失败/);
});

test("失败回执带原因拒绝；未知 requestId 被忽略", async () => {
  const bridge = createPluginSandboxRegistrationBridge({
    send: () => {},
    createRequestId: () => "req-1",
  });
  const pending = bridge.register(input);
  bridge.accept({ requestId: "ghost", ok: false, error: "ignored" });
  bridge.accept({ requestId: "req-1", ok: false, error: "quota exceeded" });
  await assert.rejects(pending, /quota exceeded/);
});

test("关闭时在途登记全部拒绝，之后的登记直接失败", async () => {
  const bridge = createPluginSandboxRegistrationBridge({ send: () => {}, createRequestId: () => "req-1" });
  const pending = bridge.register(input);
  bridge.dispose();
  await assert.rejects(pending, /bridge closed/);
  await assert.rejects(bridge.register(input), /bridge closed/);
});

test("send 抛错时立即拒绝并清掉 pending", async () => {
  const bridge = createPluginSandboxRegistrationBridge({
    send: () => {
      throw new Error("port closed");
    },
  });
  await assert.rejects(bridge.register(input), /port closed/);
  // 抛错后 pending 已清，迟到回执无副作用。
  bridge.accept({ requestId: "anything", ok: true, ...handle });
});
