// B5-b main 侧沙箱登记中继（spec: apps/acode-cli/specs/mcp-apps-sandbox-port.md §9）。
// 覆盖：句柄原样回传、宿主缺席与登记失败都回固定文案（不泄漏内部错误）、
// 请求 schema 拒绝不合法的来源组合。
import assert from "node:assert/strict";
import test from "node:test";

const { handlePluginSandboxRegisterRequest } = await import(
  "../src/main/pluginSandbox/hostRegisterRelay.ts"
);
const { hostPluginSandboxRegisterRequestResponseSchema } = await import(
  "@acode/shared"
);

const instance = { runtimeId: "r", generation: 1, token: "t", appIdentity: "a".repeat(64) };
const request = {
  type: "plugin-sandbox-register-request",
  instance,
  requestId: "req-1",
  ownerWebContentsId: 7,
  sessionId: "sess_1",
  contentKind: "gen-ui",
  scopeId: "surface:s1",
  html: "<!doctype html><p>x</p>",
};

const handle = {
  instance,
  sandboxId: "sb-1",
  initId: 1,
  shellUrl: "acode-sandbox://shell/instance/sb-1/",
  partition: "persist:plugin-sandbox-v2-x",
  resourceMeta: { prefersBorder: true },
};

test("成功登记：句柄原样回给 host，requestId 保持一致", () => {
  const result = handlePluginSandboxRegisterRequest({
    request,
    getHost: () => ({ registerFromHost: () => handle }),
  });
  assert.equal(result.ok, true);
  assert.equal(result.requestId, "req-1");
  assert.equal(result.sandboxId, "sb-1");
  assert.equal(result.shellUrl, handle.shellUrl);
  assert.deepEqual(result.resourceMeta, { prefersBorder: true });
});

test("宿主未安装时回固定文案，不抛错", () => {
  const result = handlePluginSandboxRegisterRequest({ request, getHost: () => null });
  assert.equal(result.ok, false);
  assert.equal(result.error, "MCP App sandbox is not available");
  assert.equal(result.sandboxId, undefined);
});

test("登记失败：内部错误只进日志，回给 host 的是固定文案", () => {
  const logged = [];
  const result = handlePluginSandboxRegisterRequest({
    request,
    getHost: () => ({
      registerFromHost: () => {
        throw new Error("/secret/path exploded");
      },
    }),
    log: (line) => logged.push(line),
  });
  assert.equal(result.ok, false);
  assert.equal(result.error, "MCP App sandbox registration failed");
  assert.doesNotMatch(result.error, /secret/);
  assert.match(logged[0], /register failed/);
  assert.doesNotMatch(logged[0], /secret/, "日志也只记类型");
});

test("请求 schema：gen-ui 不能带 pluginId/serverName/权限", () => {
  assert.equal(hostPluginSandboxRegisterRequestResponseSchema.safeParse(request).success, true);
  assert.equal(
    hostPluginSandboxRegisterRequestResponseSchema.safeParse({
      ...request,
      pluginId: "acme",
    }).success,
    false,
  );
  assert.equal(
    hostPluginSandboxRegisterRequestResponseSchema.safeParse({
      ...request,
      permissions: ["camera"],
    }).success,
    false,
  );
});

test("请求 schema：MCP App 必须同时有 pluginId 与 serverName", () => {
  const base = { ...request, contentKind: undefined, pluginId: "acme", serverName: "plugin:acme:w" };
  assert.equal(hostPluginSandboxRegisterRequestResponseSchema.safeParse(base).success, true);
  assert.equal(
    hostPluginSandboxRegisterRequestResponseSchema.safeParse({
      ...base,
      serverName: undefined,
    }).success,
    false,
  );
});

test("请求 schema：扩展视图不带会话、MCP server 或原生权限", () => {
  const extension = {
    ...request,
    contentKind: "extension",
    sessionId: undefined,
    pluginId: "acme",
  };
  assert.equal(hostPluginSandboxRegisterRequestResponseSchema.safeParse(extension).success, true);
  assert.equal(
    hostPluginSandboxRegisterRequestResponseSchema.safeParse({
      ...extension,
      sessionId: "sess_1",
    }).success,
    false,
  );
});
