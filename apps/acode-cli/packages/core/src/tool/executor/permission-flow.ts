/* eslint-disable max-lines -- 存量基线豁免:该文件先于 CLI lint 门禁建立即超限(根 lint 的 ignorePatterns 排除 apps/acode-cli,turbo lint 因此从未变绿)。头注豁免以恢复门禁信号;拆分重构超出本批范围。 */
import {
  CoreErrorType,
  createCoreError,
  isCoreError,
  traceContextToLogContext,
  type CollaborationMode,
  type PermissionBrokerRequest,
  type PermissionBrokerResult,
  type PermissionRuleset,
  type TraceContext,
  type ToolExecutionSpanWriter,
  type TtlPermissionGrantOrigin,
} from "@acode/contracts";
import type { HookRunResult } from "../../hooks/index.js";
import { isBashReflexGateRuleId } from "../../permission/bash-confirm-reflex-gate.js";
import { resolveAutoGrayZoneDecision } from "../../permission/auto-risk-classifier.js";
import type { PermissionContext } from "../../permission/service.js";
import type {
  ExecutableToolCall,
  ToolEntry,
  ToolExecutionResult,
  ToolRuntimePermissionCapabilityContext,
} from "../types.js";
import { normalizeToolExecutionInput } from "../input-normalization.js";
import { resolveToolApproval } from "./approval-gate.js";
import { createErrorResult, createPermissionErrorResult } from "./errors.js";
import { emitPermissionDenied, emitPermissionRequested, emitPermissionResolved } from "./events.js";
import { applyPreToolPermissionDecision, runPermissionRequestHooks } from "./hook-flow.js";
import { racePermissionResponders } from "./permission-responder-race.js";
import { resolveApprovedExecutionInput } from "./permission-approved-input.js";
import { resolveToolInputResolutionContext } from "./tool-input-resolution-context.js";
import {
  loadProjectPermissionRuleset,
  persistProjectPermissionUpdates,
} from "./permission-rules-persistence.js";
import {
  resolveRuntimePermissionCapability,
  resolveRuntimePermissionContext,
} from "./permission-capability.js";
import { buildDefaultPermissionUpdates } from "./permission-suggestions.js";
// 技能激活期作用域（skill-frontmatter-governance R4）：权限裁决前取会话快照。
import { snapshotSessionSkillActivationScope } from "../../agent/skill-activation-scope.js";
// 协调者只读预设（specs/coordinator-readonly-preset.md R7.6）：与技能作用域同一构造点
// 注入会话级快照；两处 PermissionContext 构造点必须同源（复核链路 parity）。
import { snapshotSessionCoordinatorScope } from "../../agent/coordinator-scope.js";
import { recheckPermissionHookModifiedInput } from "./permission-input-recheck.js";
import type { ToolExecutorDeps } from "./types.js";
import { summarizeInput } from "./utils.js";
import { validateInput } from "./validation.js";
import { applyMemoryFilePermission } from "./memory-file-permission.js";

type ToolPermissionFlowResult =
  | {
      allowed: true;
      executionInput: unknown;
      permissionWaitMs?: number;
      /** 确认窗里真正生效的设置改动（spec workflow-confirmation-settings.md）。 */
      inputAdjustments?: Readonly<Record<string, unknown>>;
    }
  | { allowed: false; result: ToolExecutionResult };

/**
 * 本轮派生事实（specs/mcp-lifecycle-ttl-approval.md R4「无人值守默认带期限」）：
 * automationTurn（cron/automation 派发）与 offPeakTurn（闲时派发）是
 * ToolExecuteOptions 已有的轮级事实，批准链路据此把持久授权的 origin 标记为
 * "unattended"——TTL 存储对 unattended 一律限期（缺省 7 天、上限 30 天）。
 */
export interface ToolPermissionTurnFacts {
  automationTurn?: boolean;
  offPeakTurn?: boolean;
}

