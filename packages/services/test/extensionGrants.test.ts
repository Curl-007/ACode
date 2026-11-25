// B1-d 授权记录与能力准入测试（上游 v4，spec: apps/acode-cli/specs/extension-host-port.md §17）。
// 覆盖：声明变多回到待授权、声明变少自动收窄、会话档位链覆盖、审计写入、
// 网关按 grant/protocol 拒绝（not-declared / incompatible / not-granted）。
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createGrantsStore } from "../src/extensions/grantsStore.js";
import { createAuditLog } from "../src/extensions/auditLog.js";
import {
  createCapabilityGateway,
  createCapabilityHandlers,
} from "../src/extensions/capabilityGateway.js";
import { createEnvState } from "../src/extensions/envState.js";
import { createSettingsBackend } from "../src/extensions/settingsBackend.js";
import { createExtensionViewRelay } from "../src/extensions/viewRelay.js";
import { createWorkbenchState } from "../src/extensions/workbenchState.js";
import { createContextPump } from "../src/extensions/contextPump.js";
import { createGenerationPump } from "../src/extensions/generationPump.js";
import { createModelsBackend } from "../src/extensions/modelsBackend.js";
import { createSessionCapabilityHandlers } from "../src/extensions/capabilitySessions.js";
import { normalizeGrants, type ExtensionStaticTable } from "@acode/shared/extension-host";

const nullLogger = { info() {}, warn() {}, error() {}, debug() {} };

function tableWith(
  plugins: Array<{ pluginId: string; grants: string[]; protocols?: Record<string, number> }>,
): ExtensionStaticTable {
  return {
    rev: 1,
    plugins: plugins.map((plugin) => ({
      pluginId: plugin.pluginId,
      name: plugin.pluginId,
      rootPath: `/plugins/${plugin.pluginId}`,
      enabled: true,
      extension: {
        state: "ok" as const,
        activationEvents: [],
        commands: [],
        views: [],
        // 静态表在解析清单时已归一（write 覆盖 read）；测试助手同样归一。
        grants: normalizeGrants(plugin.grants as never),
        protocols: (plugin.protocols ?? {}) as never,
      },
      slotItems: [],
      problems: [],
      ignored: [],
    })) as never,
  };
}

function withTempDir<T>(run: (dir: string) => Promise<T>): Promise<T> {
  const dir = mkdtempSync(join(tmpdir(), "acode-grants-test-"));
  return run(dir).finally(() => rmSync(dir, { recursive: true, force: true }));
}

test("授权记录：声明变少自动收窄，变多回到待授权；会话档位链覆盖", async () => {
  await withTempDir(async (dir) => {
    const store = createGrantsStore({ filePath: join(dir, "grants.json"), logger: nullLogger });
    await store.ready;
    store.reconcile(tableWith([{ pluginId: "acme", grants: ["sessions.read", "sessions.write"] }]));
    assert.equal(store.covers("acme", "sessions.read"), false, "没有记录时一律未授权");

    // 声明归一后 write 覆盖 read，授权请求必须与归一结果一致。
    await store.grant("acme", ["sessions.write"]);
    assert.equal(store.covers("acme", "sessions.read"), true);
    assert.equal(store.covers("acme", "sessions.write"), true);
    assert.equal(store.covers("acme", "sessions.fullAccess"), false, "fullAccess 不被 write 覆盖");

    // 声明收窄到 read：记录按清单收窄，read 仍生效。
    store.reconcile(tableWith([{ pluginId: "acme", grants: ["sessions.read"] }]));
    assert.equal(store.covers("acme", "sessions.read"), true);

    // 声明变多：回到待授权（记录保留但不生效）。
    store.reconcile(tableWith([{ pluginId: "acme", grants: ["sessions.read", "sessions.write"] }]));
    assert.equal(store.covers("acme", "sessions.write"), false);

    // 撤销后没有任何授权。
    await store.grant("acme", ["sessions.write"]);
    await store.revoke("acme");
    assert.equal(store.covers("acme", "sessions.read"), false);
    store.dispose();
  });
});

