// B5-b 沙箱 protocol handler 与 URL/注入纯函数测试（spec §6/§8）。
// 覆盖：URL 解析（前缀/凭据/端口）、别名脚本与主题注入（含注释与前导区陷阱）、
// 归属校验、路径穿越、CSP 头、gen-ui 缺资源诚实 500、缓存禁用。
import assert from "node:assert/strict";
import test from "node:test";

const {
  parsePluginSandboxUrl,
  injectPluginSandboxAliasScript,
  injectPluginSandboxInitialTheme,
  createPluginSandboxProtocolHandler,
  installPluginSandboxProtocol,
  uninstallPluginSandboxProtocol,
  PLUGIN_SANDBOX_PRIVILEGED_SCHEME,
} = await import("../src/main/pluginSandbox/protocol.ts");
const { createPluginSandboxRegistry } = await import("../src/main/pluginSandbox/registry.ts");

const instance = { runtimeId: "r", generation: 1, token: "t", appIdentity: "abc123" };
const baseInput = {
  instance,
  ownerWebContentsId: 1,
  workspacePath: "/repo",
  sessionId: "s1",
  pluginId: "acme@market",
  serverName: "plugin:acme:widget",
  scopeId: "tool:c1",
  html: "<!doctype html><html><head></head><body>w</body></html>",
};

test("URL 解析：shell/plugin 两类；带端口或凭据一律 null", () => {
  assert.deepEqual(parsePluginSandboxUrl("acode-sandbox://shell-abc/instance/sb1/index.html"), {
    kind: "shell",
    sandboxId: "sb1",
    pathname: "/index.html",
  });
  assert.deepEqual(parsePluginSandboxUrl("acode-sandbox://plugin-abc/instance/sb1/__acode__/alias.js"), {
    kind: "plugin",
    sandboxId: "sb1",
    pathname: "/__acode__/alias.js",
  });
  assert.equal(parsePluginSandboxUrl("acode-sandbox://shell-abc/sb1/"), null, "缺 /instance/");
  assert.equal(parsePluginSandboxUrl("acode-sandbox://shell-abc:8080/instance/sb1/"), null);
  assert.equal(parsePluginSandboxUrl("acode-sandbox://u:p@shell-abc/instance/sb1/"), null);
  assert.equal(parsePluginSandboxUrl("https://shell-abc/instance/sb1/"), null);
});

test("别名脚本注入：有 head 放 head 内，没有就放最前", () => {
  const withHead = injectPluginSandboxAliasScript("<html><head><title>x</title></head></html>", "sb1");
  assert.match(withHead, /<head><script src="\/instance\/sb1\/__acode__\/alias\.js"><\/script>/);
  const noHead = injectPluginSandboxAliasScript("<p>x</p>", "sb1");
  assert.match(noHead, /^<script src="\/instance\/sb1\/__acode__\/alias\.js"><\/script><p>x<\/p>/);
});

test("主题注入：只认前导区之后的根 html；注释里的 <html> 不误伤", () => {
  const themed = injectPluginSandboxInitialTheme("<!doctype html>\n<html lang='en'>x</html>", "dark");
  assert.match(themed, /<html data-theme="dark" lang='en'>/);
  // 注释里出现 <html 不影响：前导注释被跳过，真正的根标签仍被处理。
  const withComment = injectPluginSandboxInitialTheme("<!-- <html> --><html>x</html>", "light");
  assert.match(withComment, /^<!-- <html> --><html data-theme="light">/);
  // 已有 data-theme 不重复。
  const existing = injectPluginSandboxInitialTheme('<html data-theme="dark">x</html>', "light");
  assert.equal(existing, '<html data-theme="dark">x</html>');
  // 片段式文档原样返回。
  assert.equal(injectPluginSandboxInitialTheme("<div>x</div>", "dark"), "<div>x</div>");
  // 属性值里的 data-theme 不算。
  const inValue = injectPluginSandboxInitialTheme('<html class="data-theme">x</html>', "dark");
  assert.match(inValue, /data-theme="dark"/);
});

