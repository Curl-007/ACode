// Modified by ACode: ported from zai-org/ZCode v4.0.0 with local modifications.
// run 详情侧板「保存为工作流 / 再次运行」（spec: packages/ui/specs/workflow-run-save.md）。
//
// 三层断言：状态门槛（纯函数）、保存成功后的 entry 派生（纯函数）、以及两处
// 接线的源码事实（挂载点与「再次运行」走父会话的 startSavedWorkflow）。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import type {
  V4SavedWorkflowMeta,
  V4WorkflowsSaveResult,
  WorkflowRunState,
} from "@acode/shared/acode-protocol-v4";
import {
  canSaveWorkflowRun,
  savedWorkflowEntryFromRunSave,
  shouldMountWorkflowRunSaveBar,
} from "../src/project-workflow/workflowRunSaveView.js";
import zhCN from "../src/i18n/locales/zh-CN.js";
import enUS from "../src/i18n/locales/en-US.js";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const pane = read("../src/app-shell/WorkflowRunSidePane.tsx");
const bar = read("../src/project-workflow/WorkflowRunSaveBar.tsx");
const controller = read("../src/project-workflow/useWorkflowRunSave.ts");

function run(overrides: Partial<WorkflowRunState>): WorkflowRunState {
  return {
    runId: "run_1",
    status: "completed",
    actors: [],
    nodes: [],
    usage: {},
    ...overrides,
  } as unknown as WorkflowRunState;
}

test("挂载门槛：终态与投影缺席挂，进行中不挂", () => {
  assert.equal(shouldMountWorkflowRunSaveBar(undefined), true);
  assert.equal(shouldMountWorkflowRunSaveBar(run({ status: "completed" })), true);
  assert.equal(shouldMountWorkflowRunSaveBar(run({ status: "errored" })), true);
  assert.equal(shouldMountWorkflowRunSaveBar(run({ status: "stopped", stopReason: "user" })), true);
  assert.equal(shouldMountWorkflowRunSaveBar(run({ status: "running" })), false);
  assert.equal(shouldMountWorkflowRunSaveBar(run({ status: "pending" })), false);
});

test("被修订替代的 run 不挂：要保存的是后继那一份", () => {
  assert.equal(
    shouldMountWorkflowRunSaveBar(run({ status: "stopped", stopReason: "superseded" })),
    false,
  );
});

test("保存动词只对跑完的 run 摆；跑死的 run 只有芯片", () => {
  assert.equal(canSaveWorkflowRun(run({ status: "completed" })), true);
  for (const status of ["running", "pending", "errored", "stopped"] as const) {
    assert.equal(canSaveWorkflowRun(run({ status })), false, status);
  }
  assert.equal(canSaveWorkflowRun(undefined), false);
});

test("保存成功后的 entry 不重查，字段逐字来自结果与入参", () => {
  const result = {
    ok: true,
    name: "release-notes",
    scope: "project",
    path: "/repo/.acode/workflows/release-notes.dwf.ts",
    overwritten: false,
  } as const satisfies V4WorkflowsSaveResult;
  const meta: V4SavedWorkflowMeta = { description: "写发布说明" };
  const entry = savedWorkflowEntryFromRunSave(result, meta);
  assert.deepEqual(entry, {
    name: "release-notes",
    description: "写发布说明",
    scope: "project",
    path: "/repo/.acode/workflows/release-notes.dwf.ts",
  });
  // 可选键缺席时不落 `undefined` 键（strict schema 会整帧拒绝）。
  assert.equal(Object.hasOwn(entry, "whenToUse"), false);
  assert.equal(Object.hasOwn(entry, "args"), false);
});

test("保存条挂在状态头之后，并由 canSave 门控", () => {
  const header = pane.indexOf("<WorkflowRunStatusHeader");
  const mount = pane.indexOf("<WorkflowRunSaveBar");
  assert.ok(header >= 0 && mount > header, "保存条应在状态头之后");
  assert.match(pane, /canSave=\{canSaveWorkflowRun\(run\)\}/u);
  assert.match(pane, /shouldMountWorkflowRunSaveBar\(run\)/u);
  // 没有已保存定义、又不是跑完的 run：整条缺席。
  assert.match(bar, /controller\.entry === undefined && !canSave/u);
});

test("再次运行发进父会话的 startSavedWorkflow，不另起空会话", () => {
  assert.match(controller, /type: "startSavedWorkflow"/u);
  assert.match(controller, /sessionId: parentSessionId/u);
  // 上游的「另建空会话再导航」路径不适用：这里不引入启动器的新会话编排。
  assert.doesNotMatch(controller, /createSession/u);
  // 实参用这次 run 跑过的那一份；空对象不带 args 键（与中枢启动同一口径）。
  assert.match(controller, /args: runArgs/u);
});

test("i18n：20 个 workflow.runSave.* 键两种语言齐全，且没有 ICU plural", () => {
  const ids = [
    "workflow.runSave.save",
    "workflow.runSave.savedAs",
    "workflow.runSave.relaunch",
    "workflow.runSave.nameLabel",
    "workflow.runSave.namePlaceholder",
    "workflow.runSave.descriptionLabel",
    "workflow.runSave.descriptionPlaceholder",
    "workflow.runSave.scopeLabel",
    "workflow.runSave.scope.project",
    "workflow.runSave.scope.global",
    "workflow.runSave.cancel",
    "workflow.runSave.submit",
    "workflow.runSave.overwrite",
    "workflow.runSave.error.invalid_name",
    "workflow.runSave.error.run_not_found",
    "workflow.runSave.error.script_missing",
    "workflow.runSave.error.target_exists",
    "workflow.runSave.error.compile_failed",
    "workflow.runSave.error.write_error",
    "workflow.runSave.error.generic",
  ] as const;
  for (const id of ids) {
    assert.equal(typeof zhCN[id], "string", `zh-CN 缺 ${id}`);
    assert.equal(typeof enUS[id], "string", `en-US 缺 ${id}`);
    // ACode 的 formatMessage 不做 ICU：plural 写进去会原样出现在界面上。
    assert.doesNotMatch(zhCN[id], /plural/u, id);
    assert.doesNotMatch(enUS[id], /plural/u, id);
  }
});
