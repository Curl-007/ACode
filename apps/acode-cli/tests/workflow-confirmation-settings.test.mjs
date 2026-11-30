import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { test } from "node:test";

/**
 * 确认窗可调 run 设置（specs/workflow-confirmation-settings.md）的验收测试。分组对齐 spec §4：
 *   B 组——resolveInput 回填：有端口才写 `adjustable_settings`、模型伪造被覆盖、无端口不回填。
 *   A 组——应答应用：数/模型/null/未知键、天花板钳制、目录解析失败、`applied` 只记真正生效的那几项。
 *   E 组——executor 钩子：allow 后落定、没有钩子的工具忽略、钩子失败/抛错/产出非法形状都整次失败。
 *   M 组——v4 应答映射：allow/modify 带 content、deny 不带。
 *   D 组——结果文案：调整句替换旧句、没调整的那一项照旧出现。
 */

const { CreateWorkflowInputSchema } = await import("../packages/contracts/src/tools/create-workflow.ts");
const { createWorkflowToolEntry } = await import(
  "../packages/core/src/tool/handlers/create-workflow.ts"
);
const settings = await import(
  "../packages/core/src/tool/handlers/workflow-settings-adjustment.ts"
);
const { resolveApprovedExecutionInput } = await import(
  "../packages/core/src/tool/executor/permission-approved-input.ts"
);
const { v4AnswerToPermissionResponse } = await import(
  "../packages/bootstrap/src/acode-protocol-v4/interaction-broker.ts"
);

const catalog = {
  listModels: () => [
    { providerId: "p", modelId: "m-a", reasoningLevels: [], current: true },
    { providerId: "p", modelId: "m-b", reasoningLevels: [], current: false },
  ],
};
const ceilingPort = { concurrencyCeiling: () => 8 };

function createContext(extra = {}) {
  return {
    workingDirectory: tmpdir(),
    dynamicWorkflowRunPort: ceilingPort,
    modelCatalogPort: catalog,
    ...extra,
  };
}

// ── B 组：回填 ─────────────────────────────────────────────

test("B1 有 run 端口：resolveInput 回填 adjustable_settings（目录能力 + 本机天花板）", async () => {
  const resolution = await createWorkflowToolEntry.resolveInput(
    { script: "const answer = 1;" },
    createContext(),
  );
  assert.equal(resolution.result, true);
  assert.deepEqual(resolution.input.adjustable_settings, {
    subagent_model: true,
    concurrency_ceiling: 8,
  });
  // 归一化后的入参必须仍过运行时 schema（handler 只认这一种形状）。
  assert.equal(CreateWorkflowInputSchema.safeParse(resolution.input).success, true);
});

test("B2 模型伪造的块被无条件覆盖", async () => {
  const resolution = await createWorkflowToolEntry.resolveInput(
    { script: "const answer = 1;", adjustable_settings: { subagent_model: false } },
    createContext(),
  );
  assert.deepEqual(resolution.input.adjustable_settings, {
    subagent_model: true,
    concurrency_ceiling: 8,
  });
});

test("B3 没有 run 端口就不回填（不会开窗，窗里调什么都无处生效）", async () => {
  const resolution = await createWorkflowToolEntry.resolveInput(
    { script: "const answer = 1;" },
    { workingDirectory: tmpdir() },
  );
  assert.equal(resolution.result, true);
  assert.equal(resolution.input.adjustable_settings, undefined);
});

test("B4 没有模型目录：块里 subagent_model 为 false，仍给天花板", async () => {
  const resolution = await createWorkflowToolEntry.resolveInput(
    { script: "const answer = 1;" },
    createContext({ modelCatalogPort: undefined }),
  );
  assert.deepEqual(resolution.input.adjustable_settings, {
    subagent_model: false,
    concurrency_ceiling: 8,
  });
});

test("B5 AmendWorkflow 的规则：没有脚本的归一化结果（就地调并发）不回填", () => {
  const context = createContext();
  const withScript = settings.withWorkflowAdjustableSettings(
    { result: true, input: { run_id: "r1", script: "x" } },
    context,
    (resolved) => resolved.script !== undefined,
  );
  assert.deepEqual(withScript.input.adjustable_settings, {
    subagent_model: true,
    concurrency_ceiling: 8,
  });
  const retune = settings.withWorkflowAdjustableSettings(
    { result: true, input: { run_id: "r1", max_concurrency: 4 } },
    context,
    (resolved) => resolved.script !== undefined,
  );
  assert.equal(retune.input.adjustable_settings, undefined);
  assert.equal(Object.hasOwn(retune.input, "adjustable_settings"), false);
});

