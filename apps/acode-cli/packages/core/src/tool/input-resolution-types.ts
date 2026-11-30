// ============================================================
// 入参归一化 / 确认窗设置调整的窄类型
// ============================================================
//
// 从 types.ts 拆出：`applyInputAdjustments`（spec apps/acode-cli/specs/workflow-confirmation-settings.md）
// 与 `resolveInput` 共用同一个上下文与失败形状，两者放在一起才不会漂成两套解析。
// types.ts 继续 re-export 本文件的类型，既有导入面不变。

import type { DynamicWorkflowRunPort, ModelCatalogPort } from "@acode/contracts";
import type { RuntimeTaskRegistry } from "../runtime-task/contract.js";

export interface ToolHandlerFailure {
  result: false;
  errorCode: number;
  message: string;
}

/**
 * {@link ToolEntry.resolveInput} 的上下文。窄到只有解析真正需要的东西——工作目录是「项目内
 * 的东西住在哪」的唯一入口，再多给就会把一个归一化钩子变成第二个执行入口。
 */
export interface ToolInputResolutionContext {
  workingDirectory?: string;
  runtimeTaskRegistry?: RuntimeTaskRegistry;
  /**
   * workflow run 端口与本会话 id：AmendWorkflow 用它们把 `run_id` 解析成「前驱是不是本会话的、
   * 还在不在跑」的事实块。仍然只读——
   * 归一化钩子不因此变成第二个执行入口。
   */
  dynamicWorkflowRunPort?: DynamicWorkflowRunPort;
  /**
   * 模型目录端口：CreateWorkflow / AmendWorkflow 用它把 `subagent_model` 解析成规范形，解不出来
   * 在确认窗**之前**就作为业务失败退回。
   * 同步、只读，与 `dynamicWorkflowRunPort` 同一条理由待在这里。缺席时给了字段即被拒——
   * 不静默放行一个宿主解不了的字符串。
   */
  modelCatalogPort?: ModelCatalogPort;
  sessionId?: string;
  /**
   * 「这个会话此刻加载着某个技能吗」的探针（handlers/workflow-skill-gate.ts）。由 runtime 用
   * provider 可见历史回答（agent/loaded-skills.ts），所以 compaction 之后答案随历史一起变回
   * 否。缺席 = 本会话没有 Skill 工具或调用方不参与，门不生效。
   */
  hasLoadedSkill?: (skillName: string) => boolean;
}

export type ToolInputResolutionResult = { result: true; input: unknown } | ToolHandlerFailure;

/**
 * {@link ToolEntry.applyInputAdjustments} 的结果。`applied` 只收**真正改了**的键（含 `null` =
 * 回到默认），handler 据此向模型说明用户改过什么——不改写时不重复说一句话。
 */
export type ToolInputAdjustmentResult =
  | { result: true; input: unknown; applied?: Readonly<Record<string, unknown>> }
  | ToolHandlerFailure;
