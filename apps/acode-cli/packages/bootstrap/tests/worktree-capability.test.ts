// v4 capability 闭集（上游 v4 A1，specs/managed-worktree-port.md §6.7）：
// worktreeCwd 进闭集且 CLI 声明支持；未知键 strict 拒绝。
import assert from "node:assert/strict";
import { test } from "node:test";
import { V4_CAPABILITY_KEYS } from "@acode/shared/acode-protocol-v4";
import { queryV4Capability } from "../src/acode-protocol-v4/capabilities.js";

test("worktreeCwd / independentPlanState 均声明支持，回声携带原键", () => {
  for (const capability of [
    V4_CAPABILITY_KEYS.worktreeCwd,
    V4_CAPABILITY_KEYS.independentPlanState,
  ]) {
    const result = queryV4Capability({ capability });
    assert.equal(result.capability, capability);
    assert.equal(result.supported, true);
  }
});

test("未知/拼错键 strict 拒绝（闭集不扩）", () => {
  assert.throws(() => queryV4Capability({ capability: "worktreeCwd2" }));
  assert.throws(() => queryV4Capability({ capability: "worktreeCwd", extra: true }));
  assert.throws(() => queryV4Capability({}));
});