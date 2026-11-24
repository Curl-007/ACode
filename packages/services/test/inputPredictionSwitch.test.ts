// Host 侧输入预测总开关（apps/acode-cli/specs/remote-input-prediction.md §4/§9）。
// 来源：测试场景移植自 zai-org/ZCode v4.0.0（Apache-2.0），vitest→node:test 改写，env 品牌归一。
// Modified by ACode: test runner rewritten to node:test; env var assertions renamed to ACODE_ prefix.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  REMOTE_INPUT_PREDICTION_DEFAULT_ENABLED,
  REMOTE_INPUT_PREDICTION_ENV,
  isRemoteInputPredictionEnabled,
} from "../src/acode-agent/inputPredictionSwitch.js";

test("环境变量名品牌归一为 ACODE_ 前缀", () => {
  assert.equal(REMOTE_INPUT_PREDICTION_ENV, "ACODE_REMOTE_INPUT_PREDICTION");
});

test("未设置或为空 → 缺省开启", () => {
  assert.equal(REMOTE_INPUT_PREDICTION_DEFAULT_ENABLED, true);
  assert.equal(isRemoteInputPredictionEnabled({}), true);
  assert.equal(isRemoteInputPredictionEnabled({ [REMOTE_INPUT_PREDICTION_ENV]: "" }), true);
  assert.equal(isRemoteInputPredictionEnabled({ [REMOTE_INPUT_PREDICTION_ENV]: "   " }), true);
});

test('"1" 开启（含首尾空白）；"0" 与其它任何值关闭', () => {
  assert.equal(isRemoteInputPredictionEnabled({ [REMOTE_INPUT_PREDICTION_ENV]: "1" }), true);
  assert.equal(isRemoteInputPredictionEnabled({ [REMOTE_INPUT_PREDICTION_ENV]: " 1 " }), true);
  assert.equal(isRemoteInputPredictionEnabled({ [REMOTE_INPUT_PREDICTION_ENV]: "0" }), false);
  assert.equal(isRemoteInputPredictionEnabled({ [REMOTE_INPUT_PREDICTION_ENV]: "true" }), false);
  assert.equal(isRemoteInputPredictionEnabled({ [REMOTE_INPUT_PREDICTION_ENV]: "yes" }), false);
});