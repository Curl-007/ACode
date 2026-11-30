// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: 回填块装的是本机天花板（上游装默认并发）；窗口上界与 resolveInput 用同一个
// clampWorkflowMaxConcurrency；没有 model_bindings 与默认并发端口。
//
// ============================================================
// 确认窗里调整的两项 run 设置（CreateWorkflow / AmendWorkflow 共用）
// ============================================================
//
// spec: apps/acode-cli/specs/workflow-confirmation-settings.md。
//
// 三件事，一处实现：
//   1. resolveInput 回填的 `adjustable_settings` 块（告诉确认窗这个 agent 会应用窗里改的值）；
//   2. 批准之后把应答里的改动落进入参（executor 经 `ToolEntry.applyInputAdjustments` 调这里）；
//   3. 结果文案里那句「批准之前，用户在确认窗里调整了设置」。
//
// 落进入参之后的形状与 resolveInput 的产物完全相同——「一个规范形或没有」「一个数或没有」——
// 所以 handler、run 端口与 journal 都不需要知道调整发生过；只有模型面的那句话需要。

import {
  parseWorkflowSettingsAdjustment,
  type WorkflowAdjustableSettings,
  type WorkflowSettingsAdjustment,
} from "@acode/contracts";
import type {
  ToolHandlerFailure,
  ToolInputAdjustmentResult,
  ToolInputResolutionContext,
  ToolInputResolutionResult,
} from "../types.js";
import { clampWorkflowMaxConcurrency } from "./create-workflow-source.js";
import { describeWorkflowSubagentModel, resolveModelReference } from "./model-reference.js";

