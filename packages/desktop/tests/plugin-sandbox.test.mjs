// MCP Apps 沙箱核心测试（上游 v4 B5-b，spec: apps/acode-cli/specs/mcp-apps-sandbox-port.md §10）。
// 被测：registry（幂等/容量/TTL/pin/手势）、csp（四类域/放宽/非法 id）、
// permissions（Electron 权限名映射/裁决/来源校验/文案）、permissionGate（声明与同意）。
// house style：直接 import 真实 .ts 源，不启动 Electron。
import assert from "node:assert/strict";
import test from "node:test";

const { createPluginSandboxRegistry, PLUGIN_SANDBOX_USER_GESTURE_TTL_MS } = await import(
  "../src/main/pluginSandbox/registry.ts"
);
const {
  buildPluginSandboxShellUrl,
  buildPluginSandboxPartition,
  PluginSandboxQuotaError,
  PLUGIN_SANDBOX_SCHEME,
} = await import("../src/main/pluginSandbox/contract.ts");
const { buildPluginSandboxCsp, buildPluginSandboxPermissionsPolicy } = await import(
  "../src/main/pluginSandbox/csp.ts"
);
const {
  resolvePluginSandboxRequestedPermissions,
  resolvePluginSandboxCheckedPermission,
  decidePluginSandboxPermission,
  isPluginSandboxPermissionGranted,
  readPluginSandboxIdFromPluginUrl,
  formatPluginSandboxPermissionDialogText,
} = await import("../src/main/pluginSandbox/permissions.ts");
const { createPluginSandboxPermissionGate } = await import(
  "../src/main/pluginSandbox/permissionGate.ts"
);

const instance = { runtimeId: "r", generation: 1, token: "tok", appIdentity: "a".repeat(64) };
const baseInput = {
  instance,
  ownerWebContentsId: 1,
  workspacePath: "/repo",
  sessionId: "s1",
  pluginId: "acme@market",
  serverName: "plugin:acme:widget",
  scopeId: "tool:call_1",
  html: "<!doctype html><p>w</p>",
};

test("登记幂等：同键返回同一 sandboxId；不同插件同名 surface 不互相覆盖", () => {
  const registry = createPluginSandboxRegistry();
  const first = registry.register(baseInput);
  const again = registry.register(baseInput);
  assert.equal(first.sandboxId, again.sandboxId);
  assert.equal(first.initId, again.initId);
  assert.equal(registry.size(), 1);

  const other = registry.register({ ...baseInput, pluginId: "other@market" });
  assert.notEqual(other.sandboxId, first.sandboxId);
  assert.equal(registry.size(), 2);
});

test("派生规则：shellUrl 与 partition 按可信 appIdentity；sandboxId 是 CSP host-safe", () => {
  const registry = createPluginSandboxRegistry();
  const handle = registry.register(baseInput);
  assert.equal(handle.shellUrl, buildPluginSandboxShellUrl(handle.sandboxId, instance.appIdentity));
  assert.equal(handle.partition, buildPluginSandboxPartition({ appIdentity: instance.appIdentity }));
  assert.match(handle.sandboxId, /^[A-Za-z0-9-]+$/);
  // gen-ui 用独立 partition 前缀，且不持久化。
  const genUi = registry.register({
    ...baseInput,
    pluginId: undefined,
    serverName: undefined,
    contentKind: "gen-ui",
    scopeId: "tool:call_2",
  });
  assert.equal(genUi.partition, `gen-ui-${instance.appIdentity}`);
});

