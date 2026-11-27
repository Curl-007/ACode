// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: 从上游 WorkflowRunSaveControls / WorkflowRunPaneSaveSlots 的判定逻辑抽出
// 纯函数（无 React、无别名依赖），便于 node:test 直测。
//
// run 详情侧板「保存 / 再次运行」条的判定与派生（纯函数，可穷举单测）。
//
// 为什么只有终态才摆这条：它是**完成**卡的能力——要保存的是这次 run 跑完（或跑死）的
// 那一份脚本；run 还在跑时保存没有意义，而且「已保存 / 再次运行」会在同一条 run 上
// 出现两个都在动的按钮。
//
// spec: packages/ui/specs/workflow-run-save.md
import type {
  V4SavedWorkflowEntry,
  V4SavedWorkflowMeta,
  V4WorkflowsSaveResult,
  WorkflowRunState,
} from "@acode/shared/acode-protocol-v4";

/**
 * 这条 run 的详情页该不该挂保存条。
 *
 * - 投影缺席（被 8-run 上限淘汰 / 冷启动尚未投影）时**照挂**：run 记录可能仍在 journal 里，
 *   是否已有对应定义由 `v4/workflows/forRun` 回答；`canSaveWorkflowRun` 此时为 false，
 *   条上最多只剩「已保存」芯片。
 * - 被修订替代（`superseded`）的 run 不挂：要保存的是取代它的那一份，后继 run 的详情页上有。
 */
export function shouldMountWorkflowRunSaveBar(run: WorkflowRunState | undefined): boolean {
  if (run === undefined) return true;
  if (run.stopReason === "superseded") return false;
  return run.status === "completed" || run.status === "errored" || run.status === "stopped";
}

/**
 * 「保存」动词的灰度门：**只有跑完的 run** 才摆。
 *
 * 与上游 `canSave: run?.status === "completed"` 同一条论证：「保存」说的是「这次跑完的东西
 * 值得留下」，跑死（errored / stopped）的 run 没有这个结论可下。芯片不受此门影响——
 * 它说的是磁盘上有没有那份文件。
 */
export function canSaveWorkflowRun(run: WorkflowRunState | undefined): boolean {
  return run?.status === "completed";
}

/**
 * 保存成功后立刻摆上去的那一份 entry。
 *
 * 不重查 `forRun`：写成功的结果里已经有 name / scope / path，重查只会多一次往返，
 * 还会让刚翻成「已保存」的卡面闪回「未保存」。
 */
export function savedWorkflowEntryFromRunSave(
  result: Extract<V4WorkflowsSaveResult, { ok: true }>,
  meta: V4SavedWorkflowMeta,
): V4SavedWorkflowEntry {
  return {
    name: result.name,
    description: meta.description,
    ...(meta.whenToUse === undefined ? {} : { whenToUse: meta.whenToUse }),
    ...(meta.args === undefined ? {} : { args: meta.args }),
    scope: result.scope,
    path: result.path,
  };
}
