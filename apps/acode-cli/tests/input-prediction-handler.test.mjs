// v4/conversation/inputPrediction 的 CLI 处理器（apps/acode-cli/specs/remote-input-prediction.md §9）。
// 来源：测试场景移植自 zai-org/ZCode v4.0.0（Apache-2.0），vitest→node:test 改写，
// 品牌归一 zcode→acode；server 分发用例沿 m2-4-inbound-interaction.test.mjs 的最小真 server 约定。
// Modified by ACode: test runner rewritten to node:test; brand identifiers renamed; server fixture adapted.
import assert from "node:assert/strict";
import { test } from "node:test";

const { ConversationInputPredictionHandler, collectInputPredictionTurns } = await import(
  "../packages/bootstrap/src/acode-protocol-v4/input-prediction-handler.ts"
);
const { ACodeProtocolAgentServer } = await import(
  "../packages/bootstrap/src/acode-protocol-v4/server.ts"
);
const { V4_METHODS } = await import("../../../packages/shared/src/acode-protocol-v4/transport.ts");

const SHOW_RESPONSE = '{"candidates":[{"text":"提交代码","confidence":0.9}]}';

function material(callModel) {
  return {
    turns: [
      { userText: "修 lint", assistantText: "好了" },
      { userText: "跑单测", assistantText: "通过" },
    ],
    callModel,
  };
}

