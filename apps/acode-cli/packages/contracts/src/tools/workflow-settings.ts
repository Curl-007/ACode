// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: `concurrency_ceiling` 装的是本机天花板（上游装「默认并发」；ACode 的
// DynamicWorkflowRunPort 没有默认并发这一层，钳制语义与 resolveInput 同源）；没有
// `model_bindings`（ACode 的脚本没有「按名点模型」这一层）。
//
// ============================================================
// 确认窗里可调的两项 run 设置（CreateWorkflow / AmendWorkflow 共用）
// ============================================================
//
// spec: apps/acode-cli/specs/workflow-confirmation-settings.md。
//
// 两个 schema，一去一回：
//   - WorkflowAdjustableSettingsSchema：resolveInput 回填进入参的事实，告诉确认窗
//     「这个 agent 会应用你在窗里改的值」以及本机天花板。
//   - WorkflowSettingsAdjustmentSchema：用户按 Allow 时应答 `content` 里带回来的改动。
//
// 回填块走**入参通道**而不是 display：display 的字段集是冻结的，多一个键会让严格解析它的
// 客户端把整块连图一起丢掉；入参通道对每个客户端版本都没有 schema。

import { z } from "zod";

/** 规范形 `providerId/modelId[$level]` 的长度上限（与模型入参同族的宽松程度）。 */
const WORKFLOW_SETTINGS_MAX_MODEL_CHARS = 512;

/**
 * `resolveInput` 回填的「确认窗可调」事实。与 `script_line_offset`、`AmendWorkflow.predecessor`
 * 同一个姿态：解析结果而不是可填的参数，模型的 JSON schema 不列它，模型硬填会被无条件覆盖。
 */
export const WorkflowAdjustableSettingsSchema = z
  .object({
    /** 宿主有模型目录、能解析确认窗里选的模型。false 时窗里只让调上界，模型那一行是一句话。 */
    subagent_model: z.boolean(),
    /**
     * 并发上界的天花板（`DynamicWorkflowRunPort.concurrencyCeiling?.()`）；端口说不出来时缺席。
     * 确认窗的步进器拿它当上界，与 resolveInput 的钳制同源——窗里显示的就是将要生效的值。
     */
    concurrency_ceiling: z.number().int().positive().optional(),
  })
  .strict();

export type WorkflowAdjustableSettings = z.infer<typeof WorkflowAdjustableSettingsSchema>;

/**
 * 用户在确认窗里改过的设置，即 Allow 应答的 `content`。用工具自己的字段名与三态：省略 = 没改，
 * `null` = 回到默认（会话模型 / 默认并发），值 = 设定——与 `AmendWorkflow` 模型面的三态逐字同规，
 * 所以 agent 侧只有一套解析。
 *
 * 刻意**不** strict：应答来自客户端，工具只取认得的两个键、丢掉其余，而不是因为一个它不认识的
 * 键就把用户的两项改动一起作废。
 */
export const WorkflowSettingsAdjustmentSchema = z.object({
  subagent_model: z
    .string()
    .trim()
    .min(1)
    .max(WORKFLOW_SETTINGS_MAX_MODEL_CHARS)
    .nullable()
    .optional(),
  max_concurrency: z.number().int().positive().nullable().optional(),
});

export type WorkflowSettingsAdjustment = z.infer<typeof WorkflowSettingsAdjustmentSchema>;

/** 解析一份应答 `content`：认得的键组成的改动；不合形状或一个键都没有即 `undefined`。 */
export function parseWorkflowSettingsAdjustment(
  content: unknown,
): WorkflowSettingsAdjustment | undefined {
  const parsed = WorkflowSettingsAdjustmentSchema.safeParse(content);
  if (!parsed.success) return undefined;
  const adjustment: WorkflowSettingsAdjustment = {};
  if (parsed.data.subagent_model !== undefined) {
    adjustment.subagent_model = parsed.data.subagent_model;
  }
  if (parsed.data.max_concurrency !== undefined) {
    adjustment.max_concurrency = parsed.data.max_concurrency;
  }
  return Object.keys(adjustment).length === 0 ? undefined : adjustment;
}
