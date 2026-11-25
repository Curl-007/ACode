/* eslint-disable max-lines -- 存量基线豁免:该文件先于 CLI lint 门禁建立即超限(根 lint 的 ignorePatterns 排除 apps/acode-cli,turbo lint 因此从未变绿)。头注豁免以恢复门禁信号;拆分重构超出本批范围。 */
import {
  type AgentTelemetryErrorCategory,
  CoreErrorType,
  createChildTraceContext,
  createCoreError,
  createRootTraceContext,
  getCurrentTraceContext,
  traceContextToLogContext,
  DEFERRED_TOOL_CALL_NAME,
  type ToolExecutionSpanWriter,
  type SessionEvent,
} from "@acode/contracts";
import { resolveDeferredToolCallTarget } from "../handlers/deferred-tool-call.js";
import {
  OFFICIAL_CUA_FRAME_MODEL_CONTENT_PROTECTION,
  attestOfficialCuaFrameContent,
} from "@acode/acode-cua/frame-contract";
import {
  normalizeToolExecutionInput,
  prepareInitialToolExecutionInput,
} from "../input-normalization.js";
import { hasOfficialCuaFrameAuthority } from "../../mcp/image-normalization.js";
import type { SkillTelemetryMetadata } from "@acode/contracts";
import type { ToolExecutionContext, ToolExecutionResult } from "../types.js";
import type { ToolEntry } from "../types.js";
import type { BackgroundTaskTracker } from "./background-tasks.js";
import {
  createErrorResult,
  createPermissionErrorResult,
  createToolHandlerFailureError,
  isToolHandlerFailure,
  isToolHandlerFailureError,
} from "./errors.js";
import { emitToolCallError, emitToolCallResult, emitToolCallStarted } from "./events.js";
import {
  concatHookContextSources,
  formatHookAdditionalContexts,
  runPostToolUseFailureHooks,
  runPostToolUseHooks,
  runPreToolUseHooks,
} from "./hook-flow.js";
import { resolveToolCallCapabilityFlags } from "./permission-capability.js";
import { resolveToolPermission } from "./permission-flow.js";
// 台账喂入（成功面精确条目，specs/auto-mode-risk-classifier.md R9 接线项⑤）。
import { recordTranscriptFileProvenanceFromAllowedCall } from "../../permission/file-provenance-ledger.js";
// paths 触发激活（skill-frontmatter-governance R5 消费接线）：登记 + reminder 文案。
import {
  activateSkillsForTouchedToolCall,
  buildSkillPathActivationReminder,
} from "../../agent/skill-path-activation.js";
import { createMcpToolDisplay, createToolResultDisplay } from "./result-display.js";
import { appendHookAdditionalContexts, serializeOutput } from "./result-serialization.js";
import {
  ToolDeadline,
  executeWithTimeout,
  linkAbortSignal,
  observeToolAdmissionClock,
  resolveTimeoutMs,
} from "./timeout.js";
import { createToolModelStatusSink, withDefaultToolModelStatusSink } from "./model-status-sink.js";
import { runToolCallWithTelemetry } from "./telemetry.js";
import {
  withAutomationCreateLimitTurnStop,
  withPlanExitDeniedTurnStop,
  withTerminalToolTurnStop,
  withWorkflowRefineDeniedFollowUp,
} from "./turn-control.js";
import { mergeToolExecutionTelemetry, readToolExecutionTelemetry } from "../handlers/tool-perf.js";
// K9（specs/tooling-micro-additions.md R1）：schema 违例的回执载体切换为 invalid 工具的
// 规范化回执。unknown-name 回执已被工具名防伪统一回应取代（specs/permission-auto-deny-reasons.md
// R3，安全依据：回显请求名/清单/就近建议 = 注入内容伪造工具名的探测 oracle）。
import { formatInvalidSchemaViolationReceipt } from "../handlers/invalid.js";
// 工具名防伪（specs/permission-auto-deny-reasons.md R2/R3）：registry-miss 的统一回应
// 常量 + forged_tool_name 逐条本地度量（词表与条目构造归 permission 域所有）。
import {
  NO_SUCH_TOOL_MODEL_RESPONSE,
  recordForgedToolNameDenial,
} from "../../permission/auto-deny-reasons.js";
import type { ToolExecuteOptions, ToolExecutorDeps } from "./types.js";
import { validateInitialModelToolInput, validateInput, validateOutput } from "./validation.js";
import type { ExecutableToolCall } from "../types.js";
import { resolveEmbeddedSearchBranchCapability } from "../../embedded-search/capability.js";
import { resolveToolEntryModelContract } from "../model-contract.js";
// WI-17（specs/transcript-secret-obfuscation.md R3）：工具参数占位符还原的唯一收口。
import {
  formatUnresolvedSecretPlaceholderHint,
  getSecretRedactionService,
} from "../../security/secret-redaction/index.js";