test("内容归属 fail closed：三种 contentKind 的非法组合全部抛错", () => {
  const registry = createPluginSandboxRegistry();
  // 扩展视图不得带会话/server/permissions。
  assert.throws(
    () => registry.register({ ...baseInput, contentKind: "extension" }),
    /Invalid extension view provenance/,
  );
  assert.throws(
    () =>
      registry.register({
        ...baseInput,
        contentKind: "extension",
        sessionId: undefined,
        serverName: undefined,
        permissions: ["camera"],
      }),
    /Invalid extension view provenance/,
  );
  // MCP App 必须有会话与来源。
  assert.throws(() => registry.register({ ...baseInput, sessionId: undefined }), /Missing sandbox session/);
  assert.throws(() => registry.register({ ...baseInput, serverName: undefined }), /Missing MCP App provenance/);
  // gen-ui 不得带插件/server/permissions。
  assert.throws(
    () => registry.register({ ...baseInput, contentKind: "gen-ui" }),
    /Invalid Gen UI capabilities/,
  );
  // 合法扩展视图：只有 pluginId。
  const ext = registry.register({
    ...baseInput,
    contentKind: "extension",
    sessionId: undefined,
    serverName: undefined,
    scopeId: "extension-view:inst_1",
  });
  assert.ok(ext.sandboxId);
});

test("容量：满了且全活抛 sandbox_quota；过期未 pin 的先清理再登记", () => {
  let now = 1_000;
  const registry = createPluginSandboxRegistry({
    now: () => now,
    maxEntries: 2,
    ttlMs: 100,
  });
  registry.register(baseInput);
  registry.register({ ...baseInput, scopeId: "tool:call_2" });
  assert.throws(
    () => registry.register({ ...baseInput, scopeId: "tool:call_3" }),
    (error) => error instanceof PluginSandboxQuotaError && error.code === "sandbox_quota",
  );
  // 过期后腾出容量。
  now += 1_000;
  const third = registry.register({ ...baseInput, scopeId: "tool:call_3" });
  assert.ok(third.sandboxId);
});

test("pinned 的登记不参与 TTL 淘汰", () => {
  let now = 1_000;
  const registry = createPluginSandboxRegistry({ now: () => now, ttlMs: 100 });
  const handle = registry.register(baseInput);
  registry.pin(handle.sandboxId);
  now += 10_000;
  assert.ok(registry.get(handle.sandboxId), "已挂载的实例不过期");
  registry.unpin(handle.sandboxId);
  now += 10_000;
  assert.equal(registry.get(handle.sandboxId), null, "unpin 后过期");
});

test("dispose 带过期 initId 不释放；disposeOwner 释放该窗口全部登记", () => {
  const registry = createPluginSandboxRegistry();
  const a = registry.register(baseInput);
  registry.dispose(a.sandboxId, a.initId + 1);
  assert.ok(registry.get(a.sandboxId), "旧 controller 的迟到 dispose 不误杀");
  registry.dispose(a.sandboxId, a.initId);
  assert.equal(registry.get(a.sandboxId), null);

  registry.register(baseInput);
  registry.register({ ...baseInput, ownerWebContentsId: 2, scopeId: "tool:x" });
  registry.disposeOwner(1);
  assert.equal(registry.size(), 1, "只释放窗口 1 的登记");
});

test("用户手势：5 秒内一次性消费，二次消费 false；过期 false", () => {
  let now = 1_000;
  const registry = createPluginSandboxRegistry({ now: () => now });
  const handle = registry.register(baseInput);
  registry.markUserGesture(handle.sandboxId);
  assert.equal(registry.consumeUserGesture(handle.sandboxId), true);
  assert.equal(registry.consumeUserGesture(handle.sandboxId), false, "一次性");
  registry.markUserGesture(handle.sandboxId);
  now += PLUGIN_SANDBOX_USER_GESTURE_TTL_MS + 1;
  assert.equal(registry.consumeUserGesture(handle.sandboxId), false, "过期");
});