/** safeParse 即可的运行时 schema（两个工具的 strict 入参 schema）。 */
interface WorkflowInputSchemaLike {
  safeParse(value: unknown): { success: boolean };
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * 回填块：端口在场才写——没有 run 端口就不会有 run，窗里调什么都无处生效。模型那一格看目录
 * 端口：宿主解不了模型名，窗里就只让调上界（批准之后才因「这里选不了模型」失败，是把接线
 * 缺口记到用户头上）。
 */
export function workflowAdjustableSettings(
  context: ToolInputResolutionContext,
): WorkflowAdjustableSettings | undefined {
  const port = context.dynamicWorkflowRunPort;
  if (port === undefined) return undefined;
  const ceiling = port.concurrencyCeiling?.();
  return {
    subagent_model: context.modelCatalogPort !== undefined,
    ...(ceiling === undefined ? {} : { concurrency_ceiling: ceiling }),
  };
}

/**
 * 给一次成功的归一化结果补上回填块（无条件覆盖模型给的值：伪造它是无效的）。`includeWhen` 让
 * 调用方排除不会开窗的形状——AmendWorkflow 就地调并发的归一化结果没有脚本，也就没有确认窗。
 */
export function withWorkflowAdjustableSettings(
  resolution: ToolInputResolutionResult,
  context: ToolInputResolutionContext,
  includeWhen: (input: Record<string, unknown>) => boolean = () => true,
): ToolInputResolutionResult {
  if (!resolution.result || !isPlainRecord(resolution.input)) return resolution;
  const { adjustable_settings: _forged, ...rest } = resolution.input;
  void _forged;
  const block = includeWhen(rest) ? workflowAdjustableSettings(context) : undefined;
  return {
    result: true,
    input: block === undefined ? rest : { ...rest, adjustable_settings: block },
  };
}

/** 窗里选的模型此刻解不出来（被删、被停用，或宿主没有目录）：整次调用失败，什么都不启动。 */
function adjustedModelFailure(errorCode: number, detail: string): ToolHandlerFailure {
  return {
    result: false,
    errorCode,
    message: `workflow_subagent_model_unresolved: the subagent model the user chose in the confirmation window cannot be used now. ${detail} Nothing was started; ask the user which model to use.`,
  };
}

/** 窗里选模型却没有目录：回填块在这种宿主上本来就说了 `subagent_model: false`，只防绕过它的客户端。 */
const ADJUSTED_MODEL_WITHOUT_CATALOG = "This host cannot choose a subagent model.";

/**
 * 把应答里的改动落进一份已归一化的入参。三态与 `AmendWorkflow` 模型面同规：字符串 → 经目录
 * 解析成规范形（窗里送来的就是规范形，命中第一层）；`null` → 删键（会话模型 / 默认并发）；
 * 数 → 钳到 `[1, 天花板]`（与 resolveInput 同一个钳制：窗里显示的就是将要生效的值）。
 * 与入参原值相同的改动不算生效（`applied` 里没有它），好让结果文案不说一句空话。
 */
export function applyWorkflowSettingsAdjustments(
  input: unknown,
  adjustments: Readonly<Record<string, unknown>>,
  context: ToolInputResolutionContext,
  options: { errorCode: number; schema: WorkflowInputSchemaLike },
): ToolInputAdjustmentResult {
  const adjustment = parseWorkflowSettingsAdjustment(adjustments);
  if (adjustment === undefined || !isPlainRecord(input)) return { result: true, input };
  const next: Record<string, unknown> = { ...input };
  const applied: WorkflowSettingsAdjustment = {};

  if (adjustment.subagent_model === null) {
    if (next.subagent_model !== undefined) applied.subagent_model = null;
    delete next.subagent_model;
  } else if (adjustment.subagent_model !== undefined) {
    const catalog = context.modelCatalogPort;
    if (catalog === undefined) {
      return adjustedModelFailure(options.errorCode, ADJUSTED_MODEL_WITHOUT_CATALOG);
    }
    const resolution = resolveModelReference(adjustment.subagent_model, catalog.listModels());
    if (!resolution.ok) return adjustedModelFailure(options.errorCode, resolution.message);
    if (next.subagent_model !== resolution.canonical) {
      applied.subagent_model = resolution.canonical;
    }
    next.subagent_model = resolution.canonical;
  }

  if (adjustment.max_concurrency === null) {
    if (next.max_concurrency !== undefined) applied.max_concurrency = null;
    delete next.max_concurrency;
  } else if (adjustment.max_concurrency !== undefined) {
    const bound = clampWorkflowMaxConcurrency(
      adjustment.max_concurrency,
      context.dynamicWorkflowRunPort?.concurrencyCeiling?.(),
    );
    if (next.max_concurrency !== bound) applied.max_concurrency = bound;
    next.max_concurrency = bound;
  }

  // 落定后的入参必须仍过工具的运行时 schema：handler 只认那一种形状，不为调整另开一条路。
  if (!options.schema.safeParse(next).success) {
    return {
      result: false,
      errorCode: options.errorCode,
      message:
        "workflow_settings_adjustment_invalid: the settings adjusted in the confirmation window did not produce a valid call. Nothing was started.",
    };
  }
  return Object.keys(applied).length === 0
    ? { result: true, input: next }
    : { result: true, input: next, applied };
}

/** handler 读 `context.inputAdjustments`：executor 交来的就是上面的 `applied`，这里只再收一次形状。 */
export function readAppliedWorkflowSettings(
  inputAdjustments: Readonly<Record<string, unknown>> | undefined,
): WorkflowSettingsAdjustment {
  return parseWorkflowSettingsAdjustment(inputAdjustments) ?? {};
}

/**
 * 生效的并发上界在结果文案里的一句话（`AmendWorkflow` 与调整句共用）。**只在设了上界时出现**：
 * 跑在天花板上的 run 没有可说的，多一句「至多 N 个」只会让模型以为自己设过什么。
 *
 * 正好等于天花板时点明是本机上限——那说明模型要的数被压低了，不说破的话它会把「至多 32」
 * 当成已生效，并在用户追问时复述一个假数。
 */
export function describeWorkflowConcurrencyLimit(
  limit: number | undefined,
  ceiling: number | undefined,
): string {
  if (limit === undefined) return "";
  const subject = limit === 1 ? "1 subagent runs" : `${limit} subagents run`;
  return ` At most ${subject} at once${limit === ceiling ? " (this machine's maximum)" : ""}.`;
}

/**
 * 结果文案里的那句话：模型的 `tool_use` 块留着它自己传的参数，不说的话它会以为自己要的值在
 * 生效，甚至去「纠正」一个正按用户意思在跑的 run。只说改了的那一半；两个 `null` 各有一句话。
 * 以空格开头，直接接在前一句后面。
 */
export function describeWorkflowSettingsAdjustment(
  applied: WorkflowSettingsAdjustment,
): string {
  const halves: string[] = [];
  if (applied.subagent_model === null) {
    halves.push("subagents are back on the session model");
  } else if (applied.subagent_model !== undefined) {
    halves.push(
      `subagents run on ${applied.subagent_model} (the main agent stays on the session model)`,
    );
  }
  if (applied.max_concurrency === null) {
    halves.push("the limit on subagents at once is back to the default");
  } else if (applied.max_concurrency !== undefined) {
    const subject =
      applied.max_concurrency === 1 ? "1 subagent runs" : `${applied.max_concurrency} subagents run`;
    halves.push(`at most ${subject} at once`);
  }
  if (halves.length === 0) return "";
  return ` Before approving, the user adjusted the settings in the confirmation window: ${halves.join("; ")}.`;
}

/**
 * 结果文案里的设置话：调整句在前，没被调整的那一项照旧用它自己的句子（调整句已经替它说过了
 * 的那一项不再重复）。两个工具共用，好让同一件事在两种结果里是同一句话。
 */
export function describeWorkflowRunSettingsAfterApproval(
  parsed: { max_concurrency?: number | null; subagent_model?: string | null },
  inputAdjustments: Readonly<Record<string, unknown>> | undefined,
  ceiling: number | undefined,
): string {
  const applied = readAppliedWorkflowSettings(inputAdjustments);
  return [
    describeWorkflowSettingsAdjustment(applied),
    applied.max_concurrency === undefined
      ? describeWorkflowConcurrencyLimit(parsed.max_concurrency ?? undefined, ceiling)
      : "",
    applied.subagent_model === undefined
      ? describeWorkflowSubagentModel(parsed.subagent_model ?? undefined)
      : "",
  ].join("");
}
