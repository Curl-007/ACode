// 输入预测 v4 线格式（apps/acode-cli/specs/remote-input-prediction.md §3/§9）。
// strict 拒多余字段、候选单行/非空白/长度界、requestId 回显、能力位线兼容。
// 本文件为 ACode 自撰测试（上游无对应文件），场景依据移植 spec；随 remote-input-prediction
// 台账条目登记（Apache-2.0 衍生材料的一部分）。
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  emptyInputPredictionResult,
  v4ConversationInputPredictionParamsSchema,
  v4ConversationInputPredictionResultSchema,
} from "../src/acode-protocol-v4/input-prediction/contract.js";
import { hostCapabilitiesSchema } from "../src/acode-protocol-v4/transport.js";

test("params：strict 拒多余字段；draft/requestId 长度界", () => {
  assert.equal(
    v4ConversationInputPredictionParamsSchema.safeParse({ sessionId: "s", revision: 0 }).success,
    true,
  );
  assert.equal(
    v4ConversationInputPredictionParamsSchema.safeParse({ sessionId: "s", revision: 0, extra: 1 })
      .success,
    false,
  );
  assert.equal(
    v4ConversationInputPredictionParamsSchema.safeParse({ sessionId: "s", revision: -1 }).success,
    false,
  );
  assert.equal(
    v4ConversationInputPredictionParamsSchema.safeParse({
      sessionId: "s",
      revision: 0,
      draft: "x".repeat(4_001),
    }).success,
    false,
  );
});

test("result：候选单行、非纯空白、≤40；confidence 0..1；最多 3 个", () => {
  const ok = { decision: "show", candidates: [{ text: " tests", confidence: 0.9 }], topConfidence: 0.9 };
  assert.equal(v4ConversationInputPredictionResultSchema.safeParse(ok).success, true);
  for (const text of ["line\nbreak", "   ", "x".repeat(41), ""]) {
    assert.equal(
      v4ConversationInputPredictionResultSchema.safeParse({
        ...ok,
        candidates: [{ text, confidence: 0.9 }],
      }).success,
      false,
      `text=${JSON.stringify(text)}`,
    );
  }
  assert.equal(
    v4ConversationInputPredictionResultSchema.safeParse({
      ...ok,
      candidates: [{ text: "a", confidence: 1.1 }],
    }).success,
    false,
  );
  assert.equal(
    v4ConversationInputPredictionResultSchema.safeParse({
      ...ok,
      candidates: Array.from({ length: 4 }, () => ({ text: "a", confidence: 0.9 })),
    }).success,
    false,
  );
});

test("emptyInputPredictionResult：非 show 决策统一构造，requestId 带了才回", () => {
  assert.deepEqual(emptyInputPredictionResult("unavailable"), {
    decision: "unavailable",
    candidates: [],
    topConfidence: 0,
  });
  assert.deepEqual(emptyInputPredictionResult("cancelled", "r-1"), {
    decision: "cancelled",
    candidates: [],
    topConfidence: 0,
    requestId: "r-1",
  });
});

test("能力位线兼容：缺席合法（老 Host），true/false 均可解析", () => {
  const base = {
    nativeDialogs: true,
    localTerminal: true,
    binaryFrames: false,
    compression: "none",
  };
  assert.equal(hostCapabilitiesSchema.safeParse(base).success, true);
  assert.equal(hostCapabilitiesSchema.safeParse({ ...base, inputPrediction: true }).success, true);
  assert.equal(hostCapabilitiesSchema.safeParse({ ...base, inputPrediction: false }).success, true);
});