export async function resolveToolPermission(
  deps: ToolExecutorDeps,
  toolCall: ExecutableToolCall,
  entry: ToolEntry,
  executionInput: unknown,
  preToolHookResult: HookRunResult,
  mode: CollaborationMode,
  traceContext: TraceContext,
  signal?: AbortSignal,
  telemetry?: ToolExecutionSpanWriter,
  turnFacts?: ToolPermissionTurnFacts,
): Promise<ToolPermissionFlowResult> {
  const baseRuntimePermissionContext = resolveRuntimePermissionContext(deps);
  // R6 边界⑥收口（spec npm-script-body-scan.md R1/R5）：权限链路的异步前置。仅声明
  // 了钩子的工具（当前只有 Bash）有开销；预取结果并入 capability context——capability
  // 合并、规则建议收窄与下面的 PermissionContext 三方同源，不另建旁路。容错不抛由
  // 钩子实现方保证（预取失败 = 上下文缺席 = legacy 语义）。
  const capabilityContextExtra = await entry.resolvePermissionCapabilityContextAsync?.(
    executionInput,
    baseRuntimePermissionContext,
  );
  const runtimePermissionContext: ToolRuntimePermissionCapabilityContext = {
    ...baseRuntimePermissionContext,
    ...(capabilityContextExtra ?? {}),
  };
  const permissionContext: PermissionContext = {
    toolName: toolCall.name,
    input: executionInput,
    riskLevel: entry.metadata.riskLevel,
    mode,
    prePlanMode: deps.sessionModePort?.getPrePlanMode(),
    planEnabled: deps.sessionModePort?.isPlanEnabled?.(),
    // workflow 草稿免确认要按工作目录解析相对路径，见 PermissionService 的
    // isPreapprovedWorkflowDraftWrite。
    workingDirectory: deps.getWorkingDirectory(),
    // 安全加固 P2：旁路免疫熔断器的「路径逃逸写」判定需要工作区根；拿不到时该类
    // 熔断器不触发（容错哲学与 workingDirectory 一致），其余判定不受影响。
    workspaceRoot: deps.getWorkspaceRoot(),
    // R5.2：pathEscapeWrite 豁免面第二根（产品 scratch 暂存区）；缺席 = 该豁免不生效。
    scratchRoot: deps.getScratchRoot?.(),
    // 对抗复审 N3：调用方身份进反射门挑战键——general-purpose/自定义子代理继承父
    // PermissionService 实例，挑战键不含身份时会话 A 的反射挑战会被会话 B 的首调
    // 「继承」，B 携带预填 justification 即可绕过反射轮。
    sessionId: deps.sessionId,
    // 技能激活期作用域快照（skill-frontmatter-governance R4 消费接线）：store 是
    // 缓存、事实源 = provider 可见历史（回合边界 + Skill 成功后重算，见 runtime
    // methods）；未登记会话返回共享空 scope = 零行为变化。
    skillActivationRules: snapshotSessionSkillActivationScope(deps.sessionId),
    // 协调者只读预设（R7.6）：与首次判定同源的会话级快照，伙伴构造点见
    // permission-input-recheck.ts —— 两处必须同源，否则 hook 改写后复核会放行。
    coordinatorReadOnly: snapshotSessionCoordinatorScope(deps.sessionId),
    // R6 边界⑥收口（spec npm-script-body-scan.md R1/R4）：npm/pnpm/yarn/bun run 的
    // script 体预解析 map。bypass-immune-breakers 的 deny 级命中与反射门从这里拿到
    // 注入——yolo 下 body catastrophic 的 deny 通道就在这里接通（breaker 是纯函数，
    // map 只能由调用方喂进来）。
    ...(runtimePermissionContext.packageScripts
      ? { packageScripts: runtimePermissionContext.packageScripts }
      : {}),
    // 对抗验证 F1②：扫描覆盖证据同源透传（三消费点共享同一份，缺任何一段都会让
    // confirm 在该消费点退回 enclosing 误判 → yolo 直通）。空数组是有意义状态。
    ...(runtimePermissionContext.scannedDirectories
      ? { scannedDirectories: runtimePermissionContext.scannedDirectories }
      : {}),
  };
  const rulePolicy = entry.resolvePermissionRulePolicy?.(executionInput, runtimePermissionContext);
  const suggestedPermissionUpdates =
    rulePolicy?.suggestedPermissionUpdates ??
    buildDefaultPermissionUpdates(toolCall.name, executionInput, entry.permissionCapabilityGroup);

  let projectRules: PermissionRuleset | null;
  try {
    projectRules = await loadProjectPermissionRuleset(deps);
  } catch (error) {
    return {
      allowed: false,
      result: createErrorResult(
        toolCall,
        createCoreError(CoreErrorType.StorageError, "Failed to load project permission rules", {
          cause: error instanceof Error ? error : undefined,
          context: { sessionId: deps.sessionId, toolCallId: toolCall.id, toolName: toolCall.name },
          recoverable: true,
        }),
      ),
    };
  }

  let permissionDecision = deps.permissionService.checkPermission(
    permissionContext,
    resolveRuntimePermissionCapability(entry, executionInput, runtimePermissionContext),
    projectRules,
    rulePolicy,
  );
  // guarded 单次确认（上游 v4 A6b）：PreToolUse hook 的 allow 不能覆盖危险命令确认。
  if (permissionDecision.approvalMode !== "user-once") {
    permissionDecision = applyPreToolPermissionDecision(permissionDecision, preToolHookResult, mode);
  }
  permissionDecision = applyMemoryFilePermission({
    decision: permissionDecision,
    executionInput,
    memoryRoot: deps.getMemoryRoot?.(),
    toolName: toolCall.name,
    workingDirectory: deps.getWorkingDirectory(),
    workspaceRoot: deps.getWorkspaceRoot(),
  });
  // auto 灰区标记消费（specs/auto-mode-risk-classifier.md R3，接缝 1/2 共用同一辅助
  // 函数防语义分叉）：必须先于下方 allowed/deny 短路——标记进来时 wire 形态是 ask，
  // 端口缺席或裁决失败都维持 ask（fail-safe），分类器裁决不产生任何持久规则。
  permissionDecision = await resolveAutoGrayZoneDecision({
    classifier: deps.autoRiskClassifier,
    decision: permissionDecision,
    mode,
    toolName: toolCall.name,
    executionInput,
    sessionId: deps.sessionId,
    turnId: traceContext.turnId ?? deps.turnId,
    traceContext,
    ...(signal ? { signal } : {}),
    ...(deps.logger ? { logger: deps.logger } : {}),
  });

  // R5.4（spec managed-policy-floor-and-bypass-immune-breakers.md）：熔断 ask 的「总是
  // 允许」结构性无效——熔断判定在 checkPermission 收口处把任何 allow 无条件降级 ask、
  // 从不咨询项目/会话规则（yolo 更是在规则匹配前提前返回），持久化的授权永远不被
  // 消费。弹窗不再提供无效的持久授权选项（事件与 broker 请求两个消费点同源置空）；
  // 「允许一次」语义不变。rule.policy.ask 同构问题按 spec 登记为后续项，不在本裁决内。
  const effectivePermissionUpdates =
    permissionDecision.ruleId?.startsWith("breaker.") === true ||
    permissionDecision.approvalMode === "user-once"
      ? []
      : suggestedPermissionUpdates;

  deps.logger?.debug("Tool permission evaluated", {
    ...traceContextToLogContext(traceContext),
    decision: permissionDecision.decision,
    event: "tool.permission.evaluated",
    inputSummary: summarizeInput(toolCall.input),
    mode,
    module: "core.tool.executor",
    reason: permissionDecision.reason,
    riskLevel: permissionDecision.riskLevel,
    ruleId: permissionDecision.ruleId,
    sideEffectScope: permissionDecision.sideEffectScope,
    status:
      permissionDecision.decision === "allow"
        ? "completed"
        : permissionDecision.decision === "ask"
          ? "waiting"
          : "failed",
    toolCallId: toolCall.id,
    toolName: toolCall.name,
  });

  if (permissionDecision.allowed) {
    telemetry?.setPermissionDecision("not_required");
    return { allowed: true, executionInput };
  }

  if (permissionDecision.decision === "deny") {
    telemetry?.setPermissionDecision("denied");
    await emitPermissionDenied(deps, toolCall, permissionDecision.reason, traceContext);

    deps.logger?.warn("Tool permission denied", {
      ...traceContextToLogContext(traceContext),
      decision: permissionDecision.decision,
      event: "tool.permission.denied",
      mode,
      module: "core.tool.executor",
      reason: permissionDecision.reason,
      ruleId: permissionDecision.ruleId,
      status: "failed",
      toolCallId: toolCall.id,
      toolName: toolCall.name,
    });
    return {
      allowed: false,
      // 反射门的 deny 文案是结构化指引（四问 + 重提协议），必须原样投递给模型：
      // 缺省通道会压平空白并截到 500 字符，首轮 1000 字符文案的后三问与
      // 「re-issue with a justification」指令会全部丢失（评审 J1-2 修复，
      // specs/bash-confirm-reflexive-gate.md R5/R7）。其余 deny 文案维持既有投影。
      result: createPermissionErrorResult(
        toolCall,
        permissionDecision.reason,
        {
          decision: permissionDecision.decision,
          mode,
          ruleId: permissionDecision.ruleId,
        },
        isBashReflexGateRuleId(permissionDecision.ruleId)
          ? { preserveReasonFormatting: true }
          : undefined,
      ),
    };
  }

  // 工具预览只能控制普通审批，不能覆盖 guarded 的单次确认（上游 v4 A6b）。
  const approval =
    permissionDecision.approvalMode === "user-once"
      ? { gate: "ask" as const, approvalMode: "user-once" as const, optionsPolicy: undefined }
      : resolveToolApproval(deps, toolCall, entry, executionInput, traceContext);
  if (approval.gate === "proceed") {
    telemetry?.setPermissionDecision("not_required");
    return { allowed: true, executionInput };
  }

  const requestId = `perm_${crypto.randomUUID()}`;
  telemetry?.markPermissionRequested();
  await emitPermissionRequested(
    deps,
    toolCall,
    executionInput,
    requestId,
    permissionDecision.riskLevel,
    permissionDecision.reason,
    effectivePermissionUpdates,
    traceContext,
    approval,
  );

  let brokerResult: PermissionBrokerResult;
  let normalizedHookModifiedInput: unknown;
  let useNormalizedHookModifiedInput = false;
  const permissionWaitStartedAt = Date.now();
  try {
    // 这里曾经串行 `await runPermissionRequestHooks(...)`，
    // broker 要等 hook 链返回才启动。同步 PermissionRequest hook（外部审批桥接）阻塞期间，
    // 确认窗已经渲染（上面的 emitPermissionRequested），但应答 deferred 尚未注册，用户的
    // 每一次点击都被 resolveInteraction 按幂等语义静默丢弃——确认窗永久死亡。
    // 修法：hook 链与 broker 并发竞速，先到的决定生效，败者被 abort 且不被等待。
    const raceOutcome = await racePermissionResponders({
      onHookFailure: (error) => {
        // hook 链故障只令其退赛：辅助应答方的基础设施故障不应替用户做拒绝决定，
        // 确认窗继续等待 broker 应答。
        deps.logger?.warn("PermissionRequest hook chain failed; waiting for client decision", {
          ...traceContextToLogContext(traceContext),
          errorMessage: error instanceof Error ? error.message : String(error),
          event: "tool.permission.hook_race_forfeited",
          module: "core.tool.executor",
          requestId,
          status: "waiting",
          toolCallId: toolCall.id,
          toolName: toolCall.name,
        });
      },
      requestBroker: (brokerSignal, claimResponse) =>
        deps.permissionBroker.requestPermission(
          {
            ...(permissionDecision.approvalMode
              ? { approvalMode: permissionDecision.approvalMode }
              : {}),
            input: executionInput,
            mode,
            reason: permissionDecision.reason ?? `Tool ${toolCall.name} requires approval`,
            requestId,
            requestedAt: new Date(),
            riskLevel: permissionDecision.riskLevel,
            ruleId: permissionDecision.ruleId,
            sessionId: deps.sessionId,
            sideEffectScope: permissionDecision.sideEffectScope,
            suggestedPermissionUpdates: effectivePermissionUpdates,
            ...(approval.optionsPolicy ? { optionsPolicy: approval.optionsPolicy } : {}),
            toolCallId: toolCall.id as PermissionBrokerRequest["toolCallId"],
            toolName: toolCall.name,
            traceId: traceContext.traceId,
            turnId: traceContext.turnId ?? deps.turnId,
          },
          {
            signal: brokerSignal,
            claimResponse,
            timeoutMs: deps.permissionTimeoutMs,
          },
        ),
      runHooks: (hookSignal) =>
        // guarded 单次确认不经 PermissionRequest hook（上游 v4 A6b）：外部桥接不能替用户
        // 放行危险命令，恒退赛（undefined = 无决定，broker 单边等待）。
        permissionDecision.approvalMode === "user-once"
          ? Promise.resolve(undefined)
          : runPermissionRequestHooks(
          deps,
          toolCall,
          executionInput,
          requestId,
          permissionDecision,
          mode,
          traceContext,
          hookSignal,
        ),
      ...(signal === undefined ? {} : { signal }),
    });
    brokerResult = raceOutcome.result;
    // guarded 单次确认的应答边界（上游 v4 A6b）：只认 allow/deny/modify；escalate 与
    // 任何持久/会话授权都不接受——确认只对这一次执行有效，恶意/异常客户端不能借应答扩权。
    if (permissionDecision.approvalMode === "user-once") {
      const response = brokerResult;
      if (
        !["allow", "deny", "modify"].includes(response.decision) ||
        (response.permissionUpdates !== undefined && response.permissionUpdates.length > 0) ||
        (response.sessionPermissionUpdates !== undefined &&
          response.sessionPermissionUpdates.length > 0)
      ) {
        throw createCoreError(
          CoreErrorType.PermissionDenied,
          "Invalid permission response for single-use approval",
          { context: { requestId, toolCallId: toolCall.id, toolName: toolCall.name } },
        );
      }
    }

    const permissionHookResult = raceOutcome.source === "hook" ? raceOutcome.result : undefined;

    // guarded 保留已发布的 Hook/project/Memory 重判范围与授权语义（上游 v4 A6b）：
    // 非 guarded 才消费 hook 的 modify 改写。
    if (mode !== "guarded" && permissionHookResult?.decision === "modify") {
      normalizedHookModifiedInput = normalizeToolExecutionInput({
        entry,
        input: permissionHookResult.modifiedInput ?? executionInput,
        logger: deps.logger,
        source: "permission",
      });
      useNormalizedHookModifiedInput = true;
      if (!validateInput(normalizedHookModifiedInput, entry)) {
        // PermissionRequest hook 可以改写目标路径，修改后的输入不能沿用修改前的权限结果。
        const recheck = await recheckPermissionHookModifiedInput({
          deps,
          entry,
          mode,
          modifiedInput: normalizedHookModifiedInput,
          projectRules,
          requestId,
          signal,
          toolCall,
          traceContext,
        });
        if (recheck.permissionDecision) permissionDecision = recheck.permissionDecision;
        if (recheck.brokerResult) {
          brokerResult = recheck.brokerResult;
          useNormalizedHookModifiedInput = brokerResult.decision === "allow";
        }
      }
    }
  } catch (error) {
    telemetry?.setPermissionDecision("denied");
    const coreError = isCoreError(error)
      ? error
      : createCoreError(CoreErrorType.PermissionDenied, "Permission request failed", {
          cause: error instanceof Error ? error : undefined,
          context: { requestId, toolCallId: toolCall.id, toolName: toolCall.name },
          recoverable: true,
        });
    await emitPermissionResolved(
      deps,
      toolCall,
      requestId,
      {
        decision: "deny",
        reason: coreError.message,
        resolvedAt: new Date(),
      },
      traceContext,
    );
    return { allowed: false, result: createErrorResult(toolCall, coreError) };
  }

  const resolvedPermission = {
    ...brokerResult,
    resolvedAt: brokerResult.resolvedAt ?? new Date(),
  };
  const permissionWaitMs = Math.max(0, Math.round(Date.now() - permissionWaitStartedAt));
  await emitPermissionResolved(deps, toolCall, requestId, resolvedPermission, traceContext);

  deps.logger?.info("Tool permission resolved", {
    ...traceContextToLogContext(traceContext),
    decision: resolvedPermission.decision,
    event: "tool.permission.resolved",
    mode,
    module: "core.tool.executor",
    reason: resolvedPermission.reason,
    // 对抗复审 N6：ruleId 此前只在 debug 级日志（生产不落盘），ask 的归因在
    // 生产日志断线。这里补上触发本次 ask 的决策 ruleId。
    ruleId: permissionDecision.ruleId,
    requestId,
    status:
      resolvedPermission.decision === "allow" || resolvedPermission.decision === "modify"
        ? "completed"
        : "failed",
    toolCallId: toolCall.id,
    toolName: toolCall.name,
  });

  if (resolvedPermission.decision === "deny") {
    telemetry?.setPermissionDecision("denied");
    return {
      allowed: false,
      result: createPermissionErrorResult(
        toolCall,
        resolvedPermission.reason,
        {
          decision: resolvedPermission.decision,
          mode,
          reasonSource: resolvedPermission.reasonSource,
          requestId,
          ruleId: permissionDecision.ruleId,
        },
        // hook 改写 input 后的复核也可能落到反射门 deny（新命令无挑战 → 门 deny），
        // 与首次判定同一投递语义：结构化指引不被截断。
        resolvedPermission.preserveReasonFormatting ||
          isBashReflexGateRuleId(permissionDecision.ruleId)
          ? { preserveReasonFormatting: true }
          : undefined,
      ),
    };
  }

  if (resolvedPermission.decision === "escalate") {
    telemetry?.setPermissionDecision("denied");
    return {
      allowed: false,
      result: createErrorResult(
        toolCall,
        createCoreError(
          CoreErrorType.PermissionEscalation,
          resolvedPermission.reason ?? `Permission escalation requested for ${toolCall.name}`,
          {
            context: {
              decision: resolvedPermission.decision,
              mode,
              requestId,
              ruleId: permissionDecision.ruleId,
              toolName: toolCall.name,
            },
            recoverable: true,
          },
        ),
      ),
    };
  }

  if (resolvedPermission.permissionUpdates?.length) {
    try {
      await persistProjectPermissionUpdates(
        deps,
        resolvedPermission.permissionUpdates,
        traceContext,
      );
    } catch (error) {
      return {
        allowed: false,
        result: createErrorResult(
          toolCall,
          createCoreError(
            CoreErrorType.StorageError,
            "Failed to persist project permission update",
            {
              cause: error instanceof Error ? error : undefined,
              context: {
                requestId,
                sessionId: deps.sessionId,
                toolCallId: toolCall.id,
                toolName: toolCall.name,
              },
              recoverable: true,
            },
          ),
        ),
      };
    }
  }

  if (resolvedPermission.sessionPermissionUpdates?.length) {
    // 会话免确认：只进内存里的会话 ruleset，
    // 与上面的项目级持久化互不可见。
    // origin 标记（specs/mcp-lifecycle-ttl-approval.md R4）：cron/off-peak/automation
    // 派发轮的批准按无人值守处理——带 expiresAt 的 allow 更新在 PermissionService 内
    // 分流进 TTL 存储时一律限期（缺省 7 天、夹紧 30 天），绝不永久。
    const sessionGrantOrigin: TtlPermissionGrantOrigin =
      turnFacts?.automationTurn === true || turnFacts?.offPeakTurn === true
        ? "unattended"
        : "interactive";
    deps.permissionService.grantSessionPermission(resolvedPermission.sessionPermissionUpdates, {
      origin: sessionGrantOrigin,
    });
    deps.logger?.info("Session permission granted", {
      ...traceContextToLogContext(traceContext),
      event: "tool.permission.session_grant.applied",
      module: "core.tool.executor",
      origin: sessionGrantOrigin,
      requestId,
      status: "completed",
      toolCallId: toolCall.id,
      toolName: toolCall.name,
      updateCount: resolvedPermission.sessionPermissionUpdates.length,
    });
  }

  telemetry?.setPermissionDecision("granted");
  // allow / modify 共用的最后一段：hook 改写 / modify 应答 / 确认窗设置合成唯一次执行输入。
  // 设置的落点与失败语义见 permission-approved-input.ts（工具钩子，非通用改写）。
  const approved = await resolveApprovedExecutionInput({
    entry,
    toolCall,
    executionInput,
    decision: resolvedPermission,
    useHookModifiedInput: useNormalizedHookModifiedInput,
    hookModifiedInput: normalizedHookModifiedInput,
    adjustmentContext: resolveToolInputResolutionContext(deps),
    logger: deps.logger,
  });
  if ("result" in approved) return { allowed: false, result: approved.result };
  return {
    allowed: true,
    executionInput: approved.input,
    permissionWaitMs,
    ...(approved.appliedAdjustments === undefined
      ? {}
      : { inputAdjustments: approved.appliedAdjustments }),
  };
}