test("CSP：缺省 default-src none；只放行声明的域；eval 需显式声明", () => {
  const csp = buildPluginSandboxCsp({
    sandboxId: "sb-abc",
    appIdentity: "a".repeat(64),
    csp: { connectDomains: ["https://api.example.com"], resourceDomains: ["https://cdn.example.com"] },
  });
  assert.match(csp, /default-src 'none'/);
  assert.match(csp, /connect-src https:\/\/api\.example\.com/);
  assert.match(csp, /img-src [^;]*https:\/\/cdn\.example\.com/);
  assert.doesNotMatch(csp, /'unsafe-eval'/);
  assert.doesNotMatch(csp, /'wasm-unsafe-eval'/);
  // 未声明的域不出现。
  assert.doesNotMatch(csp, /evil\.example\.com/);
  const relaxed = buildPluginSandboxCsp({
    sandboxId: "sb-abc",
    appIdentity: "a".repeat(64),
    cspRelaxations: { unsafeEval: true, wasmUnsafeEval: true },
  });
  assert.match(relaxed, /'unsafe-eval'/);
  assert.match(relaxed, /'wasm-unsafe-eval'/);
  // 未声明 connect 时是 'none'。
  assert.match(csp.replace(/connect-src [^;]*/, ""), /default-src 'none'/);
  assert.match(
    buildPluginSandboxCsp({ sandboxId: "sb-abc", appIdentity: "a".repeat(64) }),
    /connect-src 'none'/,
  );
});

test("CSP：非法 sandboxId 直接拒绝，不产出坏头", () => {
  assert.throws(
    () => buildPluginSandboxCsp({ sandboxId: "sb_bad", appIdentity: "a".repeat(64) }),
    /not CSP host-safe/,
  );
});

test("权限策略：未声明恒 ()；声明后 shell 用 *、插件文档用 (self)", () => {
  const none = buildPluginSandboxPermissionsPolicy(undefined, "plugin");
  assert.match(none, /camera=\(\)/);
  const declared = buildPluginSandboxPermissionsPolicy(["camera"], "shell");
  assert.match(declared, /camera=\*/);
  assert.match(declared, /microphone=\(\)/);
  assert.match(buildPluginSandboxPermissionsPolicy(["camera"], "plugin"), /camera=\(self\)/);
  // display-capture / payment / usb / clipboard-read 恒 ()。
  for (const key of ["display-capture", "payment", "usb", "clipboard-read"]) {
    assert.match(declared, new RegExp(`${key}=\\(\\)`));
  }
});

test("Electron 权限名映射：media 按类型拆两键；未知权限返回 null", () => {
  assert.deepEqual(resolvePluginSandboxRequestedPermissions("geolocation", undefined), ["geolocation"]);
  assert.deepEqual(resolvePluginSandboxRequestedPermissions("clipboard-write", undefined), [
    "clipboardWrite",
  ]);
  assert.deepEqual(resolvePluginSandboxRequestedPermissions("media", { mediaTypes: ["video"] }), [
    "camera",
  ]);
  assert.deepEqual(resolvePluginSandboxRequestedPermissions("media", undefined), [
    "camera",
    "microphone",
  ]);
  assert.equal(resolvePluginSandboxRequestedPermissions("notifications", undefined), null);
  assert.equal(resolvePluginSandboxCheckedPermission("media", { mediaType: "audio" }), "microphone");
  assert.equal(resolvePluginSandboxCheckedPermission("media", {}), null);
});

test("裁决：未声明 deny；需确认的进 prompt；已同意 allow", () => {
  assert.deepEqual(
    decidePluginSandboxPermission({ requested: [], declared: [], consented: new Set() }),
    { decision: "deny", pending: [] },
  );
  assert.equal(
    decidePluginSandboxPermission({
      requested: ["camera"],
      declared: [],
      consented: new Set(),
    }).decision,
    "deny",
  );
  const prompt = decidePluginSandboxPermission({
    requested: ["camera"],
    declared: ["camera"],
    consented: new Set(),
  });
  assert.equal(prompt.decision, "prompt");
  assert.deepEqual(prompt.pending, ["camera"]);
  assert.equal(
    decidePluginSandboxPermission({
      requested: ["camera"],
      declared: ["camera"],
      consented: new Set(["camera"]),
    }).decision,
    "allow",
  );
  // clipboardWrite 不需要确认。
  assert.equal(
    decidePluginSandboxPermission({
      requested: ["clipboardWrite"],
      declared: ["clipboardWrite"],
      consented: new Set(),
    }).decision,
    "allow",
  );
});