export async function executeToolCall(
  deps: ToolExecutorDeps,
  backgroundTasks: BackgroundTaskTracker,
  toolCall: ExecutableToolCall,
  options?: ToolExecuteOptions,
): Promise<ToolExecutionResult> {
  const totalStartedAt = Date.now();
  // DeferredToolCall 解包（specs/tool-search.md R6）：准入通过后换绑目标工具名与
  // 内层参数，共用外层 callID，此后校验/权限/Hook/超时/取消/结果格式全部复用普通
  // 调度链——不递归运行第二套 executor。准入失败把原因传给 impl，在 registry-miss
  // 同档位置按普通工具错误返回（含事件发布，V4 行不停在 inputStreaming）。
  const deferredAdmission =
    toolCall.name === DEFERRED_TOOL_CALL_NAME
      ? resolveDeferredToolCallTarget(toolCall.input, {
          toolSearch: deps.getToolSearchContext?.(),
        })
      : undefined;
  const effectiveToolCall =
    deferredAdmission?.ok === true
      ? { ...toolCall, name: deferredAdmission.name, input: deferredAdmission.input }
      : toolCall;
  const deferredRejectionReason =
    deferredAdmission && !deferredAdmission.ok ? deferredAdmission.reason : undefined;
  const entry = isEmptyToolName(effectiveToolCall.name)
    ? undefined
    : deps.registry.get(effectiveToolCall.name);
  const canonicalToolCall =
    entry && effectiveToolCall.name !== entry.metadata.name
      ? { ...effectiveToolCall, name: entry.metadata.name }
      : effectiveToolCall;
  // 隐私与基数边界：未注册工具名来自模型输出，不能假定是受控枚举。
  // 业务错误仍保留真实名称供模型自修复，远端 Trace 统一落入固定 unknown 桶。
  const telemetryToolCall = entry ? canonicalToolCall : { ...effectiveToolCall, name: "unknown" };
  return runToolCallWithTelemetry(deps, telemetryToolCall, options, async (telemetry) => {
    const result = await executeToolCallImpl(
      deps,
      backgroundTasks,
      effectiveToolCall,
      totalStartedAt,
      options,
      telemetry,
      deferredRejectionReason,
    );
    // 包装标记（R6）：内部历史/持久化统一用目标工具名，标记只供 part metadata
    // 与请求渲染恢复包装形态；严格字面量 "DeferredToolCall"。
    if (deferredAdmission?.ok === true) result.modelCallWrapper = DEFERRED_TOOL_CALL_NAME;
    return result;
  });
}

