// 从一次 run 出发的两个 v4 方法（上游 v4.0.0 `saved-workflows-run.ts` 同形）：
//   v4/workflows/forRun —— 这次 run 对应哪个已保存工作流（+ 它跑过的实参）
//   v4/workflows/save   —— 把这次 run 跑过的脚本存成定义
//
// 与 workflows.ts（中枢六法）同域、同目录，拆文件只为守住 400 行门。
//
// 为什么保存**只收 runId 不收脚本**：要写下去的正文是这次 run 实际执行的那一份，它在 dwf
// journal 的 `RunRecord.scriptText` 里；修订过的 run 该存结算它的那一份，而工具行入参被快照
// 裁成预览的老对话里调用方手上根本没有完整脚本。
import { z } from "zod";
import { acodeWorkspaceRefSchema } from "../acode-session-types.js";
import {
  v4SavedWorkflowEntrySchema,
  v4SavedWorkflowMetaSchema,
  v4SavedWorkflowScopeSchema,
} from "./workflows.js";

const nonEmptyString = z.string().trim().min(1);

/** 候选上界：弹层里只摆得下开头几条，超出由核心按最早保存的优先截断。 */
export const V4_WORKFLOWS_FOR_RUN_MAX_CANDIDATES = 8;

// ── v4/workflows/forRun ──
export const v4WorkflowsForRunCandidateSchema = z
  .object({
    name: nonEmptyString,
    /** 缺省不定向：项目档 first-wins（与中枢之外所有按名查找同规）。 */
    scope: v4SavedWorkflowScopeSchema.optional(),
  })
  .strict();
export type V4WorkflowsForRunCandidate = z.infer<typeof v4WorkflowsForRunCandidateSchema>;

export const v4WorkflowsForRunParamsSchema = z
  .object({
    workspace: acodeWorkspaceRefSchema,
    runId: nonEmptyString,
    /** 对话里 SaveWorkflow 认领过这次 run 的候选；这里的名字仍要重新解析一遍才算数。 */
    candidates: z
      .array(v4WorkflowsForRunCandidateSchema)
      .max(V4_WORKFLOWS_FOR_RUN_MAX_CANDIDATES)
      .optional(),
  })
  .strict();
export type V4WorkflowsForRunParams = z.infer<typeof v4WorkflowsForRunParamsSchema>;

/** 命中理由：对话说的 / run 跑的脚本逐字节相同 / run 叫的名字相同。 */
export const v4WorkflowsForRunMatchSchema = z.enum(["candidate", "script", "name"]);
export type V4WorkflowsForRunMatch = z.infer<typeof v4WorkflowsForRunMatchSchema>;

export const v4WorkflowsForRunResultSchema = z
  .object({
    /** 缺席即「这次 run 还没有对应的已保存工作流」。 */
    entry: v4SavedWorkflowEntrySchema.optional(),
    match: v4WorkflowsForRunMatchSchema.optional(),
    /** 这次 run 跑过的实参；服务「再次运行」的实参窗预填。run 记录查不到时缺席。 */
    runArgs: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();
export type V4WorkflowsForRunResult = z.infer<typeof v4WorkflowsForRunResultSchema>;

// ── v4/workflows/save ──
export const v4WorkflowsSaveParamsSchema = z
  .object({
    workspace: acodeWorkspaceRefSchema,
    runId: nonEmptyString,
    name: nonEmptyString,
    meta: v4SavedWorkflowMetaSchema,
    scope: v4SavedWorkflowScopeSchema.optional(),
    /** 覆盖是用户的决定，不是一次保存的副作用：缺省 false 时同名即拒绝。 */
    overwrite: z.boolean().optional(),
  })
  .strict();
export type V4WorkflowsSaveParams = z.infer<typeof v4WorkflowsSaveParamsSchema>;

/**
 * 失败原因闭集。`run_not_found` / `script_missing` 是 ACode 侧新增的两条——
 * 上游没有 dwf journal 之外的 run 来源，而本仓 `RunRecord.scriptText` 只在
 * workflow-live-run 之后落库，更早的记录没有可保存的脚本原文。
 */
export const v4WorkflowsSaveFailureReasonSchema = z.enum([
  "invalid_name",
  "run_not_found",
  "script_missing",
  "target_exists",
  "compile_failed",
  "write_error",
]);
export type V4WorkflowsSaveFailureReason = z.infer<typeof v4WorkflowsSaveFailureReasonSchema>;

export const v4WorkflowsSaveResultSchema = z.union([
  z
    .object({
      ok: z.literal(true),
      name: nonEmptyString,
      scope: v4SavedWorkflowScopeSchema,
      path: nonEmptyString,
      /** 写的那一刻重新判定的覆盖事实，不回抄入参。 */
      overwritten: z.boolean(),
      /** 另一档已有同名定义时的遮蔽事实（确认窗展示用）。 */
      shadowing: z.enum(["hides_global", "hidden_by_project"]).optional(),
    })
    .strict(),
  z
    .object({
      ok: z.literal(false),
      reason: v4WorkflowsSaveFailureReasonSchema,
      path: z.string().optional(),
      /** compile_failed 的诊断摘要 / write_error 的错误文本；有界截断。 */
      detail: z.string().optional(),
    })
    .strict(),
]);
export type V4WorkflowsSaveResult = z.infer<typeof v4WorkflowsSaveResultSchema>;