test("同步查询只报可直接放行的权限", () => {
  assert.equal(
    isPluginSandboxPermissionGranted({
      permission: "clipboardWrite",
      declared: ["clipboardWrite"],
      consented: new Set(),
    }),
    true,
  );
  assert.equal(
    isPluginSandboxPermissionGranted({
      permission: "camera",
      declared: ["camera"],
      consented: new Set(),
    }),
    false,
  );
  assert.equal(
    isPluginSandboxPermissionGranted({ permission: "camera", declared: [], consented: new Set() }),
    false,
  );
});

test("来源校验：只认 plugin- 的沙箱 origin；shell 与外部 URL 拒绝", () => {
  assert.equal(
    readPluginSandboxIdFromPluginUrl(`${PLUGIN_SANDBOX_SCHEME}://plugin-sb1/instance/sb1/`),
    "sb1",
  );
  assert.equal(readPluginSandboxIdFromPluginUrl(`${PLUGIN_SANDBOX_SCHEME}://shell-x/instance/sb1/`), null);
  assert.equal(readPluginSandboxIdFromPluginUrl("https://example.com/"), null);
  assert.equal(readPluginSandboxIdFromPluginUrl(undefined), null);
});

test("确认框文案：中英各一份，含 server 名与权限标签", () => {
  const zh = formatPluginSandboxPermissionDialogText(
    { serverName: "acme", permissions: ["camera", "microphone"] },
    "zh-CN",
  );
  assert.match(zh.message, /acme/);
  assert.match(zh.message, /摄像头、麦克风/);
  const en = formatPluginSandboxPermissionDialogText(
    { serverName: "acme", permissions: ["geolocation"] },
    "en-US",
  );
  assert.match(en.message, /location/);
});

test("权限闸门：未声明的直接拒绝，声明的经确认后放行并记住同意", async () => {
  const registry = createPluginSandboxRegistry();
  const record = registry.get(registry.register({ ...baseInput, permissions: ["camera"] }).sandboxId);
  const pluginUrl = `${PLUGIN_SANDBOX_SCHEME}://plugin-${record.instance.appIdentity}/instance/${record.sandboxId}/`;
  let prompts = 0;
  const gate = createPluginSandboxPermissionGate({
    registry,
    prompt: async () => {
      prompts += 1;
      return true;
    },
  });
  const request = (permissions) =>
    gate.request({
      permission: "media",
      mediaTypes: ["video"],
      requestingUrl: pluginUrl,
      guestUrl: record.shellUrl,
      isCurrent: () => true,
    });

  assert.equal(await request(), true);
  assert.equal(prompts, 1);
  // 同一 partition 再请求不再弹框。
  assert.equal(await request(), true);
  assert.equal(prompts, 1);
  // 同步查询此时可放行。
  assert.equal(
    gate.check({ permission: "media", mediaType: "video", requestingOrigin: pluginUrl, guestUrl: record.shellUrl }),
    true,
  );
});

test("权限闸门：来源不对或未声明时一律拒绝，且不弹框", async () => {
  const registry = createPluginSandboxRegistry();
  const record = registry.get(registry.register({ ...baseInput, permissions: [] }).sandboxId);
  let prompts = 0;
  const gate = createPluginSandboxPermissionGate({
    registry,
    prompt: async () => {
      prompts += 1;
      return true;
    },
  });
  assert.equal(
    await gate.request({
      permission: "geolocation",
      requestingUrl: "https://evil.example.com/",
      guestUrl: record.shellUrl,
      isCurrent: () => true,
    }),
    false,
  );
  assert.equal(
    await gate.request({
      permission: "geolocation",
      requestingUrl: `${PLUGIN_SANDBOX_SCHEME}://plugin-${record.instance.appIdentity}/instance/${record.sandboxId}/`,
      guestUrl: record.shellUrl,
      isCurrent: () => true,
    }),
    false,
    "未声明 geolocation",
  );
  assert.equal(prompts, 0);
});