async function executeToolCallImpl(
  deps: ToolExecutorDeps,
  backgroundTasks: BackgroundTaskTracker,
  toolCall: ExecutableToolCall,
  totalStartedAt: number,
  options?: ToolExecuteOptions,
  telemetry?: ToolExecutionSpanWriter,
  deferredRejectionReason?: string,
): Promise<ToolExecutionResult> {
  const parentTraceContext =
    options?.traceContext ??
    getCurrentTraceContext() ??
    deps.traceContext ??
    createRootTraceContext({ sessionId: deps.sessionId, turnId: deps.turnId });
  const emptyToolName = isEmptyToolName(toolCall.name);
  const registeredEntry = emptyToolName ? undefined : deps.registry.get(toolCall.name);
  const model = options?.model ?? deps.model;
  const entry = registeredEntry
    ? resolveToolEntryModelContract(registeredEntry, {
        model,
      })
    : undefined;
  const canonicalToolCall =
    entry && toolCall.name !== entry.metadata.name
      ? { ...toolCall, name: entry.metadata.name }
      : toolCall;
  const traceContext = createChildTraceContext(parentTraceContext, {
    sessionId: deps.sessionId,
    turnId: deps.turnId,
    attributes: {
      toolCallId: canonicalToolCall.id,
      toolName: canonicalToolCall.name,
    },
  });
  const traceId = traceContext.traceId;
  const turnId = traceContext.turnId ?? deps.turnId;

  if (deferredRejectionReason) {
    // DeferredToolCall 准入失败（specs/tool-search.md R6）：只保存包装失败记录，
    // 不执行目标 Hook/审批/handler；与 registry-miss 同档发布 ToolCallError，
    // 保证 V4 tool row 不停在 inputStreaming。错误链复用普通工具错误语义。
    const result = createErrorResult(
      toolCall,
      createCoreError(CoreErrorType.ToolNotFound, deferredRejectionReason, {
        context: { toolCallId: toolCall.id, toolName: toolCall.name },
        recoverable: false,
      }),
    );
    result.modelContent = `<tool_use_error>Error: ${deferredRejectionReason}</tool_use_error>`;
    await emitToolCallError(deps, toolCall.id, traceContext, turnId, result.error);
    telemetry?.finishFailed("lookup", "configuration", result.error);
    return result;
  }

  if (!entry) {
    const result = createErrorResult(
      toolCall,
      createCoreError(
        CoreErrorType.ToolNotFound,
        emptyToolName
          ? "Model returned an invalid tool call: tool name is empty."
          : `Tool not found: ${toolCall.name}`,
        {
          context: { toolCallId: toolCall.id, toolName: toolCall.name },
          recoverable: false,
        },
      ),
    );
    // 工具名防伪统一回应（specs/permission-auto-deny-reasons.md R3）：名字不在实际
    // 服务清单（含空名/空白名）→ 同一常量回应。刻意不回显请求名、不列注册表、不给
    // 就近建议、不区分「拼错 vs 伪造」——每一项都是探测信道（确认命名猜测 = 存在性
    // oracle；清单回显 = 服务面重建）。模型的自修复不依赖本回执：本轮请求已携带全量
    // 工具 schema。错误分类（ToolNotFound）、事件、遥测、错误 message（本地日志/UI
    // 诊断通道，非 provider 可见面）全部照旧——判定逻辑零变化，畸形调用零工具执行。
    result.modelContent = NO_SUCH_TOOL_MODEL_RESPONSE;
    // forged 类 reason 逐条本地度量（R2）：registry-miss 先于权限裁决发生，不经
    // PermissionService 漏斗，由 dispatch 处直记决策日志（env 门控、失败静默、
    // 本地 JSONL——no-telemetry 红线）。
    recordForgedToolNameDenial({
      toolName: toolCall.name,
      sessionId: deps.sessionId,
      mode: deps.getMode(),
      workingDirectory: deps.getWorkingDirectory(),
    });
    // registry miss 发生在 handler/ToolCallStarted 之前；旧代码只把失败
    // 返回给 provider，没有发布 ToolCallError，V4 tool row 因而永久停在 inputStreaming。
    await emitToolCallError(deps, toolCall.id, traceContext, turnId, result.error);
    deps.logger?.warn("Tool call rejected because the tool is not registered", {
      ...traceContextToLogContext(traceContext),
      event: "tool.call.not_found",
      module: "core.tool.executor",
      status: "failed",
      toolCallId: toolCall.id,
      toolName: toolCall.name,
    });
    telemetry?.finishFailed("lookup", "configuration", result.error);
    return result;
  }

  const mode = deps.getMode();

  if (options?.signal?.aborted) {
    const result = createErrorResult(
      canonicalToolCall,
      createCoreError(CoreErrorType.ToolCancelled, "Tool execution cancelled"),
    );
    telemetry?.finishCancelled("abort_signal");
    return result;
  }

  const preparedInitialInput = prepareInitialToolExecutionInput({
    entry,
    input: canonicalToolCall.input,
    logger: deps.logger,
  });
  let executionInput = preparedInitialInput.input;
  const initialInputValidation = validateInitialModelToolInput(
    executionInput,
    entry,
    preparedInitialInput.runtimeValidationIssues,
  );
  if (initialInputValidation) {
    const result = createErrorResult(canonicalToolCall, initialInputValidation);
    // K9（specs/tooling-micro-additions.md R1）：schema 违例的 provider 回执载体切换为
    // invalid 工具的逐字段回执（路径 + 期望 + 截断实际值）。回执与失败判定共用同一份
    // inputSchema 纯函数求值（json-schema.ts），错误分类与遥测原样——判定逻辑零变化。
    result.modelContent = formatInvalidSchemaViolationReceipt(
      canonicalToolCall.name,
      executionInput,
      entry.inputSchema,
    );
    // schema 失败与 registry miss 同属 handler/ToolCallStarted 之前的早退；旧代码
    // 只把失败回灌模型，没有发布 ToolCallError，V4 tool row 因而在整个 turn 里停在
    // inputStreaming（CreateWorkflow 卡持续显示「正在编写工作流」），模型重试后又叠一张。
    await emitToolCallError(deps, canonicalToolCall.id, traceContext, turnId, result.error);
    telemetry?.finishFailed("validation", "parse", result.error);
    return result;
  }

  const toolInputValidation = entry.validateInput?.(executionInput, {
    runtimeTaskRegistry: deps.runtimeTaskRegistry,
  });
  if (toolInputValidation && isToolHandlerFailure(toolInputValidation)) {
    // tool-specific 语义校验原先只能放在 handler，导致无效调用仍先执行
    // PreToolUse、权限和 failure hook；语义校验必须在 hook 前结束。
    const result = createErrorResult(
      canonicalToolCall,
      createToolHandlerFailureError(canonicalToolCall, toolInputValidation),
    );
    await emitToolCallError(deps, canonicalToolCall.id, traceContext, turnId, result.error);
    // 工具专属校验以普通失败结果返回，不走 handler 执行的 try/catch 失败收口。
    // 先发出 ToolCallError 更新工具行，再显式标记遥测失败，避免被记录为 abandoned。
    telemetry?.finishFailed("validation", "parse", result.error);
    return result;
  }

  // 归一化：把模型发出的入参换成「将要发生的执行事实」。位置刻意在 hook **之前**——此后
  // hook、权限规则、确认窗载荷、prepareApproval 与 handler 读的都是同一份输入，于是
  // 「策略看得到真正的脚本」「跨版本可见」「确认与执行同字节」三件事一次到位。
  if (entry.resolveInput) {
    const workingDirectory = deps.getWorkingDirectory?.();
    const resolution = await entry.resolveInput(executionInput, {
      ...(workingDirectory === undefined ? {} : { workingDirectory }),
      runtimeTaskRegistry: deps.runtimeTaskRegistry,
      ...(deps.dynamicWorkflowRunPort === undefined
        ? {}
        : { dynamicWorkflowRunPort: deps.dynamicWorkflowRunPort }),
      ...(deps.modelCatalogPort === undefined ? {} : { modelCatalogPort: deps.modelCatalogPort }),
      sessionId: deps.sessionId,
      ...(deps.hasLoadedSkill === undefined ? {} : { hasLoadedSkill: deps.hasLoadedSkill }),
    });
    if (isToolHandlerFailure(resolution)) {
      // 与 validateInput 同一条生命周期出口：解析不出来是模型该立刻拿回去修的东西，
      // 不该先弹一次注定失败的确认窗。
      const result = createErrorResult(
        canonicalToolCall,
        createToolHandlerFailureError(canonicalToolCall, resolution),
      );
      await emitToolCallError(deps, canonicalToolCall.id, traceContext, turnId, result.error);
      telemetry?.finishFailed("validation", "parse", result.error);
      return result;
    }
    executionInput = resolution.input;
  }

  const preToolHookResult = await runPreToolUseHooks(
    deps,
    canonicalToolCall,
    executionInput,
    entry,
    mode,
    traceContext,
    options?.signal,
  );
  if (preToolHookResult.permissionBehavior === "deny" || preToolHookResult.preventContinuation) {
    const result = appendPreToolAdditionalContextsToErrorResult(
      withPlanExitDeniedTurnStop(
        createPermissionErrorResult(
          canonicalToolCall,
          preToolHookResult.hookPermissionDecisionReason ??
            preToolHookResult.stopReason ??
            "Blocked by PreToolUse hook",
          {
            decision: "deny",
            mode,
            reason: preToolHookResult.hookPermissionDecisionReason ?? preToolHookResult.stopReason,
            source: "hook.PreToolUse",
          },
        ),
        {
          mode,
          planEnabled: deps.sessionModePort?.isPlanEnabled?.(),
          toolName: canonicalToolCall.name,
        },
      ),
      preToolHookResult.additionalContexts,
      preToolHookResult.additionalContextSources,
    );
    telemetry?.setPermissionDecision("denied");
    telemetry?.finishDenied("policy_denied");
    return result;
  }
  if (preToolHookResult.updatedInput !== undefined) {
    executionInput = normalizeToolExecutionInput({
      entry,
      input: preToolHookResult.updatedInput,
      logger: deps.logger,
      source: "hook",
    });
    const hookInputValidation = validateInput(executionInput, entry);
    if (hookInputValidation) {
      // Hook 修改后的输入校验失败会在 handler 前直接返回，旧分支没有走
      // PreToolUse context 的统一追加逻辑，导致模型只看到 schema error，看不到 Hook
      // 已产生的诊断上下文；与 deny、permission-deny 的提前失败契约不一致。
      const result = appendPreToolAdditionalContextsToErrorResult(
        createErrorResult(canonicalToolCall, hookInputValidation),
        preToolHookResult.additionalContexts,
        preToolHookResult.additionalContextSources,
      );
      telemetry?.finishFailed("validation", "parse", result.error);
      return result;
    }
  }

  // guarded 审批只读快照（上游 v4 A6b）：先冻结再下钻，审批期间任何引用改写都不影响
  // 已确认的输入；执行与确认共用同一份冻结事实。
  if (mode === "guarded") executionInput = snapshotPermissionInput(executionInput);
  const permissionResult = await resolveToolPermission(
    deps,
    canonicalToolCall,
    entry,
    executionInput,
    preToolHookResult,
    mode,
    traceContext,
    options?.signal,
    telemetry,
    // 轮级派生事实透传（specs/mcp-lifecycle-ttl-approval.md R4）：批准链路的
    // grantSessionPermission 据此把无人值守轮的持久授权标记为 origin:"unattended"。
    {
      automationTurn: options?.automationTurn,
      offPeakTurn: options?.offPeakTurn,
    },
  );
  if (!permissionResult.allowed) {
    const result = appendPreToolAdditionalContextsToErrorResult(
      withWorkflowRefineDeniedFollowUp(
        withPlanExitDeniedTurnStop(permissionResult.result, {
          mode,
          planEnabled: deps.sessionModePort?.isPlanEnabled?.(),
          toolName: canonicalToolCall.name,
        }),
        { toolName: canonicalToolCall.name },
      ),
      preToolHookResult.additionalContexts,
      preToolHookResult.additionalContextSources,
    );
    if (result.error?.type === CoreErrorType.PermissionDenied) {
      telemetry?.finishDenied("user_denied");
    } else {
      telemetry?.finishFailed(
        "permission",
        errorCategoryForToolError(result.error?.type),
        result.error,
      );
    }
    return result;
  }
  executionInput = permissionResult.executionInput;
  const permissionWaitMs = permissionResult.permissionWaitMs;

  // WI-17 占位符还原点（specs/transcript-secret-obfuscation.md R3）：刻意后置到权限
  // 判定之后——确认窗（PermissionRequested）、PreToolUse hook、PermissionDenied
  // inputSummary 看到的都是脱敏投影（UI 转录保持混淆态，R4）；capability 判定、
  // timeout 解析与 handler 从这行起拿到秘密原文。差值恰是本进程注册的占位符→原文
  // 映射（模型从未见过原文，无从注入新值），「确认与执行同字节」收窄为「同秘密投影
  // 字节」。未知 $$…$$ 形态原样放行；严格铸造形态的未解析候选计数，失败时 fail-loud。
  const secretRestoration = getSecretRedactionService().restoreToolInput(executionInput);
  executionInput = secretRestoration.value;

  const startTime = Date.now();
  // 按**执行入参**解析一次副作用旗标（Bash 的只读命令判定就在这里落定），随 ToolCallStarted 发出：
  // 事件先于 handler，所以订阅者（dynamic-workflow driver 的导入缓存关门）在第一个字节落盘前就知道。
  await emitToolCallStarted(
    deps,
    canonicalToolCall,
    traceContext,
    turnId,
    startTime,
    createMcpToolDisplay(entry.metadata.mcpPresentation),
    resolveToolCallCapabilityFlags(deps, entry, executionInput),
  );

  deps.logger?.info("Tool call started", {
    ...traceContextToLogContext(traceContext),
    event: "tool.call.started",
    module: "core.tool.executor",
    status: "started",
    toolCallId: canonicalToolCall.id,
    toolName: canonicalToolCall.name,
  });

  const timeoutMs = resolveTimeoutMs(entry, executionInput, deps.defaultTimeoutMs, {
    model,
  });
  const executionAbortController = new AbortController();
  const unlinkParentAbort = linkAbortSignal(options?.signal, executionAbortController);
  // 可暂停的 deadline：本次调用内部的模型请求在准入闸门前排队时暂停计时。排队的两端
  // 以本 toolCallId 的 ModelNetworkStatus 会话事件到达，所以在事件出口拦一层即可，handler 无感。
  const deadline = new ToolDeadline(timeoutMs);
  const emitEvent =
    deps.emitEvent === undefined
      ? undefined
      : async (event: SessionEvent): Promise<void> => {
          observeToolAdmissionClock(event, canonicalToolCall.id, deadline);
          await deps.emitEvent(event);
        };
  let readFileStateMetadata: ToolExecutionResult["readFileStateMetadata"];
  let failureStage: "handler" | "serialize" | "post_hook" = "handler";
  let skillTelemetryMetadata: SkillTelemetryMetadata | undefined;

  try {
    const model = options?.model ?? deps.model;
    const bashShellSelection = deps.getBashShellSelection?.() ?? deps.bashShellSelection;
    const embeddedSearchDecision = resolveEmbeddedSearchBranchCapability({
      bashAvailable: deps.registry.has("Bash"),
    });
    const context: ToolExecutionContext = {
      toolCallId: canonicalToolCall.id,
      telemetry,
      automationTurn: options?.automationTurn,
      offPeakTurn: options?.offPeakTurn,
      traceContext,
      traceId,
      spanId: traceContext.spanId,
      parentSpanId: traceContext.parentSpanId,
      abortSignal: executionAbortController.signal,
      backgroundTaskControlPort: deps.backgroundTaskControlPort,
      emitEvent,
      executionPort: deps.executionPort,
      browserControlPort: deps.browserControlPort,
      browserDocumentationRoot: deps.browserDocumentationRoot,
      fileSystemPort: deps.fileSystemPort,
      httpClientPort: deps.httpClientPort,
      imageProcessorPort: deps.imageProcessorPort,
      pdfDocumentPort: deps.pdfDocumentPort,
      // 工具内部的模型请求默认把状态事件发进会话：deadline 暂停与 driver 相位都靠这条流。
      model: withDefaultToolModelStatusSink(
        model,
        createToolModelStatusSink({ emitEvent, sessionId: deps.sessionId, turnId, traceId }),
      ),
      subagentModelOverride: options?.subagentModelOverride,
      embeddedSearch: {
        ...(deps.embeddedSearchBackend ? { backend: deps.embeddedSearchBackend } : {}),
        enabled: embeddedSearchDecision?.useEmbeddedSearchBranch ?? false,
        ...(deps.nativeSearchEnhancementsEnabled === false ? { findAndGrepEnabled: false } : {}),
      },
      // 工具按需检索事实透传（specs/tool-search.md R8）：ToolSearch 启用准入与
      // DeferredToolCall 目标准入的共同事实源；缺席即两个控制工具都拒绝执行。
      ...(deps.getToolSearchContext
        ? { toolSearch: deps.getToolSearchContext() }
        : {}),
      skillPort: deps.skillPort,
      // GUIDE 宿主接线（guide-live-build-section「宿主接线登记」①②③）：事实投影透传。
      liveBuildSnapshotPort: deps.liveBuildSnapshotPort,
      subagentPort: deps.subagentPort,
      peerMessagingPort: deps.peerMessagingPort,
      coordinatorResponsePort: deps.coordinatorResponsePort,
      workflowSubmitPort: deps.workflowSubmitPort,
      workflowEscalatePort: deps.workflowEscalatePort,
      artifactStore: deps.artifactStore,
      sessionControl: deps.sessionControl,
      visualizationFragmentStore: deps.visualizationFragmentStore,
      automationPort: deps.automationPort,
      offPeakPort: deps.offPeakPort,
      sessionStore: deps.sessionStore,
      sessionModePort: deps.sessionModePort,
      workflowPort: deps.workflowPort,
      dynamicWorkflowRunPort: deps.dynamicWorkflowRunPort,
      dynamicWorkflowSnippetPort: deps.dynamicWorkflowSnippetPort,
      modelCatalogPort: deps.modelCatalogPort,
      runtimeTaskRegistry: deps.runtimeTaskRegistry,
      readFileState: deps.readFileState,
      recordReadFileStateMetadata: (metadata) => {
        readFileStateMetadata = metadata;
      },
      recordSkillTelemetryMetadata: (metadata) => {
        skillTelemetryMetadata = metadata;
      },
      bashShellSelection,
      setWorkingDirectory: deps.setWorkingDirectory,
      workingDirectory: deps.getWorkingDirectory(),
      workspaceRoot: deps.getWorkspaceRoot(),
      workspaceIdentity: deps.workspaceIdentity,
      remoteSessionId: deps.remoteSessionId,
      clientMode: deps.clientMode,
      deliveryKind: deps.deliveryKind,
      memoryRoot: deps.getMemoryRoot?.(),
      runtimeScope: deps.runtimeScope,
      providerVisibleToolNames: deps.registry
        .list()
        .filter((name) => deps.registry.getMetadata(name)?.providerVisible !== false),
      sessionId: deps.sessionId,
      turnId,
    };

    const output = await executeWithTimeout(
      entry.handler,
      executionInput,
      context,
      deadline,
      executionAbortController,
      entry,
    );
    const durationMs = Date.now() - startTime;
    if (isToolHandlerFailure(output)) {
      // handler 用返回值表达可预期业务失败；这里只转换到既有异常控制流，
      // 继续复用原来的 failure hook、事件和日志，不引入第二套执行生命周期。
      throw createToolHandlerFailureError(canonicalToolCall, output);
    }
    validateOutput(output, entry);
    // transcript 来源台账·执行成功面精确喂入（specs/auto-mode-risk-classifier.md R9
    // 接线项⑤）：handler 成功 = 文件来源事实成立。PermissionService 终局 allow 处的
    // 既有喂入是决策面近似（allow 后失败会多记 = fail-safe 更严），本点位补上
    // ask→批准等决策面不可见路径的精确条目；非写族工具在此为空操作，重复记录
    // 照常追加（台账头注：时间序即事实序）。
    recordTranscriptFileProvenanceFromAllowedCall({
      sessionId: deps.sessionId,
      toolName: canonicalToolCall.name,
      toolInput: executionInput,
    });
    // paths 触发源（specs/skill-frontmatter-governance.md R5 消费接线）：文件触碰类
    // 工具成功后取本次目标路径，对声明 pathTriggers 且未激活的技能跑触发判定；
    // 命中并入本会话激活集（skills 清单段重建时可见）并生成 system-reminder
    // 随 additionalContexts 回喂模型。判定纯函数 fail-closed（逃逸/上跳不触发）。
    const pathActivatedSkills = activateSkillsForTouchedToolCall({
      sessionId: deps.sessionId,
      catalog: deps.getSkillCatalog?.()?.skills,
      toolName: canonicalToolCall.name,
      toolInput: executionInput,
      workingDirectory: context.workingDirectory,
    });
    const skillPathActivationContexts =
      pathActivatedSkills.length > 0 ? [buildSkillPathActivationReminder(pathActivatedSkills)] : [];
    // node_repl 同时承载 Browser Use 与 CUA，不能在注册时把整个 server 标成 official。
    // CUA SDK 结果带 producer integrity metadata 时，才为本次序列化临时打开原子帧保护；
    // 否则通用 resultBudget 会截断/重排 image_ref，或非 authority 路径会把引用剥掉。
    const modelOutputEntry = resolveModelOutputEntry(entry, output);
    failureStage = "serialize";
    let serialization = await serializeOutput(
      deps,
      output,
      modelOutputEntry,
      traceContext,
      canonicalToolCall.id,
      executionAbortController.signal,
    );
    failureStage = "post_hook";
    const postToolHookResult = await runPostToolUseHooks(
      deps,
      canonicalToolCall,
      executionInput,
      output,
      serialization.artifactPath,
      traceContext,
      options?.signal,
    );
    serialization = appendHookAdditionalContexts(
      serialization,
      [
        ...preToolHookResult.additionalContexts,
        ...postToolHookResult.additionalContexts,
        // paths 触发的 system-reminder（R5 消费接线）：与 hook additionalContext
        // 同一回喂通道，模型在本工具结果里即看到新技能可用。
        ...skillPathActivationContexts,
      ],
      modelOutputEntry,
      // 来源标注与 contexts 索引对齐（specs/hook-additional-context-hardening.md）；
      // skill-path 提醒非 hook 产出，无来源（渲染为无标注条目头）。
      concatHookContextSources([
        {
          contexts: preToolHookResult.additionalContexts,
          sources: preToolHookResult.additionalContextSources,
        },
        {
          contexts: postToolHookResult.additionalContexts,
          sources: postToolHookResult.additionalContextSources,
        },
        { contexts: skillPathActivationContexts },
      ]),
    );
    const display = createToolResultDisplay(canonicalToolCall.name, output, {
      mcp: entry.metadata.mcpPresentation,
      officialCua: entry.modelContentProtection === OFFICIAL_CUA_FRAME_MODEL_CONTENT_PROTECTION,
    });
    const perf = mergeToolExecutionTelemetry(readToolExecutionTelemetry(output), {
      permissionWaitMs,
      // totalMs 是用户感知的工具生命周期：registry lookup、校验、Hook、权限等待、
      // handler、序列化与 PostToolUse。durationMs 继续只表示 handler 主执行段。
      totalMs: Date.now() - totalStartedAt,
    });

    const finalModelContent = serialization.modelContent ?? serialization.content;
    const modelContentProtection = modelOutputEntry.modelContentProtection
      ? attestOfficialCuaFrameContent(finalModelContent, modelOutputEntry.modelContentProtection)
      : undefined;
    if (
      modelOutputEntry.modelContentProtection &&
      Array.isArray(finalModelContent) &&
      finalModelContent.some((block) => block.type === "image") &&
      !modelContentProtection
    ) {
      throw createCoreError(
        CoreErrorType.ToolExecutionFailed,
        "Official CUA frame failed final model-content attestation",
        { recoverable: true },
      );
    }

    const result: ToolExecutionResult = withTerminalToolTurnStop(
      {
        toolCallId: canonicalToolCall.id,
        toolName: canonicalToolCall.name,
        success: true,
        output,
        display,
        modelContent: finalModelContent,
        ...(readFileStateMetadata ? { readFileStateMetadata } : {}),
        performance: perf,
        serialization,
        durationMs,
        startedAt: new Date(startTime),
        completedAt: new Date(),
      },
      { entry },
    );

    await emitToolCallResult(
      deps,
      canonicalToolCall,
      traceContext,
      turnId,
      serialization,
      durationMs,
      display,
      perf,
      skillTelemetryMetadata,
    );

    await backgroundTasks.trackBackgroundTask(canonicalToolCall, output, traceContext, turnId);

    deps.logger?.info("Tool call completed", {
      ...traceContextToLogContext(traceContext),
      durationMs,
      event: "tool.call.completed",
      module: "core.tool.executor",
      status: "completed",
      toolCallId: canonicalToolCall.id,
      toolName: canonicalToolCall.name,
    });

    telemetry?.setOutputBytes(serialization.returnedBytes);
    telemetry?.setOutputTruncated(serialization.truncated);
    telemetry?.finishCompleted();
    return result;
  } catch (error) {
    const durationMs = Date.now() - startTime;
    const failureHookResult = await runPostToolUseFailureHooks(
      deps,
      canonicalToolCall,
      executionInput,
      error,
      traceContext,
      options?.signal,
    );
    let result = createErrorResult(
      canonicalToolCall,
      error instanceof Error ? error : new Error(String(error)),
      durationMs,
    );
    const baseModelContent = result.error
      ? isToolHandlerFailureError(error) && typeof result.modelContent === "string"
        ? result.modelContent
        : result.error.message
      : undefined;
    if (failureHookResult.additionalContexts.length > 0 && baseModelContent) {
      result.modelContent = [
        baseModelContent,
        formatHookAdditionalContexts(
          [...preToolHookResult.additionalContexts, ...failureHookResult.additionalContexts],
          concatHookContextSources([
            {
              contexts: preToolHookResult.additionalContexts,
              sources: preToolHookResult.additionalContextSources,
            },
            {
              contexts: failureHookResult.additionalContexts,
              sources: failureHookResult.additionalContextSources,
            },
          ]),
        ),
      ].join("\n\n");
    } else if (preToolHookResult.additionalContexts.length > 0 && baseModelContent) {
      result.modelContent = [
        baseModelContent,
        formatHookAdditionalContexts(
          preToolHookResult.additionalContexts,
          preToolHookResult.additionalContextSources,
        ),
      ].join("\n\n");
    }
    // WI-17 fail-loud（spec R3）：调用失败且入参里存在严格铸造形态、但还原表查不到的
    // 占位符（秘密已轮换/移除/跨进程陈旧）时，把可纠错诊断追加进回给模型的载体。
    // 成功调用不追加（占位符字面量可能正是用户意图，避免噪音）。
    // 载体选择：modelContent 缺席（通用错误）时以 baseModelContent（error.message 的
    // 下游投影源）为底拼接——只附 hint 会顶掉下游对错误消息的既有投影，丢根因。
    if (secretRestoration.unresolvedPlaceholders > 0) {
      const placeholderHint = formatUnresolvedSecretPlaceholderHint(canonicalToolCall.name);
      const carrier =
        typeof result.modelContent === "string" && result.modelContent.length > 0
          ? result.modelContent
          : baseModelContent;
      result.modelContent = carrier ? `${carrier}\n\n${placeholderHint}` : placeholderHint;
    }
    result = withAutomationCreateLimitTurnStop(result, {
      error,
      toolName: canonicalToolCall.name,
    });

    // Skill 已解析成功后，serialize/post_hook 仍可能失败；错误事件也要保留
    // resolved metadata，否则失败的 Skill agent_step 无法归因到具体 skill。
    await emitToolCallError(
      deps,
      canonicalToolCall.id,
      traceContext,
      turnId,
      result.error,
      skillTelemetryMetadata,
    );

    deps.logger?.error(
      "Tool call failed",
      error instanceof Error ? error : new Error(String(error)),
      {
        ...traceContextToLogContext(traceContext),
        durationMs,
        event: "tool.call.failed",
        module: "core.tool.executor",
        status: "failed",
        toolCallId: canonicalToolCall.id,
        toolName: canonicalToolCall.name,
      },
    );

    if (options?.signal?.aborted || result.error?.type === CoreErrorType.ToolCancelled) {
      telemetry?.finishCancelled("abort_signal");
    } else {
      telemetry?.finishFailed(
        failureStage,
        errorCategoryForToolError(result.error?.type),
        // 原始异常只交给 Telemetry 做受控脱敏；result.error 是面向业务协议重新包装后的错误，
        // 不能覆盖 Trace 中用于定位根因的 source message/type/code。
        error,
      );
    }
    return result;
  } finally {
    unlinkParentAbort();
  }
}

