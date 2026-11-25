// B1-d 剩余批：workbench 三能力（上游 v4 §3.4/§7.1/§18.1 H2）。
// 覆盖：visibleSessions 读 Renderer 报告、订阅首帧是整份列表且只在列表变化时推、
// startDraft 无窗口时 host-unavailable 与回执闭环。
import { test } from "node:test";
import assert from "node:assert/strict";
import { createCapabilityGateway, createCapabilityHandlers } from "../src/extensions/capabilityGateway.js";
import { createEnvState } from "../src/extensions/envState.js";
import { createSettingsBackend } from "../src/extensions/settingsBackend.js";
import { createExtensionViewRelay } from "../src/extensions/viewRelay.js";
import { createWorkbenchState } from "../src/extensions/workbenchState.js";
import { createExtensionDraftRelay } from "../src/extensions/draftRelay.js";
import { createContextPump } from "../src/extensions/contextPump.js";
import { createGenerationPump } from "../src/extensions/generationPump.js";
import { createModelsBackend } from "../src/extensions/modelsBackend.js";
import { createSessionCapabilityHandlers } from "../src/extensions/capabilitySessions.js";

const nullLogger = { info() {}, warn() {}, error() {}, debug() {} };
const workspace = { workspacePath: "/w", workspaceIdentity: "id:1" };

function setup() {
  const workbench = createWorkbenchState();
  const drafts = createExtensionDraftRelay({ logger: nullLogger });
  const views = createExtensionViewRelay({
    connection: () => null,
    staticTable: () => null,
    workbench,
    logger: nullLogger,
  });
  const handlers = createCapabilityHandlers({
    workbench,
    env: createEnvState(),
    settings: createSettingsBackend({
      pluginManagement: {
        listPlugins: async () => ({ plugins: [], diagnostics: [] }),
        configurePlugin: async () => ({}),
      } as never,
      inventoryWorkspacePath: "/tmp",
      logger: nullLogger,
    }),
    views,
    context: createContextPump({
      agent: {} as never,
      workbench,
      logger: nullLogger,
    }),
    generation: createGenerationPump({
      agent: {} as never,
      workbench,
      logger: nullLogger,
    }),
    models: createModelsBackend({ modelSelection: undefined, logger: nullLogger }),
    sessions: createSessionCapabilityHandlers({ sessions: {} as never }),
    drafts,
  });
  return {
    workbench,
    drafts,
    views,
    gateway: createCapabilityGateway(handlers, nullLogger, 1),
    dispose() {
      drafts.dispose();
      views.dispose();
      workbench.dispose();
    },
  };
}

test("workbench.visibleSessions：读 Renderer 报告，不含草稿所选模型", async () => {
  const { workbench, gateway, dispose } = setup();
  assert.deepEqual(await gateway.call({ pluginId: "acme", capabilityId: "workbench.visibleSessions" }), []);
  workbench.report({
    sessions: [
      { sessionId: "s1", workspace, isDraft: true, focused: true, draftModel: { model: "m" } as never },
    ],
  });
  assert.deepEqual(await gateway.call({ pluginId: "acme", capabilityId: "workbench.visibleSessions" }), [
    { sessionId: "s1", workspace, isDraft: true, focused: true },
  ]);
  dispose();
});

test("workbench.onDidChange：首帧整份列表；草稿换模型不算列表变化", () => {
  const { workbench, gateway, dispose } = setup();
  workbench.report({ sessions: [{ sessionId: "s1", workspace, isDraft: false, focused: true }] });
  const events: unknown[] = [];
  const subscription = gateway.onDynamicSubscribe({
    pluginId: "acme",
    capabilityId: "workbench.onDidChange",
  })((message) => events.push(message));
  assert.deepEqual(events[0], {
    kind: "event",
    event: { sessions: [{ sessionId: "s1", workspace, isDraft: false, focused: true }] },
  });
  // 草稿换模型：扩展可见列表不变，不推。
  workbench.report({
    sessions: [
      { sessionId: "s1", workspace, isDraft: false, focused: true },
      { sessionId: "d1", workspace, isDraft: true, focused: false, draftModel: { model: "a" } as never },
    ],
  });
  assert.equal(events.length, 2, "新增草稿会改列表，推一帧");
  workbench.report({
    sessions: [
      { sessionId: "s1", workspace, isDraft: false, focused: true },
      { sessionId: "d1", workspace, isDraft: true, focused: false, draftModel: { model: "b" } as never },
    ],
  });
  assert.equal(events.length, 2, "只换草稿模型不推");
  subscription.dispose();
  dispose();
});

test("workbench.startDraft：没有窗口监听时 host-unavailable", async () => {
  const { gateway, dispose } = setup();
  await assert.rejects(
    gateway.call({ pluginId: "acme", capabilityId: "workbench.startDraft", input: { text: "hi" } }),
    (error: { code?: string }) => error.code === "host-unavailable",
  );
  dispose();
});

test("workbench.startDraft：请求经视图门面事件到达 Renderer，回执解析调用", async () => {
  const { drafts, gateway, dispose } = setup();
  const requests: Array<{ requestId: string; pluginId: string; text: string }> = [];
  const subscription = drafts.onRequests((request) => {
    requests.push(request);
    drafts.ack({ requestId: request.requestId, ok: true });
  });
  assert.equal(
    await gateway.call({ pluginId: "acme", capabilityId: "workbench.startDraft", input: { text: "hi" } }),
    undefined,
  );
  assert.equal(requests.length, 1);
  assert.equal(requests[0]!.pluginId, "acme");
  assert.equal(requests[0]!.text, "hi");
  subscription.dispose();
  dispose();
});

test("workbench.startDraft：空白文字被 schema 拒绝，不发请求", async () => {
  const { drafts, gateway, dispose } = setup();
  let fired = 0;
  const subscription = drafts.onRequests(() => {
    fired += 1;
  });
  await assert.rejects(
    gateway.call({ pluginId: "acme", capabilityId: "workbench.startDraft", input: { text: "  " } }),
    (error: { code?: string }) => error.code === "invalid-input",
  );
  assert.equal(fired, 0);
  subscription.dispose();
  dispose();
});
