// 确认窗可调 run 设置（spec: packages/ui/specs/workflow-confirmation-settings.md）。
//
// 两层断言：草稿/应答 content 的纯规则（起点、只发改过的键、null = 回到默认），以及四处接线的
// 源码事实（块挂载、Allow 才带 content、v4 命令转发、两个文案键）。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { readWorkflowAdjustableSettings } from "../src/ToolCallBlocks/renderers/createWorkflowInput.js";
import {
  initialWorkflowAskSettingsDraft,
  workflowAskSettingsChangedLines,
  workflowAskSettingsContent,
} from "../src/components/workflow-timeline/workflowAskSettings.js";
import zhCN from "../src/i18n/locales/zh-CN.js";
import enUS from "../src/i18n/locales/en-US.js";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const block = read("../src/WorkflowPermissionBlock.tsx");
const section = read("../src/components/workflow-timeline/WorkflowAskSettingsSection.tsx");
const dialog = read("../src/PermissionDialog.tsx");
const interaction = read("../src/v4/PermissionInteractionDialog.tsx");

test("回填块：形状对才认，缺席/畸形即 undefined（旧 agent 只读显示）", () => {
  assert.deepEqual(
    readWorkflowAdjustableSettings({
      adjustable_settings: { subagent_model: true, concurrency_ceiling: 8 },
    }),
    { subagentModel: true, concurrencyCeiling: 8 },
  );
  assert.deepEqual(
    readWorkflowAdjustableSettings({ adjustable_settings: { subagent_model: false } }),
    { subagentModel: false },
  );
  assert.equal(readWorkflowAdjustableSettings({ script: "x" }), undefined);
  assert.equal(
    readWorkflowAdjustableSettings({ adjustable_settings: { concurrency_ceiling: 8 } }),
    undefined,
  );
});

test("起点：入参里的值；上界缺席停在天花板上，天花板未知才留空", () => {
  const withValues = initialWorkflowAskSettingsDraft(
    { subagent_model: "p/m-b", max_concurrency: 3 },
    8,
  );
  assert.deepEqual(withValues.model, { kind: "model", providerId: "p", modelId: "m-b" });
  assert.equal(withValues.bound, 3);

  const defaults = initialWorkflowAskSettingsDraft({}, 8);
  assert.deepEqual(defaults.model, { kind: "session" });
  assert.equal(defaults.bound, 8);

  const unknownCeiling = initialWorkflowAskSettingsDraft({}, undefined);
  assert.equal(unknownCeiling.bound, null);
});

test("出口：只发改过的键；上界回到天花板发 null，模型回到会话发 null", () => {
  const initial = initialWorkflowAskSettingsDraft({ max_concurrency: 4 }, 8);

  assert.deepEqual(workflowAskSettingsContent(initial, { ...initial, bound: 2 }, 8), {
    max_concurrency: 2,
  });
  assert.deepEqual(workflowAskSettingsContent(initial, { ...initial, bound: 8 }, 8), {
    max_concurrency: null,
  });
  assert.equal(workflowAskSettingsContent(initial, initial, 8), undefined);

  const sessionInitial = initialWorkflowAskSettingsDraft({}, 8);
  const picked = {
    ...sessionInitial,
    model: { kind: "model" as const, providerId: "p", modelId: "m-b" },
  };
  assert.deepEqual(workflowAskSettingsContent(sessionInitial, picked, 8), {
    subagent_model: "p/m-b",
  });
  assert.deepEqual(workflowAskSettingsContent(picked, sessionInitial, 8), {
    subagent_model: null,
  });

  // 只改思考档也算改了模型（与「配置」弹层同一条规则）。
  const withLevel = {
    ...picked,
    model: { ...picked.model, level: "high" },
  };
  assert.deepEqual(workflowAskSettingsContent(picked, withLevel, 8), {
    subagent_model: "p/m-b$high",
  });
});

test("changed 两行：只看应答里有没有那个键", () => {
  const initial = initialWorkflowAskSettingsDraft({ max_concurrency: 4 }, 8);
  assert.deepEqual(workflowAskSettingsChangedLines(initial, initial, 8), {
    model: false,
    bound: false,
  });
  assert.deepEqual(workflowAskSettingsChangedLines(initial, { ...initial, bound: 2 }, 8), {
    model: false,
    bound: true,
  });
});

test("接线：块在场才画设置小节，旧 agent 保留只读的两行", () => {
  assert.match(block, /const adjustable = readWorkflowAdjustableSettings\(request\.raw\);/u);
  assert.match(block, /<WorkflowAskSettingsSection[\s\S]{0,200}key=\{request\.requestId\}/u);
  assert.match(block, /adjustable === undefined \?/u);
  // 没有回填块时仍是那两条只读事实。
  assert.match(block, /data-testid="workflow-permission-max-concurrency"/u);
  assert.match(block, /data-testid="workflow-permission-subagent-model"/u);
  // 草稿经 onContentChange 交给弹窗；模型不可用经 onBlockedChange 上报。
  assert.match(section, /onContentChange\?\.\(workflowAskSettingsContent\(initial, next, ceiling\)\)/u);
  assert.match(section, /onBlockedChange\?\.\(blocked\)/u);
});

test("接线：Allow 才带 content，拒绝/Refine 不带；模型不可用时放行项置灰", () => {
  assert.match(dialog, /const content = allowOption \? workflowSettingsContent : undefined;/u);
  assert.match(dialog, /if \(allowOption && workflowSettingsBlocked\) return;/u);
  assert.match(
    dialog,
    /onRespond\(request\.requestId, option, trimmedFeedback \|\| undefined, content\)/u,
  );
  assert.match(dialog, /onSettingsChange=\{setWorkflowSettingsContent\}/u);
  assert.match(dialog, /disabled=\{settingsBlocked\}/u);
  assert.match(interaction, /\.\.\.\(content \? \{ content \} : \{\}\)/u);
});

test("i18n：确认窗设置小节的标题与恢复按钮两种语言齐全", () => {
  for (const id of [
    "chat.permission.workflow.settings.title",
    "chat.permission.workflow.settings.reset",
  ] as const) {
    assert.equal(typeof zhCN[id], "string", `zh-CN 缺 ${id}`);
    assert.equal(typeof enUS[id], "string", `en-US 缺 ${id}`);
  }
});
