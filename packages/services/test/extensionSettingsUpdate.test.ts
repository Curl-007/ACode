// B1-d 剩余批：settings.update（§18.1 H1）。插件只能写自己的 user 层设置；
// 键必须在 userConfig 里，值类型要匹配选项类型；写失败报 internal 且不带值。
import { test } from "node:test";
import assert from "node:assert/strict";
import { createSettingsBackend } from "../src/extensions/settingsBackend.js";

const nullLogger = { info() {}, warn() {}, error() {}, debug() {} };

const userConfig = {
  endpoint: { type: "string" as const, default: "https://example.test" },
  retries: { type: "number" as const, default: 3 },
  verbose: { type: "boolean" as const, default: false },
  token: { type: "string" as const, sensitive: true },
};

function backend(options: { failConfigure?: boolean } = {}) {
  const calls: Array<Record<string, unknown>> = [];
  const backendInstance = createSettingsBackend({
    pluginManagement: {
      listPlugins: async () => ({
        plugins: [{ id: "acme", name: "Acme", userConfig, configuredOptions: {} }],
        diagnostics: [],
      }),
      configurePlugin: async (params: unknown) => {
        calls.push(params as Record<string, unknown>);
        if (options.failConfigure) throw new Error("disk full");
        return {};
      },
    } as never,
    inventoryWorkspacePath: "/w",
    logger: nullLogger,
  });
  return { backend: backendInstance, calls };
}

test("合法键与值类型写 user 层，并带上 clear 列表", async () => {
  const { backend: settings, calls } = backend();
  await settings.update("acme", { values: { retries: 5, verbose: true }, clear: ["endpoint"] });
  assert.deepEqual(calls, [
    {
      workspacePath: "/w",
      pluginId: "acme",
      options: { retries: 5, verbose: true },
      clearOptionKeys: ["endpoint"],
      scope: "user",
    },
  ]);
  // 没有 clear 时不带该字段。
  await settings.update("acme", { values: { endpoint: "https://x.test" } });
  assert.equal("clearOptionKeys" in calls[1]!, false);
});

test("userConfig 外的键拒绝，报错只列键名不带值", async () => {
  const { backend: settings, calls } = backend();
  await assert.rejects(settings.update("acme", { values: { nope: "secret-value" } }), (error) => {
    const message = (error as Error).message;
    assert.match(message, /not in this plugin's userConfig: nope/);
    assert.doesNotMatch(message, /secret-value/);
    return true;
  });
  assert.equal(calls.length, 0);
});

test("值类型与选项类型不符时拒绝", async () => {
  const { backend: settings, calls } = backend();
  await assert.rejects(
    settings.update("acme", { values: { retries: "5" as never, verbose: "yes" as never } }),
    /value type does not match userConfig: retries, verbose/,
  );
  assert.equal(calls.length, 0);
});

test("写失败报 internal，且只给插件 id", async () => {
  const { backend: settings } = backend({ failConfigure: true });
  await assert.rejects(settings.update("acme", { values: { retries: 1 } }), (error) => {
    assert.equal((error as { code?: string }).code, "internal");
    assert.match((error as Error).message, /settings could not be saved: acme/);
    return true;
  });
});

test("插件不在清单里时报 internal", async () => {
  const { backend: settings } = backend();
  await assert.rejects(settings.update("ghost", { values: { retries: 1 } }), /plugin is not installed/);
});