function resolveModelOutputEntry(entry: ToolEntry, output: unknown): ToolEntry {
  const isSharedNodeRepl =
    entry.metadata.name === "mcp__node_repl__js" ||
    entry.metadata.mcpPresentation?.serverName === "node_repl";
  if (
    entry.modelContentProtection === OFFICIAL_CUA_FRAME_MODEL_CONTENT_PROTECTION ||
    !isSharedNodeRepl ||
    !hasOfficialCuaFrameAuthority(output)
  ) {
    return entry;
  }
  return {
    ...entry,
    modelContentProtection: OFFICIAL_CUA_FRAME_MODEL_CONTENT_PROTECTION,
    resultBudget: {
      ...entry.resultBudget,
      maxInlineBytes: Math.max(entry.resultBudget.maxInlineBytes, 256 * 1024),
      maxModelBytes: Math.max(entry.resultBudget.maxModelBytes, 256 * 1024),
      strategy: "truncate",
      preview: { direction: "head" },
    },
  };
}

function isEmptyToolName(toolName: string): boolean {
  return toolName.trim().length === 0;
}

function errorCategoryForToolError(type: string | undefined): AgentTelemetryErrorCategory {
  switch (type) {
    case CoreErrorType.ConfigurationError:
    case CoreErrorType.ToolNotFound:
      return "configuration";
    case CoreErrorType.PermissionDenied:
    case CoreErrorType.PermissionEscalation:
    case CoreErrorType.PermissionTimeout:
      return "permission";
    case CoreErrorType.InvalidInput:
      return "parse";
    case CoreErrorType.ToolCancelled:
      return "cancelled";
    case CoreErrorType.ToolTimeout:
      return "timeout";
    default:
      return "internal";
  }
}

function appendPreToolAdditionalContextsToErrorResult(
  result: ToolExecutionResult,
  additionalContexts: string[],
  additionalContextSources?: readonly (string | undefined)[],
): ToolExecutionResult {
  if (result.success || !result.error || additionalContexts.length === 0) return result;

  // PreToolUse deny 和权限拒绝会在 handler 前提前返回，旧逻辑只在 handler 的
  // 成功/异常路径追加 context，导致 Hook 明明返回了 additionalContext，模型却看不到。
  const baseModelContent =
    typeof result.modelContent === "string" ? result.modelContent : result.error.message;
  return {
    ...result,
    modelContent: [
      baseModelContent,
      formatHookAdditionalContexts(additionalContexts, additionalContextSources),
    ].join("\n\n"),
  };
}

/** 审批只读快照（上游 v4 A6b）；先冻结再下钻，避免可信 Hook 返回循环引用时无限递归。 */
function snapshotPermissionInput<T>(input: T): T {
  const snapshot = structuredClone(input);
  function freeze(value: unknown): void {
    if (!value || typeof value !== "object" || Object.isFrozen(value)) return;
    Object.freeze(value);
    Object.values(value).forEach(freeze);
  }
  freeze(snapshot);
  return snapshot;
}
