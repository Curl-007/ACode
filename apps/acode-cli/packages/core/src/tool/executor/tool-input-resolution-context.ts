// ============================================================
// 入参归一化的上下文构造（resolveInput 与 applyInputAdjustments 共用）
// ============================================================
//
// 两处必须拿到同一份事实：确认窗里的调整发生在 resolveInput 之后（spec
// apps/acode-cli/specs/workflow-confirmation-settings.md），如果目录/run 端口在这里缺席、
// 在那里在场，用户改的模型就会失败在一个 resolveInput 根本看不到的路径上。
// 单一构造点也防止两个钩子各自长出「再补一个 deps 字段」的旁路。

import type { ToolInputResolutionContext } from "../types.js";
import type { ToolExecutorDeps } from "./types.js";

export function resolveToolInputResolutionContext(
  deps: ToolExecutorDeps,
): ToolInputResolutionContext {
  const workingDirectory = deps.getWorkingDirectory?.();
  return {
    ...(workingDirectory === undefined ? {} : { workingDirectory }),
    runtimeTaskRegistry: deps.runtimeTaskRegistry,
    ...(deps.dynamicWorkflowRunPort === undefined
      ? {}
      : { dynamicWorkflowRunPort: deps.dynamicWorkflowRunPort }),
    ...(deps.modelCatalogPort === undefined ? {} : { modelCatalogPort: deps.modelCatalogPort }),
    sessionId: deps.sessionId,
    ...(deps.hasLoadedSkill === undefined ? {} : { hasLoadedSkill: deps.hasLoadedSkill }),
  };
}