// ── A 组：应答应用 ─────────────────────────────────────────

const applyOptions = { errorCode: 400, schema: CreateWorkflowInputSchema };

test("A1 数写入入参并记入 applied；等于 ceiling 的钳制结果与原值相同则不计", () => {
  const base = { script: "x", max_concurrency: 8 };
  const applied = settings.applyWorkflowSettingsAdjustments(
    base,
    { max_concurrency: 4 },
    createContext(),
    applyOptions,
  );
  assert.equal(applied.result, true);
  assert.equal(applied.input.max_concurrency, 4);
  assert.deepEqual(applied.applied, { max_concurrency: 4 });

  const clamped = settings.applyWorkflowSettingsAdjustments(
    base,
    { max_concurrency: 99 },
    createContext(),
    applyOptions,
  );
  assert.equal(clamped.input.max_concurrency, 8);
  assert.equal(clamped.applied, undefined);
});

test("A2 null 删键并记入 applied", () => {
  const applied = settings.applyWorkflowSettingsAdjustments(
    { script: "x", max_concurrency: 4, subagent_model: "p/m-a" },
    { max_concurrency: null, subagent_model: null },
    createContext(),
    applyOptions,
  );
  assert.equal(applied.result, true);
  assert.equal(Object.hasOwn(applied.input, "max_concurrency"), false);
  assert.equal(Object.hasOwn(applied.input, "subagent_model"), false);
  assert.deepEqual(applied.applied, { max_concurrency: null, subagent_model: null });
});

test("A3 模型名解析成规范形；未知键被忽略而不是整份作废", () => {
  const applied = settings.applyWorkflowSettingsAdjustments(
    { script: "x" },
    { subagent_model: "m-b", max_concurrency: 2, unknown_setting: true },
    createContext(),
    applyOptions,
  );
  assert.equal(applied.result, true);
  assert.equal(applied.input.subagent_model, "p/m-b");
  assert.equal(applied.input.max_concurrency, 2);
  assert.equal(Object.hasOwn(applied.input, "unknown_setting"), false);
});

test("A4 目录里解不出的模型：整次调用失败（什么都不启动）", () => {
  const missing = settings.applyWorkflowSettingsAdjustments(
    { script: "x" },
    { subagent_model: "nope" },
    createContext(),
    applyOptions,
  );
  assert.equal(missing.result, false);
  assert.equal(missing.errorCode, 400);
  assert.match(missing.message, /workflow_subagent_model_unresolved/);

  const noCatalog = settings.applyWorkflowSettingsAdjustments(
    { script: "x" },
    { subagent_model: "p/m-a" },
    createContext({ modelCatalogPort: undefined }),
    applyOptions,
  );
  assert.equal(noCatalog.result, false);
  assert.match(noCatalog.message, /cannot choose a subagent model/);
});

test("A5 不合形状的 content 原样放行（不是一次失败）", () => {
  const applied = settings.applyWorkflowSettingsAdjustments(
    { script: "x" },
    { max_concurrency: "four" },
    createContext(),
    applyOptions,
  );
  assert.equal(applied.result, true);
  assert.equal(applied.input.max_concurrency, undefined);
  assert.equal(applied.applied, undefined);
});

// ── E 组：executor 钩子 ────────────────────────────────────

const toolCall = { id: "tc-1", name: "CreateWorkflow", input: {} };

function approvedRequest(entry, adjustments) {
  return resolveApprovedExecutionInput({
    entry,
    toolCall,
    executionInput: { script: "x" },
    decision: { decision: "allow", adjustments },
    useHookModifiedInput: false,
    hookModifiedInput: undefined,
    adjustmentContext: createContext(),
  });
}

test("E1 allow + 钩子：改动落定并回报 applied", async () => {
  const entry = {
    metadata: { name: "Fake" },
    runtimeInputSchema: CreateWorkflowInputSchema,
    applyInputAdjustments: (input, adjustments) => ({
      result: true,
      input: { ...input, max_concurrency: adjustments.max_concurrency },
      applied: adjustments,
    }),
  };
  const result = await approvedRequest(entry, { max_concurrency: 3 });
  assert.deepEqual(result.input, { script: "x", max_concurrency: 3 });
  assert.deepEqual(result.appliedAdjustments, { max_concurrency: 3 });
});

