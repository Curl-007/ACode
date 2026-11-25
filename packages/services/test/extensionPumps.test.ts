// B1-c Host client + contextPump + generationPump 单测（上游 v4）。
import { test } from "node:test";
import assert from "node:assert/strict";
import { createContextCompositionClient } from "../src/acode-agent/contextCompositionClient.js";
import { createContextPump } from "../src/extensions/contextPump.js";
import { createGenerationPump } from "../src/extensions/generationPump.js";
import { createModelsBackend } from "../src/extensions/modelsBackend.js";
import { createWorkbenchState } from "../src/extensions/workbenchState.js";
import { V4_NOTIFICATIONS } from "@acode/shared/acode-protocol-v4";

const nullLogger = { info() {}, warn() {}, error() {}, debug() {} };

test("Host client：无运行时回 null；旧 CLI method-not-found 回 null；通知按工作区路由", async () => {
  const requests: unknown[] = [];
  const client = createContextCompositionClient({
    getExistingClient: () => ({
      request: async (method: string) => {
        requests.push(method);
        const error = new Error("method not found") as Error & { code: number };
        error.code = -32601;
        throw error;
      },
    }) as never,
    resolveWorkspaceKey: (target) => target.workspacePath,
    logger: nullLogger,
  });
  // 旧 CLI：null
  const composition = await client.getContextComposition({
    workspacePath: "/repo",
    sessionId: "s1",
  });
  assert.equal(composition, null);
  assert.equal(requests.length, 1);
  // 通知路由
  const events: unknown[] = [];
  client.onDidChange({ workspacePath: "/repo" })((event) => events.push(event));
  const handled = client.handleNotification(
    { workspacePath: "/repo" },
    {
      method: V4_NOTIFICATIONS.conversationContextCompositionChanged,
      params: { sessionId: "s1", revision: 3 },
    },
  );
  assert.equal(handled, true);
  assert.deepEqual(events, [{ sessionId: "s1", revision: 3 }]);
  assert.equal(client.handleNotification({ workspacePath: "/repo" }, { method: "other" }), false);
  // 无运行时：existing-only，不发请求
  const empty = createContextCompositionClient({
    getExistingClient: () => undefined,
    resolveWorkspaceKey: (target) => target.workspacePath,
    logger: nullLogger,
  });
  assert.equal(await empty.getContextComposition({ workspacePath: "/repo", sessionId: "s1" }), null);
  client.dispose();
  empty.dispose();
});

test("contextPump：会话不在报告里回 null；草稿带模型查询并补变更通知", async () => {
  const workbench = createWorkbenchState();
  const queries: Array<{ modelSelection?: unknown; sessionId: string }> = [];
  const agent = {
    getContextComposition: async (params: { sessionId: string; modelSelection?: unknown }) => {
      queries.push(params);
      return null;
    },
    onDynamicContextCompositionChanged: () => () => ({ dispose() {} }),
  };
  const pump = createContextPump({ agent: agent as never, workbench, logger: nullLogger });
  // 不在报告里：null，不查询
  assert.equal(await pump.get("missing"), null);
  assert.equal(queries.length, 0);
  // 草稿：带所选模型
  workbench.report({
    sessions: [
      {
        sessionId: "draft-1",
        workspace: { workspacePath: "/repo" },
        isDraft: true,
        focused: true,
        draftModel: { providerId: "p", modelId: "m" },
      },
    ],
  });
  await pump.get("draft-1");
  assert.equal(queries.length, 1);
  assert.deepEqual(queries[0]!.modelSelection, { providerId: "p", modelId: "m" });
  // 草稿换模型：补一条变更通知（沿用最近修订号）
  const changes: unknown[] = [];
  pump.onDidChange((change) => changes.push(change));
  workbench.report({
    sessions: [
      {
        sessionId: "draft-1",
        workspace: { workspacePath: "/repo" },
        isDraft: true,
        focused: true,
        draftModel: { providerId: "p", modelId: "m2" },
      },
    ],
  });
  assert.deepEqual(changes, [{ sessionId: "draft-1", revision: 0 }]);
  pump.dispose();
  workbench.dispose();
});