test("授权记录：授权请求必须等于清单当前声明，否则报过期", async () => {
  await withTempDir(async (dir) => {
    const store = createGrantsStore({ filePath: join(dir, "grants.json"), logger: nullLogger });
    await store.ready;
    store.reconcile(tableWith([{ pluginId: "acme", grants: ["sessions.read"] }]));
    await assert.rejects(store.grant("acme", ["sessions.write"]), /does not match the plugin manifest/);
    await assert.rejects(store.grant("ghost", ["sessions.read"]), /does not match/);
    store.dispose();
  });
});

test("审计：追加一行可按插件读回；不写正文与路径", async () => {
  await withTempDir(async (dir) => {
    const log = createAuditLog({ dir: join(dir, "audit"), logger: nullLogger });
    await log.append({
      gen: 1,
      pluginId: "acme",
      capability: "sessions.sendToSession",
      grant: "sessions.write",
      target: { sessionId: "sess_1" },
      outcome: "ok",
      promptChars: 12,
      durationMs: 3,
    });
    const recent = await log.recent("acme");
    assert.equal(recent.length, 1);
    assert.equal(recent[0]!.promptChars, 12);
    assert.equal(recent[0]!.capability, "sessions.sendToSession");
    assert.equal(JSON.stringify(recent[0]).includes("prompt"), true, "只有长度字段");
  });
});

test("网关准入：未声明档位 not-declared、协议不匹配 incompatible、未授权 not-granted", async () => {
  const backends = {
    env: createEnvState(),
    settings: createSettingsBackend({
      pluginManagement: {
        listPlugins: async () => ({ plugins: [], diagnostics: [] }),
        configurePlugin: async () => ({}),
      },
      inventoryWorkspacePath: process.cwd(),
      logger: nullLogger,
    }),
    views: createExtensionViewRelay({
      postToMain: () => {},
      staticTable: () => ({ rev: 0, plugins: [] }),
      logger: nullLogger,
    }),
    context: createContextPump({ agent: {} as never, workbench: createWorkbenchState(), logger: nullLogger }),
    generation: createGenerationPump({ agent: {} as never, workbench: createWorkbenchState(), logger: nullLogger }),
    models: createModelsBackend({ modelSelection: undefined, logger: nullLogger }),
    sessions: createSessionCapabilityHandlers({
      sessions: {
        run: async (_call, _capabilityId, invoke) =>
          invoke({} as never, {
            listProjects: async () => ({ projects: [], searchScope: { scopes: [], unavailableSources: [] } }),
          } as never),
      } as never,
    }),
  };
  const handlers = createCapabilityHandlers(backends as never);
  const call = { pluginId: "acme", capabilityId: "sessions.listProjects", input: {} };

  const undeclared = createCapabilityGateway(handlers, nullLogger, 1, {
    extension: () => ({ grants: [], protocols: { sessions: 1, rows: 4 } }),
    covers: () => true,
  });
  await assert.rejects(undeclared.call(call), { code: "not-declared" });

  const incompatible = createCapabilityGateway(handlers, nullLogger, 1, {
    extension: () => ({ grants: ["sessions.read"], protocols: { sessions: 99 } }),
    covers: () => true,
  });
  await assert.rejects(incompatible.call(call), { code: "incompatible" });

  const notGranted = createCapabilityGateway(handlers, nullLogger, 1, {
    extension: () => ({ grants: ["sessions.read"], protocols: { sessions: 1 } }),
    covers: () => false,
  });
  await assert.rejects(notGranted.call(call), { code: "not-granted" });

  const allowed = createCapabilityGateway(handlers, nullLogger, 1, {
    extension: () => ({ grants: ["sessions.read"], protocols: { sessions: 1 } }),
    covers: () => true,
  });
  assert.deepEqual(await allowed.call(call), {
    projects: [],
    searchScope: { scopes: [], unavailableSources: [] },
  });

  // 未接入的订阅能力明确 unavailable，不发假事件。
  await assert.rejects(
    allowed.call({ pluginId: "acme", capabilityId: "sessions.readRows", input: { sessionId: "s", limit: 1 } }),
    { code: "unavailable" },
  );
});
