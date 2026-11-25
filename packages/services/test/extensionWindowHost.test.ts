// B1-a Window Host 扩展门面单测（上游 v4，spec: apps/acode-cli/specs/extension-host-port.md §9）。
// 覆盖：静态表读取与声明过滤、能力网关准入（env/settings/订阅信封）、视图中转作用域与打开回执。
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createWindowHostExtensions } from "../src/extensions/windowHostExtensions.js";
import { createCapabilityGateway, createCapabilityHandlers } from "../src/extensions/capabilityGateway.js";
import { createEnvState } from "../src/extensions/envState.js";
import { createSettingsBackend } from "../src/extensions/settingsBackend.js";
import { createExtensionViewRelay } from "../src/extensions/viewRelay.js";
import { createWorkbenchState } from "../src/extensions/workbenchState.js";

const nullLogger = { info() {}, warn() {}, error() {}, debug() {} };

function writePlugin(manifest: unknown) {
  const dir = mkdtempSync(join(tmpdir(), "acode-plugin-test-"));
  mkdirSync(join(dir, ".acode-plugin"), { recursive: true });
  writeFileSync(join(dir, ".acode-plugin", "plugin.json"), JSON.stringify(manifest));
  return dir;
}

const manifest = {
  extension: {
    main: "dist/index.js",
    engines: { acode: "^1.0.0" },
    contributes: { commands: [{ id: "hello", title: "Hello" }] },
  },
};

function makeDeps(rootPath: string, plugins: Array<Record<string, unknown>>) {
  const posted: unknown[] = [];
  return {
    posted,
    deps: {
      pluginManagement: {
        listPlugins: async () => ({
          plugins: plugins.map((p) => ({ rootPath, ...p })),
          diagnostics: [],
        }),
        configurePlugin: async () => ({}),
      },
      inventoryWorkspacePath: rootPath,
      // B1-d：会话 facade 与扩展数据目录（授权/审计）；测试里给惰性空实现。
      appControl: () => undefined,
      extensionsDataDir: rootPath,
      postToMain: (message: unknown) => posted.push(message),
    } as never,
  };
}