test("E2 没有钩子的工具收到 adjustments：忽略，入参不变", async () => {
  const result = await approvedRequest(
    { metadata: { name: "NoHook" }, runtimeInputSchema: CreateWorkflowInputSchema },
    { max_concurrency: 3 },
  );
  assert.deepEqual(result.input, { script: "x" });
  assert.equal(result.appliedAdjustments, undefined);
});

test("E3 钩子返回业务失败：整次调用失败，不执行 handler", async () => {
  const entry = {
    metadata: { name: "Fake" },
    runtimeInputSchema: CreateWorkflowInputSchema,
    applyInputAdjustments: () => ({ result: false, errorCode: 7, message: "nope" }),
  };
  const result = await approvedRequest(entry, { max_concurrency: 3 });
  assert.equal("input" in result, false);
  assert.ok(result.result?.error);
});

test("E4 钩子抛错 / 产出过不了运行时 schema：都按工具失败收口", async () => {
  const throwing = {
    metadata: { name: "Fake" },
    runtimeInputSchema: CreateWorkflowInputSchema,
    applyInputAdjustments: () => {
      throw new Error("boom");
    },
  };
  const thrown = await approvedRequest(throwing, { max_concurrency: 3 });
  assert.ok(thrown.result?.error);

  const invalid = {
    metadata: { name: "Fake" },
    runtimeInputSchema: { safeParse: () => ({ success: false }) },
    applyInputAdjustments: () => ({ result: true, input: { script: "x", bad: true } }),
  };
  const rejected = await approvedRequest(invalid, { max_concurrency: 3 });
  assert.ok(rejected.result?.error);
  assert.match(rejected.result.error.message, /runtimeInputSchema/);
});

// ── M 组：v4 应答映射 ─────────────────────────────────────

const permissionOptions = [
  {
    optionId: "allow_once",
    kind: "allow_once",
    name: "Allow",
    response: { decision: "allow", reason: "Allow once" },
  },
  {
    optionId: "allow_session",
    kind: "allow_session",
    name: "Always allow this session",
    response: { decision: "allow", reason: "Allow for this session" },
  },
];

test("M1 allow 应答的 content 原样进入 adjustments", () => {
  const exact = v4AnswerToPermissionResponse(
    { optionId: "allow_once", content: { max_concurrency: 4 } },
    permissionOptions,
    "CreateWorkflow",
  );
  assert.deepEqual(exact.adjustments, { max_concurrency: 4 });

  const session = v4AnswerToPermissionResponse(
    { optionId: "allow_session", content: { subagent_model: null } },
    permissionOptions,
    "CreateWorkflow",
  );
  assert.deepEqual(session.adjustments, { subagent_model: null });
  assert.ok(session.sessionPermissionUpdates?.length);

  const once = v4AnswerToPermissionResponse(
    { optionId: "allowOnce", content: { max_concurrency: 2 } },
    permissionOptions,
    "CreateWorkflow",
  );
  assert.deepEqual(once.adjustments, { max_concurrency: 2 });
});

test("M2 deny 应答带 content 也不挂 adjustments", () => {
  const denied = v4AnswerToPermissionResponse(
    { optionId: "deny", freeText: "no", content: { max_concurrency: 4 } },
    permissionOptions,
    "CreateWorkflow",
  );
  assert.equal(denied.decision, "deny");
  assert.equal(denied.adjustments, undefined);

  const empty = v4AnswerToPermissionResponse(
    { optionId: "allow_once", content: {} },
    permissionOptions,
    "CreateWorkflow",
  );
  assert.equal(empty.adjustments, undefined);
});

// ── D 组：结果文案 ─────────────────────────────────────────

test("D1 调整句替换旧句，未调整的那一项照旧出现", () => {
  const both = settings.describeWorkflowRunSettingsAfterApproval(
    { max_concurrency: 4, subagent_model: "p/m-b" },
    { max_concurrency: 4 },
    8,
  );
  assert.match(both, /Before approving, the user adjusted the settings in the confirmation window/);
  assert.match(both, /at most 4 subagents run at once/);
  assert.doesNotMatch(both, /At most 4 subagents run at once\./);
  assert.match(both, /Subagents run on p\/m-b/);

  const removed = settings.describeWorkflowRunSettingsAfterApproval(
    { subagent_model: null },
    { subagent_model: null, max_concurrency: null },
    8,
  );
  assert.match(removed, /subagents are back on the session model/);
  assert.match(removed, /limit on subagents at once is back to the default/);
  assert.doesNotMatch(removed, /At most/);
});