test("generationPump：流式估算 500ms 节流 + usage.delta×完成事件出准确值", () => {
  const workbench = createWorkbenchState();
  const listeners: Array<(fact: unknown) => void> = [];
  const agent = {
    onDynamicConversationTelemetryFact: () => (listener: (fact: unknown) => void) => {
      listeners.push(listener);
      return { dispose() {} };
    },
  };
  let now = 0;
  const pump = createGenerationPump({
    agent: agent as never,
    workbench,
    logger: nullLogger,
    now: () => now,
  });
  const metrics: Array<{ phase: string; outputTokensPerSecond: number; outputTokens?: number }> = [];
  // 报告一个工作区内的会话：pump 按报告订阅该工作区的 CLI 通知。
  workbench.report({
    sessions: [
      { sessionId: "s1", workspace: { workspacePath: "/repo" }, isDraft: false, focused: true },
    ],
  });
  // 有订阅才开始聚合
  pump.onDidGenerate((metric) => metrics.push(metric));
  assert.equal(listeners.length, 1);
  const base = { sessionId: "s1", occurredAt: 0, querySource: "main_turn" };
  const fire = (fact: unknown) => listeners.forEach((l) => l(fact));
  fire({
    ...base,
    kind: "model.request.status",
    requestId: "r1",
    status: "model_request_started",
    providerId: "p",
    modelId: "m",
    transport: "http",
    attempt: 0,
    maxAttempts: 1,
  });
  // 首 chunk 只记时间（elapsed=0 没有速率）；第二 chunk 在 1000ms，距首 chunk 900ms。
  fire({ ...base, kind: "stream.chunk", channel: "text", chunkLength: 300, firstChunk: true, occurredAt: 100 });
  now = 1000;
  fire({ ...base, kind: "stream.chunk", channel: "text", chunkLength: 300, firstChunk: false, occurredAt: 1000 });
  assert.equal(metrics.length, 1);
  assert.equal(metrics[0]!.phase, "streaming");
  assert.ok(Math.abs(metrics[0]!.outputTokensPerSecond - (600 / 3 / 900) * 1000) < 0.01);
  // 节流：500ms 内不推
  now = 1100;
  fire({ ...base, kind: "stream.chunk", channel: "text", chunkLength: 300, firstChunk: false, occurredAt: 1100 });
  assert.equal(metrics.length, 1);
  // 完成事件 durationMs=2000；首字延迟 = 100-0 = 100 → 生成 1900ms
  fire({
    ...base,
    kind: "model.request.status",
    requestId: "r1",
    status: "model_request_completed",
    providerId: "p",
    modelId: "m",
    transport: "http",
    attempt: 0,
    maxAttempts: 1,
    durationMs: 2000,
  });
  // usage.delta 配对后出准确值：100 tokens / 1900ms ≈ 52.63 tps
  fire({
    ...base,
    kind: "usage.delta",
    requestId: "r1",
    inputTokens: 10,
    outputTokens: 100,
    totalTokens: 110,
    reasoningTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
  });
  const final = metrics.find((m) => m.phase === "final");
  assert.ok(final);
  assert.equal(final.outputTokens, 100);
  assert.ok(Math.abs(final.outputTokensPerSecond - (100 / 1.9)) < 0.01);
  pump.dispose();
  workbench.dispose();
});

test("modelsBackend：无选择服务时报 unavailable；有视图时展开模型", async () => {
  const missing = createModelsBackend({ modelSelection: undefined, logger: nullLogger });
  await assert.rejects(missing.list(), /unavailable/);
  const backend = createModelsBackend({
    modelSelection: {
      getView: async () => ({
        revision: 1,
        providers: [
          {
            providerId: "p1",
            providerName: "Provider One",
            models: [{ modelId: "m1" }, { modelId: "m2" }],
          },
          { providerId: "p2", models: [{ modelId: "m3" }] },
        ],
      }),
    } as never,
    logger: nullLogger,
  });
  const models = await backend.list();
  assert.equal(models.length, 3);
  assert.deepEqual(models[0], {
    id: "p1/m1",
    providerId: "p1",
    modelId: "m1",
    label: "m1",
    providerName: "Provider One",
  });
  assert.equal(models[2]!.providerName, "p2");
});