test("静态表：用户级启用的合法扩展进声明；workspace 启用与缺包不激活", async () => {
  const dir = writePlugin(manifest);
  try {
    const { deps, posted } = makeDeps(dir, [
      { id: "acme.tools", name: "Acme", enabled: true },
      { id: "ws.only", name: "WS", enabled: true, enabledSource: "workspace" },
      { id: "gone", name: "Gone", enabled: true, packageStatus: "missing" },
      { id: "off", name: "Off", enabled: false },
    ]);
    const host = createWindowHostExtensions(deps);
    host.announceReady();
    // announceReady 触发重读；等串行链完成
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.ok(posted.some((m) => (m as { type: string }).type === "extension-host/window-ready"));
    let latest: { kind: string; table?: { plugins: Array<{ pluginId: string }> } } | null = null;
    host.service.onDynamicContributions(undefined)((message) => {
      if (message.kind === "static") latest = message;
    });
    assert.ok(latest);
    const ids = latest!.table!.plugins.map((p) => p.pluginId);
    assert.deepEqual(ids, ["acme.tools"]);
    host.dispose();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("能力网关：env 未报告时 host-unavailable；报告后 get 与订阅首帧都是当前值", async () => {
  const env = createEnvState();
  const settings = createSettingsBackend({
    pluginManagement: {
      listPlugins: async () => ({ plugins: [], diagnostics: [] }),
      configurePlugin: async () => ({}),
    } as never,
    inventoryWorkspacePath: "/tmp",
    logger: nullLogger,
  });
  const views = createExtensionViewRelay({
    connection: () => null,
    staticTable: () => null,
    workbench: createWorkbenchState(),
    logger: nullLogger,
  });
  const gateway = createCapabilityGateway(
    createCapabilityHandlers({ env, settings, views }),
    nullLogger,
    1,
  );
  await assert.rejects(
    gateway.call({ pluginId: "acme.tools", capabilityId: "env.get" }),
    (error: { code?: string }) => error.code === "host-unavailable",
  );
  env.report({ locale: "zh-CN" });
  const value = (await gateway.call({
    pluginId: "acme.tools",
    capabilityId: "env.get",
  })) as { locale: string };
  assert.equal(value.locale, "zh-CN");
  // 订阅：第一帧是当前值，之后只在变化时推
  const events: unknown[] = [];
  const subscription = gateway.onDynamicSubscribe({
    pluginId: "acme.tools",
    capabilityId: "env.onDidChange",
  })((message) => events.push(message));
  assert.deepEqual(events[0], { kind: "event", event: { locale: "zh-CN" } });
  env.report({ locale: "zh-CN" }); // 同值不触发
  env.report({ locale: "en-US" });
  assert.equal(events.length, 2);
  subscription.dispose();
  env.report({ locale: "ja-JP" });
  assert.equal(events.length, 2);
  env.dispose();
  settings.dispose();
  views.dispose();
});

test("能力网关：未知能力与非法入参按错误信封结束订阅", () => {
  const env = createEnvState();
  const settings = createSettingsBackend({
    pluginManagement: {
      listPlugins: async () => ({ plugins: [], diagnostics: [] }),
      configurePlugin: async () => ({}),
    } as never,
    inventoryWorkspacePath: "/tmp",
    logger: nullLogger,
  });
  const views = createExtensionViewRelay({
    connection: () => null,
    staticTable: () => null,
    workbench: createWorkbenchState(),
    logger: nullLogger,
  });
  const gateway = createCapabilityGateway(
    createCapabilityHandlers({ env, settings, views }),
    nullLogger,
    1,
  );
  const events: Array<{ kind: string; code?: string }> = [];
  gateway.onDynamicSubscribe({
    pluginId: "acme.tools",
    capabilityId: "no.such.capability",
  })((message) => events.push(message as never));
  assert.equal(events[0]?.kind, "error");
  assert.equal(events[0]?.code, "not-declared");
  env.dispose();
  settings.dispose();
  views.dispose();
});

test("视图中转：无连接时 prepareView 拒绝；views.open 无监听者时 host-unavailable", async () => {
  const workbench = createWorkbenchState();
  const relay = createExtensionViewRelay({
    connection: () => null,
    staticTable: () => null,
    workbench,
    logger: nullLogger,
  });
  await assert.rejects(
    relay.prepareView({ viewId: "acme.tools/panel", scope: { kind: "app" }, ownerWebContentsId: 1 }),
    (error: { code?: string }) => error.code === "host-unavailable",
  );
  await assert.rejects(
    relay.requestOpen("acme.tools", { viewId: "panel" }),
    (error: { code?: string }) => error.code === "host-unavailable",
  );
  relay.dispose();
  workbench.dispose();
});

test("视图中转：views.open 经打开请求与回执完成；作用域会话不在屏幕上时降级 app", async () => {
  const workbench = createWorkbenchState();
  const relay = createExtensionViewRelay({
    connection: () => null,
    staticTable: () => ({
      rev: 1,
      plugins: [
        {
          pluginId: "acme.tools",
          name: "Acme",
          extension: {
            state: "ok",
            activationEvents: [],
            commands: [],
            views: [{ id: "acme.tools/panel", pluginId: "acme.tools", title: "Panel" }],
          },
          slotItems: [],
          problems: [],
          ignored: [],
        },
      ],
    }),
    workbench,
    logger: nullLogger,
  });
  const requests: Array<{ requestId: string; viewId: string; scope: { kind: string } }> = [];
  relay.onOpenRequests((request) => {
    requests.push(request);
    // Renderer 打开成功后回执
    relay.ackOpen({ requestId: request.requestId, ok: true });
  });
  await relay.requestOpen("acme.tools", {
    viewId: "panel",
    scope: { sessionId: "not-on-screen" },
  });
  assert.equal(requests.length, 1);
  assert.equal(requests[0]!.viewId, "acme.tools/panel");
  assert.equal(requests[0]!.scope.kind, "app");
  relay.dispose();
  workbench.dispose();
});
