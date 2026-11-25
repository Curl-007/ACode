// A2b state/query 单测（上游 v4，spec: extension-host-port.md §10 B1-c）。
// 覆盖：记录→查询 request 相、作废→预演相、usage 对象身份配对、修订监听通知。
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  recordRequestContextComposition,
  recordRequestContextCompositionUsage,
  subscribeContextCompositionChanged,
  supersedeContextComposition,
  recordedRequestComposition,
} from "../src/runtime/context-composition/state.js";
import { buildContextCompositionMeasurement } from "../src/runtime/context-composition/query.js";

const breakdown = {
  categories: [
    {
      id: "messages" as const,
      chars: 300,
      tokens: 100,
      items: [{ name: "user", chars: 300, tokens: 100, count: 3 }],
    },
  ],
};

const model = {
  providerId: "p",
  modelId: "m",
  properties: { contextWindow: 1000 },
} as never;

function fakeRuntime() {
  return {
    now: () => new Date(1000),
    logger: undefined,
    rootTraceContext: {},
  } as never;
}

test("state：记录后查询为 request 相；usage 只认同一次分解（对象身份）", () => {
  const runtime = fakeRuntime();
  const changes: string[] = [];
  subscribeContextCompositionChanged.call(runtime, ({ reason }) => changes.push(reason));
  recordRequestContextComposition(runtime, { model, breakdown });
  assert.equal(recordedRequestComposition(runtime)?.superseded, false);
  assert.deepEqual(changes, ["request"]);
  // 不同 breakdown 对象的 usage 不挂上
  recordRequestContextCompositionUsage(runtime, { ...breakdown }, { outputTokens: 10 } as never);
  assert.equal(recordedRequestComposition(runtime)?.providerInputTokens, undefined);
  // 同一对象：挂上并通知
  recordRequestContextCompositionUsage(runtime, breakdown, {
    inputTokens: 120,
    outputTokens: 30,
  } as never);
  assert.equal(recordedRequestComposition(runtime)?.providerInputTokens, 120);
  assert.deepEqual(changes, ["request", "request_usage"]);
});

test("state：compact/tools/context_prefix 作废后查询应预演；监听器异常不阻断", () => {
  const runtime = fakeRuntime();
  const changes: string[] = [];
  subscribeContextCompositionChanged.call(runtime, () => {
    throw new Error("listener boom");
  });
  subscribeContextCompositionChanged.call(runtime, ({ reason }) => changes.push(reason));
  recordRequestContextComposition(runtime, { model, breakdown });
  supersedeContextComposition(runtime, "compact");
  assert.equal(recordedRequestComposition(runtime)?.superseded, true);
  assert.deepEqual(changes, ["request", "compact"]);
  // 作废后再记录新请求：superseded 复位
  recordRequestContextComposition(runtime, { model, breakdown });
  assert.equal(recordedRequestComposition(runtime)?.superseded, false);
});

test("query：request 相带 provider 值与 freeTokens；draft-preview 相不带 provider 值", () => {
  const request = buildContextCompositionMeasurement({
    phase: "request",
    measuredAt: 1000,
    model: { providerId: "p", modelId: "m", contextWindow: 1000 },
    breakdown,
    providerInputTokens: 120,
    providerContextTokens: 150,
  });
  assert.equal(request.estimatedTokens, 100);
  assert.equal(request.freeTokens, 900);
  assert.equal(request.providerInputTokens, 120);
  assert.equal(request.providerContextTokens, 150);
  assert.equal(request.categories[0]!.id, "messages");
  const preview = buildContextCompositionMeasurement({
    phase: "draft-preview",
    measuredAt: 1000,
    model: { providerId: "p", modelId: "m", contextWindow: null },
    breakdown,
    providerInputTokens: 120,
  });
  assert.equal(preview.providerInputTokens, undefined);
  assert.equal(preview.freeTokens, null);
});