test("协议：插件文档带 CSP 与 Permissions-Policy，缓存禁用", async () => {
  const registry = createPluginSandboxRegistry();
  const handle = registry.register({ ...baseInput, permissions: ["camera"] });
  const handler = createPluginSandboxProtocolHandler({
    registry,
    assets: { rendererDir: "/r", aliasDir: "/a" },
    readAsset: async () => new Uint8Array(),
  });
  const pluginUrl = `acode-sandbox://plugin-${instance.appIdentity}/instance/${handle.sandboxId}/`;
  const response = await handler(new Request(pluginUrl));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.match(response.headers.get("Content-Security-Policy"), /default-src 'none'/);
  assert.match(response.headers.get("Permissions-Policy"), /camera=\(self\)/);
  const body = await response.text();
  assert.match(body, /__acode__\/alias\.js/);
});

test("协议：host 与 appIdentity 不匹配或未登记一律 404", async () => {
  const registry = createPluginSandboxRegistry();
  const handle = registry.register(baseInput);
  const handler = createPluginSandboxProtocolHandler({
    registry,
    assets: { rendererDir: "/r", aliasDir: "/a" },
    readAsset: async () => new Uint8Array(),
  });
  assert.equal(
    (await handler(new Request("acode-sandbox://plugin-wrong/instance/sb-x/"))).status,
    404,
  );
  assert.equal(
    (await handler(new Request(`acode-sandbox://plugin-${instance.appIdentity}/instance/ghost/`))).status,
    404,
  );
  // 正确 appIdentity + 已登记 sandboxId → 200（对照组）。
  const correct = `acode-sandbox://plugin-${instance.appIdentity}/instance/${handle.sandboxId}/`;
  assert.equal((await handler(new Request(correct))).status, 200);
});

test("协议：非 GET 405；路径穿越 404", async () => {
  const registry = createPluginSandboxRegistry();
  const handle = registry.register(baseInput);
  const handler = createPluginSandboxProtocolHandler({
    registry,
    assets: { rendererDir: "/r", aliasDir: "/a" },
    readAsset: async (path) => {
      if (path.includes("..")) throw new Error("traversal");
      return new Uint8Array([1]);
    },
  });
  const shellBase = `acode-sandbox://shell-${instance.appIdentity}/instance/${handle.sandboxId}`;
  assert.equal((await handler(new Request(`${shellBase}/`, { method: "POST" }))).status, 405);
  assert.equal((await handler(new Request(`${shellBase}/assets/../../etc/passwd`))).status, 404);
});

test("协议：gen-ui 缺运行时资源诚实 500，不返回半成品", async () => {
  const registry = createPluginSandboxRegistry();
  const handle = registry.register({
    ...baseInput,
    contentKind: "gen-ui",
    pluginId: undefined,
    serverName: undefined,
  });
  const handler = createPluginSandboxProtocolHandler({
    registry,
    assets: { rendererDir: "/r", aliasDir: "/a" },
    readAsset: async () => new Uint8Array(),
  });
  const url = `acode-sandbox://plugin-${instance.appIdentity}/instance/${handle.sandboxId}/`;
  assert.equal((await handler(new Request(url))).status, 500);
});

test("协议安装幂等：同一 protocol 只 handle 一次，uninstall 后清状态", () => {
  const calls = [];
  const protocol = {
    handle: (scheme) => calls.push(["handle", scheme]),
    unhandle: (scheme) => calls.push(["unhandle", scheme]),
    isProtocolHandled: () => true,
  };
  installPluginSandboxProtocol(protocol, async () => new Response());
  installPluginSandboxProtocol(protocol, async () => new Response());
  assert.deepEqual(calls, [["handle", "acode-sandbox"]]);
  uninstallPluginSandboxProtocol(protocol);
  assert.deepEqual(calls[1], ["unhandle", "acode-sandbox"]);
  // 特权 scheme 形态。
  assert.equal(PLUGIN_SANDBOX_PRIVILEGED_SCHEME.privileges.secure, true);
});
