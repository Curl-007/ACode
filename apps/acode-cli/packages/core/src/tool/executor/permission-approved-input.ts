// ============================================================
// 放行之后、handler 之前的执行输入收口
// ============================================================
//
// 三份来源可能同时存在：PermissionRequest hook 的改写、broker `modify` 应答的 modifiedInput、
// 确认窗里改的设置（`adjustments`，spec apps/acode-cli/specs/workflow-confirmation-settings.md）。
// 顺序固定：先取前两者改写出的输入，再交给工具自己的 `applyInputAdjustments`，最后统一复核。
// 设置只由工具解释——executor 绝不按键名通用改写，钩子缺席就原样放行。
//
// 为什么单独成文件：permission-flow.ts 是 legacy 超限 ratchet 文件，这段逻辑又只依赖
// entry/decision，放在这里既让两条 return 路径（allow / modify）共用同一次收口，也不再长那个文件。

import {
  CoreErrorType,
  createCoreError,
  type Logger,
  type PermissionBrokerResult,
} from "@acode/contracts";
import { normalizeToolExecutionInput } from "../input-normalization.js";
import type {
  ExecutableToolCall,
  ToolEntry,
  ToolExecutionResult,
  ToolInputResolutionContext,
} from "../types.js";
import {
  createErrorResult,
  createToolHandlerFailureError,
  isToolHandlerFailure,
} from "./errors.js";
import { validateInput } from "./validation.js";

export interface ApprovedExecutionInputRequest {
  entry: ToolEntry;
  toolCall: ExecutableToolCall;
  /** 进入权限流程时的执行入参（resolveInput / hook 之后的归一化事实）。 */
  executionInput: unknown;
  decision: Pick<PermissionBrokerResult, "decision" | "modifiedInput" | "adjustments">;
  useHookModifiedInput: boolean;
  hookModifiedInput: unknown;
  /** 与 entry.resolveInput 同源构造（tool-input-resolution-context.ts）。 */
  adjustmentContext: ToolInputResolutionContext;
  logger?: Logger;
}

export type ApprovedExecutionInput =
  | { input: unknown; appliedAdjustments?: Readonly<Record<string, unknown>> }
  | { result: ToolExecutionResult };

export async function resolveApprovedExecutionInput(
  request: ApprovedExecutionInputRequest,
): Promise<ApprovedExecutionInput> {
  const { entry } = request;
  let input = request.useHookModifiedInput
    ? request.hookModifiedInput
    : request.decision.decision === "modify"
      ? normalizeToolExecutionInput({
          entry,
          input: request.decision.modifiedInput ?? request.executionInput,
          logger: request.logger,
          source: "permission",
        })
      : request.executionInput;

  const adjustments = request.decision.adjustments;
  let appliedAdjustments: Readonly<Record<string, unknown>> | undefined;
  if (
    adjustments !== undefined &&
    Object.keys(adjustments).length > 0 &&
    entry.applyInputAdjustments !== undefined
  ) {
    let adjusted: Awaited<ReturnType<NonNullable<ToolEntry["applyInputAdjustments"]>>>;
    try {
      adjusted = await entry.applyInputAdjustments(input, adjustments, request.adjustmentContext);
    } catch (cause) {
      // 钩子抛错 = 接线故障，不是一次「改不动」的业务失败；按工具失败收口，绝不放行旧输入。
      return {
        result: createErrorResult(
          request.toolCall,
          createCoreError(CoreErrorType.ToolExecutionFailed, "Confirmation-window adjustments failed", {
            cause: cause instanceof Error ? cause : undefined,
            context: { toolName: entry.metadata.name },
            recoverable: true,
          }),
        ),
      };
    }
    if (isToolHandlerFailure(adjusted)) {
      // 设置落不进入参 = 整次调用失败：批准的是「改过的设置」，拿旧字节开跑就是错的。
      return {
        result: createErrorResult(
          request.toolCall,
          createToolHandlerFailureError(request.toolCall, adjusted),
        ),
      };
    }
    input = normalizeToolExecutionInput({
      entry,
      input: adjusted.input,
      logger: request.logger,
      source: "permission",
    });
    appliedAdjustments = adjusted.applied;
    const runtimeInvalid = validateRuntimeInput(input, entry);
    if (runtimeInvalid) return { result: createErrorResult(request.toolCall, runtimeInvalid) };
  }

  if (request.decision.decision === "modify") {
    const invalid = validateInput(input, entry);
    if (invalid) return { result: createErrorResult(request.toolCall, invalid) };
  }
  return {
    input,
    ...(appliedAdjustments === undefined ? {} : { appliedAdjustments }),
  };
}

/**
 * 归一化后的输入只该过工具自己的 `runtimeInputSchema`：模型面的 JSON schema 不含
 * `script_line_offset` / `predecessor` / `adjustable_settings` 这些回填事实，拿它复核
 * 归一化输入会把每一份合法的 workflow 调用都判死。
 */
function validateRuntimeInput(input: unknown, entry: ToolEntry): Error | undefined {
  const schema = entry.runtimeInputSchema as
    | { safeParse(value: unknown): { success: boolean } }
    | undefined;
  if (schema === undefined || typeof schema.safeParse !== "function") return undefined;
  if (schema.safeParse(input).success) return undefined;
  return createCoreError(
    CoreErrorType.ToolExecutionFailed,
    "Tool input failed runtimeInputSchema validation after applying confirmation-window adjustments",
    {
      context: { toolName: entry.metadata.name },
      recoverable: true,
    },
  );
}
