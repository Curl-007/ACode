// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: 天花板取代上游的「默认并发」；步进器上界就是 resolveInput 的钳制值。
//
// ============================================================
// 确认窗里可调的两项 run 设置：纯规则
// ============================================================
// spec: apps/acode-cli/specs/workflow-confirmation-settings.md。
//
// 与「配置」弹层是同一份草稿、同一条「改了什么」的判断（workflowRunSettings.ts），差别只在起点与
// 出口：起点读的是**这次调用的入参**（CLI resolveInput 归一化过的值），出口是 Allow 应答的
// `content`，用工具自己的字段名与三态——agent 侧据此只有一套解析。

import {
  readWorkflowMaxConcurrency,
  readWorkflowSubagentModel,
} from "@/ToolCallBlocks/renderers/createWorkflowInput.js";
import {
  workflowRunSettingsChange,
  workflowRunSettingsModelOf,
  type WorkflowRunSettingsDraft,
} from "./workflowRunSettings.js";

/** Allow 应答的 `content`：只含改过的字段；`null` = 回到默认（会话模型 / 本机上限）。 */
export type WorkflowAskSettingsContent = {
  subagent_model?: string | null;
  max_concurrency?: number | null;
};

/**
 * 起点：入参里的值。模型缺席即会话模型；上界缺席即天花板（「没有自己的界」在步进器上就是那个
 * 数），天花板也未知则为 null（步进器留空，敲一个数才算设了界）。
 */
export function initialWorkflowAskSettingsDraft(
  input: unknown,
  ceiling: number | undefined,
): WorkflowRunSettingsDraft {
  return {
    model: workflowRunSettingsModelOf(readWorkflowSubagentModel(input)),
    bound: readWorkflowMaxConcurrency(input) ?? ceiling ?? null,
  };
}

/**
 * 出口：改过的字段 → 应答 content；什么都没改即 undefined（Allow 照旧只带 optionId）。规则全是
 * 弹层的：只改思考档也算改了模型，上界等于天花板发 `null`（低于它是一个真的数）。
 */
export function workflowAskSettingsContent(
  initial: WorkflowRunSettingsDraft,
  draft: WorkflowRunSettingsDraft,
  ceiling: number | undefined,
): WorkflowAskSettingsContent | undefined {
  const change = workflowRunSettingsChange(initial, draft, ceiling);
  if (change === undefined) return undefined;
  return {
    ...(change.subagentModel === undefined ? {} : { subagent_model: change.subagentModel }),
    ...(change.maxConcurrency === undefined ? {} : { max_concurrency: change.maxConcurrency }),
  };
}

/** 哪一行改了（改了的那一行在窗里标记出来）。 */
export function workflowAskSettingsChangedLines(
  initial: WorkflowRunSettingsDraft,
  draft: WorkflowRunSettingsDraft,
  ceiling: number | undefined,
): { model: boolean; bound: boolean } {
  const content = workflowAskSettingsContent(initial, draft, ceiling);
  return {
    model: content?.subagent_model !== undefined,
    bound: content?.max_concurrency !== undefined,
  };
}