function deferred() {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

/** 轮询等待条件成立（替代 vitest waitFor；上限 2s 防挂死）。 */
async function waitFor(condition) {
  const deadline = Date.now() + 2_000;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error("waitFor timeout");
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

test("返回 show 并回显 requestId；同 (session, revision, draft) 命中缓存不再调模型", async () => {
  let calls = 0;
  const callModel = async () => {
    calls += 1;
    return { text: SHOW_RESPONSE };
  };
  const handler = new ConversationInputPredictionHandler({
    loadSession: async () => material(callModel),
  });
  assert.deepEqual(await handler.handle({ sessionId: "s", revision: 1, requestId: "a" }), {
    decision: "show",
    candidates: [{ text: "提交代码", confidence: 0.9 }],
    topConfidence: 0.9,
    requestId: "a",
  });
  const second = await handler.handle({ sessionId: "s", revision: 1, requestId: "b" });
  assert.equal(second.decision, "show");
  assert.equal(second.requestId, "b");
  // 纯空白草稿与无草稿同键。
  await handler.handle({ sessionId: "s", revision: 1, draft: "  " });
  assert.equal(calls, 1);
  await handler.handle({ sessionId: "s", revision: 2 });
  assert.equal(calls, 2);
});

test("同会话新请求中止旧请求，旧请求回 cancelled", async () => {
  const first = deferred();
  let firstSignal;
  let calls = 0;
  const callModel = async (_messages, options) => {
    calls += 1;
    if (!firstSignal) {
      firstSignal = options.abortSignal;
      return first.promise;
    }
    return { text: SHOW_RESPONSE };
  };
  const handler = new ConversationInputPredictionHandler({
    loadSession: async () => material(callModel),
  });
  const stale = handler.handle({ sessionId: "s", revision: 1, draft: "提", requestId: "old" });
  await waitFor(() => calls >= 1);
  const fresh = handler.handle({ sessionId: "s", revision: 1, draft: "提交", requestId: "new" });
  assert.deepEqual(await stale, {
    decision: "cancelled",
    candidates: [],
    topConfidence: 0,
    requestId: "old",
  });
  assert.equal(firstSignal?.aborted, true);
  const freshResult = await fresh;
  assert.equal(freshResult.decision, "show");
  assert.equal(freshResult.requestId, "new");
});

test("不同会话互不中止", async () => {
  const pending = deferred();
  const handler = new ConversationInputPredictionHandler({
    loadSession: async (sessionId) =>
      material(sessionId === "a" ? () => pending.promise : async () => ({ text: SHOW_RESPONSE })),
  });
  const a = handler.handle({ sessionId: "a", revision: 1 });
  const b = await handler.handle({ sessionId: "b", revision: 1 });
  assert.equal(b.decision, "show");
  pending.resolve({ text: SHOW_RESPONSE });
  assert.equal((await a).decision, "show");
});

test("会话不在内存或轮数不够 → suppress_no_context，不调模型", async () => {
  let calls = 0;
  const callModel = async () => {
    calls += 1;
    return { text: SHOW_RESPONSE };
  };
  const missing = new ConversationInputPredictionHandler({ loadSession: async () => null });
  assert.equal(
    (await missing.handle({ sessionId: "s", revision: 0 })).decision,
    "suppress_no_context",
  );
  const short = new ConversationInputPredictionHandler({
    loadSession: async () => ({ turns: [{ userText: "hi", assistantText: null }], callModel }),
  });
  assert.equal(
    (await short.handle({ sessionId: "s", revision: 0 })).decision,
    "suppress_no_context",
  );
  assert.equal(calls, 0);
  // 草稿模式 1 轮就够。
  assert.equal(
    (await short.handle({ sessionId: "s", revision: 0, draft: "帮我" })).decision,
    "show",
  );
});

test("无模型、模型失败、超时、读会话失败 → unavailable；日志不含草稿内容；unavailable 不缓存", async () => {
  const warnings = [];
  const logger = { warn: (...args) => warnings.push(args) };
  const noModel = new ConversationInputPredictionHandler({
    loadSession: async () => material(null),
  });
  assert.equal(
    (await noModel.handle({ sessionId: "s", revision: 0 })).decision,
    "unavailable",
  );

  let failingCalls = 0;
  const failing = async () => {
    failingCalls += 1;
    throw new Error("provider down");
  };
  const failed = new ConversationInputPredictionHandler({
    loadSession: async () => material(failing),
    logger,
  });
  assert.equal(
    (await failed.handle({ sessionId: "s", revision: 0, draft: "机密草稿" })).decision,
    "unavailable",
  );
  await failed.handle({ sessionId: "s", revision: 0, draft: "机密草稿" });
  assert.equal(failingCalls, 2);
  assert.ok(!JSON.stringify(warnings).includes("机密草稿"));

  const slow = new ConversationInputPredictionHandler({
    loadSession: async () => material(() => new Promise(() => undefined)),
    timeoutMs: 10,
  });
  assert.equal((await slow.handle({ sessionId: "s", revision: 0 })).decision, "unavailable");

  const broken = new ConversationInputPredictionHandler({
    loadSession: async () => {
      throw new Error("store gone");
    },
    logger,
  });
  assert.equal((await broken.handle({ sessionId: "s", revision: 0 })).decision, "unavailable");
});

test("模型输出无法解析 → suppress_below_threshold", async () => {
  const handler = new ConversationInputPredictionHandler({
    loadSession: async () => material(async () => ({ text: "抱歉，我不能" })),
  });
  const result = await handler.handle({ sessionId: "s", revision: 0 });
  assert.equal(result.decision, "suppress_below_threshold");
  assert.deepEqual(result.candidates, []);
});

test("非法参数直接抛错（strict schema）", async () => {
  const handler = new ConversationInputPredictionHandler({ loadSession: async () => null });
  await assert.rejects(handler.handle({ sessionId: "s" }));
  await assert.rejects(handler.handle({ sessionId: "s", revision: 0, extra: 1 }));
});

test("dispose 中止全部进行中的预测", async () => {
  let started = false;
  const handler = new ConversationInputPredictionHandler({
    loadSession: async () =>
      material(() => {
        started = true;
        return new Promise(() => undefined);
      }),
  });
  const pending = handler.handle({ sessionId: "s", revision: 0, requestId: "r" });
  await waitFor(() => started);
  handler.dispose(new Error("disconnected"));
  const result = await pending;
  assert.equal(result.decision, "cancelled");
  assert.equal(result.requestId, "r");
});

function message(id, role, text, extra = {}) {
  return {
    info: { id, sessionID: "s", role, ...extra },
    parts: [{ id: `${id}-p`, type: "text", text }],
  };
}

test("真实用户输入配对到下一条真实用户输入前最后一条非空助手文本；合成消息不算轮次", () => {
  const turns = collectInputPredictionTurns([
    message("u1", "user", "修 lint"),
    message("a1", "assistant", "先看看"),
    message("a2", "assistant", "已修复"),
    message("a3", "assistant", ""),
    message("u2", "user", "系统注入", { synthetic: true }),
    message("u3", "user", "跑单测"),
    message("u4", "user", "   "),
  ]);
  assert.deepEqual(turns, [
    { userText: "修 lint", assistantText: "已修复" },
    { userText: "跑单测", assistantText: null },
  ]);
});

test("隐藏提醒行写在 prompt 与回答之间时，仍取到这一轮最后的回答", () => {
  const hidden = (id, source) =>
    message(id, "user", `<system-reminder>${source}</system-reminder>`, {
      synthetic: true,
      semantics: { kind: "system_reminder", source, uiVisibility: "hidden" },
    });
  const turns = collectInputPredictionTurns([
    message("u1", "user", "修 lint"),
    hidden("r1", "hook_context"),
    hidden("r2", "date"),
    message("a1", "assistant", "先看看"),
    hidden("r3", "hook_context"),
    message("a2", "assistant", "已修复"),
    message("u2", "user", "跑单测"),
  ]);
  assert.deepEqual(turns, [
    { userText: "修 lint", assistantText: "已修复" },
    { userText: "跑单测", assistantText: null },
  ]);
});

test("server 分发：会话不在本进程时回 suppress_no_context 并回显 requestId；非法参数回协议错误", async () => {
  const server = new ACodeProtocolAgentServer({
    createACodeApp: async () => {
      throw new Error("不应为预测创建 app");
    },
    env: {},
  });
  const result = await server.handleMessage({
    jsonrpc: "2.0",
    id: 1,
    method: V4_METHODS.conversationInputPrediction,
    params: { sessionId: "missing", revision: 0, requestId: "r" },
  });
  assert.equal(result.id, 1);
  assert.deepEqual(result.result, {
    decision: "suppress_no_context",
    candidates: [],
    topConfidence: 0,
    requestId: "r",
  });
  const invalid = await server.handleMessage({
    jsonrpc: "2.0",
    id: 2,
    method: V4_METHODS.conversationInputPrediction,
    params: { sessionId: "missing" },
  });
  assert.ok(invalid && "error" in invalid);
});