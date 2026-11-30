/* eslint-disable max-lines -- 存量基线豁免:该文件先于 CLI lint 门禁建立即超限(根 lint 的 ignorePatterns 排除 apps/acode-cli,turbo lint 因此从未变绿)。头注豁免以恢复门禁信号;拆分重构超出本批范围。 */
import { raceClientRequestWithV4Interaction } from "./interaction-response-race.js";
import {
  ASK_USER_QUESTION_TOOL_NAME,
  AskUserQuestionInputSchema,
  AMEND_WORKFLOW_TOOL_NAME,
  CREATE_WORKFLOW_TOOL_NAME,
  EXIT_PLAN_MODE_TOOL_NAME,
  SESSION_ENTRY_USER_INPUT_AUTO_RESOLUTION,
  type AskUserQuestion,
  type PermissionBrokerPort,
  type PermissionBrokerRequest,
  type PermissionBrokerRequestOptions,
  type PermissionBrokerResult,
} from "@acode/contracts";
import { WORKFLOW_REFINE_PERMISSION_OPTION_ID, acodePermissionResponseSchema, type ACodePermissionOption, type ACodePermissionResponse , LEGACY_SKEW_FALLBACK_METHODS} from "@acode/shared";
import { v4UserInputResponseSchema, type V4UserInputQuestion, type V4UserInputResponse, V4_METHODS, v4InteractionRequestAckSchema, type V4Method } from "@acode/shared/acode-protocol-v4";
// v4 面符号只挂在子路径（根桶不 re-export v4，M2-3 既有纪律）。

import { ProtocolRequestError } from "./server-types.js";
import type {
  V4InteractionAnswer,
  V4InteractionRegistrationOptions,
} from "./interaction-registry.js";
import type { ACodeProtocolAgentServerContext } from "./server-types.js";
import {
  buildProtocolPermissionOptions,
  buildSessionPermissionUpdates,
  SESSION_ALLOW_PERMISSION_OPTION_KIND,
  toLegacyPermissionOptionsPolicy,
  buildPermissionDeniedContent,
  PERMISSION_DENIED_BY_USER_CONTENT,
} from "./permission-options.js";

const EXIT_PLAN_MODE_APPROVAL_QUESTION = "Review this implementation plan.";
const EXIT_PLAN_MODE_APPROVAL_APPROVE = "approve";
const INTERACTION_REQUEST_REANNOUNCE_INTERVAL_MS = 1_000;

export function createProtocolInteractionBroker(
  context: ACodeProtocolAgentServerContext,
): PermissionBrokerPort {
  return {
    requestPermission(request, options) {
      if (request.toolName === ASK_USER_QUESTION_TOOL_NAME) {
        return requestUserInput(context, request, options);
      }
      if (request.toolName === EXIT_PLAN_MODE_TOOL_NAME) {
        return requestExitPlanModeApproval(context, request, options);
      }
      return requestPermission(context, request, options);
    },
  };
}

async function requestPermission(
  context: ACodeProtocolAgentServerContext,
  request: PermissionBrokerRequest,
  options?: PermissionBrokerRequestOptions,
): Promise<PermissionBrokerResult> {
  const permissionOptions = buildProtocolPermissionOptions(request);
  // v3 反向 RPC 的选项列表：会话免确认只在 v4 投放（旧桌面回传 response 原文，认不出会话语义）。
  const legacyPermissionOptions = buildProtocolPermissionOptions({
    ...request,
    optionsPolicy: toLegacyPermissionOptionsPolicy(request.optionsPolicy),
  });
  const response = await raceClientRequestWithV4Interaction(
    context,
    request.requestId,
    options?.signal,
    // M2-4 dual-form（§2.2）：v4 announce + immediate ack 先行，-32601 回落 legacy。
    // v4 与 legacy 的 params 逐字同形（wire 形态不变，只换方法名），故共用同一份载荷对象。
    (signal) => {
      const params = {
        input: request.input,
        reason: request.reason,
        requestId: request.requestId,
        riskLevel: request.riskLevel,
        sessionId: request.sessionId,
        ...(request.origin ? { origin: request.origin } : {}),
        options: legacyPermissionOptions,
        toolCallId: request.toolCallId,
        toolName: request.toolName,
        turnId: request.turnId,
      };
      return startV4AnnounceOrLegacyFallback(
        context,
        V4_METHODS.interactionRequestPermission,
        params,
        // 偏斜期 legacy 保留路径（M3 删除）：withInteractionRequestRecovery race 逐字。
        (fallbackSignal) =>
          context.requestClient(
            LEGACY_SKEW_FALLBACK_METHODS.interactionRequestPermission,
            params,
            acodePermissionResponseSchema,
            withInteractionRequestRecovery(options, fallbackSignal),
          ),
        signal,
      );
    },
    // v4 answer → ACodePermissionResponse：optionId 语义来自 v4 reducer 合成的
    // allowOnce/allowAlways/deny（见 product-projection onPermissionRequested）。
    (answer) => {
      const response = v4AnswerToPermissionResponse(answer, permissionOptions, request.toolName);
      return response.decision === "deny" && answer.freeText?.trim()
        ? { ...response, preserveReasonFormatting: true }
        : response;
    },
    {
      ...createInteractionRegistrationOptions(request, "other"),
      // R7（subagent-parent-inheritance 2026-10-30）：移除 origin 抑制——子来源弹窗也注册
      // fullAccess 通道；sessionId 已被 broker 包装链外层后写为根会话，授权落在根 runtime
      // 并经广播收敛 origin child。optionsPolicy（托管选项策略）抑制保留。
      ...(!request.optionsPolicy &&
      options?.claimResponse &&
      context.deps?.sessionStore?.commitPermissionFullAccess
        ? {
            fullAccess: async (mode: "guarded" | "yolo") => {
              // guarded 单次确认已在自主模式，切 guarded 无意义（上游 v4 A6b）。
              if (request.approvalMode === "user-once" && mode !== "yolo")
                throw new Error("Already in autonomous mode");
              if (!options.claimResponse!()) throw new Error("Permission response already settled");
              options.signal?.throwIfAborted();
              const record = context.sessions.get(String(request.sessionId));
              if (!record) throw new Error("Permission session unavailable");
              const eventId = await record.app.runtime.grantPermissionFullAccess(
                request.requestId,
                options.signal,
                mode,
              );
              await context.v4Gateway?.waitForPermissionGrantCommit(
                String(request.sessionId),
                eventId,
              );
            },
          }
        : {}),
    },
  );
  return {
    ...response,
    // 兼容原因：legacy 客户端允许省略 reason；普通用户拒绝仍需向模型明确工具未执行，
    // 否则 core 会回退为通用的 `Permission denied for <tool>`，无法阻止绕过式尝试。
    ...(response.decision === "deny" && !response.reason?.trim()
      ? { reason: PERMISSION_DENIED_BY_USER_CONTENT }
      : {}),
    resolvedAt: new Date(),
  };
}

/**
 * v4 permission 应答映射：优先按 optionId 精确匹配 buildProtocolPermissionOptions
 * 合成的选项（allow_project 携带 permissionUpdates 持久化规则，不能丢）；投影侧
 * 合成的 allowAlways 语义等价 allow_project。未知 optionId 按 deny 兜底——权限
 * 语义下宁可拒绝也不放行未知应答。
 *
 * workflow Refine：该选项只在 v4 投影
 * 合成、不进 legacy 选项列表，所以在精确匹配之前特判。freeText 为空、或非
 * CreateWorkflow 工具伪造该 optionId，都落到既有 deny 兜底且不带 reasonSource——
 * 反馈升级为 user message 的通道必须只对真实用户输入开放。
 */
// 导出面只给测试（spec workflow-confirmation-settings.md 的「拒绝不带设置」验收场景）。
export function v4AnswerToPermissionResponse(
  answer: V4InteractionAnswer,
  permissionOptions: ACodePermissionOption[],
  toolName: string,
): ACodePermissionResponse & {
  reasonSource?: PermissionBrokerResult["reasonSource"];
  sessionPermissionUpdates?: PermissionBrokerResult["sessionPermissionUpdates"];
} {
  const refineFeedback = answer.freeText?.trim();
  if (
    (toolName === CREATE_WORKFLOW_TOOL_NAME || toolName === AMEND_WORKFLOW_TOOL_NAME) &&
    answer.optionId === WORKFLOW_REFINE_PERMISSION_OPTION_ID &&
    refineFeedback
  ) {
    return {
      decision: "deny",
      reason: refineFeedback,
      reasonSource: "workflow_refine_feedback",
    };
  }
  // 确认窗里改的设置随放行应答的 `content` 回来（spec workflow-confirmation-settings.md）：
  // 只挂在 allow/modify 上；拒绝/Raffine 带 content 也没有可生效的对象。
  const content = answer.content;
  const adjustments =
    content !== undefined && Object.keys(content).length > 0 ? content : undefined;
  const withAdjustments = <T extends ACodePermissionResponse>(
    response: T,
  ): T & { adjustments?: Record<string, unknown> } =>
    response.decision === "deny" || response.decision === "escalate" || adjustments === undefined
      ? response
      : { ...response, adjustments };
  const exact = permissionOptions.find((option) => option.optionId === answer.optionId);
  if (exact) {
    if (exact.kind === "deny") {
      return { decision: "deny", reason: buildPermissionDeniedContent(answer.freeText) };
    }
    // 会话免确认：会话语义在这里合成，而不是放进
    // option.response——wire 上 acodePermissionUpdateSchema 是 strict，旧桌面多一个字段就丢事件。
    if (exact.kind === SESSION_ALLOW_PERMISSION_OPTION_KIND) {
      return withAdjustments({
        ...exact.response,
        sessionPermissionUpdates: buildSessionPermissionUpdates(toolName),
      });
    }
    return withAdjustments(exact.response);
  }
  if (answer.optionId === "allowAlways") {
    const allowAlways = permissionOptions.find((option) => option.kind === "allow_always");
    if (allowAlways) {
      return withAdjustments(allowAlways.response);
    }
  }
  if (answer.optionId === "allowOnce") {
    return withAdjustments({ decision: "allow", reason: "Approved once" } as const);
  }
  // deny/rejectOnce/rejectAlways、未知 optionId、无 optionId 全部落 deny。
  return { decision: "deny", reason: buildPermissionDeniedContent(answer.freeText) };
}

async function requestUserInput(
  context: ACodeProtocolAgentServerContext,
  request: PermissionBrokerRequest,
  options?: PermissionBrokerRequestOptions,
): Promise<PermissionBrokerResult> {
  const parsed = AskUserQuestionInputSchema.safeParse(request.input);
  if (!parsed.success) {
    return {
      decision: "deny",
      reason: `Invalid AskUserQuestion input: ${
        parsed.error.issues[0]?.message ?? "schema validation failed"
      }`,
      resolvedAt: new Date(),
    };
  }

  const initialAutoResolution = await readPersistedAutoResolution(context, request);

  const response = await raceClientRequestWithV4Interaction(
    context,
    request.requestId,
    options?.signal,
    // M2-4 dual-form（§2.2）：同 requestPermission——v4 announce + immediate ack 先行，
    // -32601 回落 legacy；params 两形态逐字同形共用。
    (signal) => {
      const params = {
        input: request.input,
        prompt: request.reason,
        questions: parsed.data.questions.map(mapAskUserQuestion),
        requestId: request.requestId,
        schema: { toolName: request.toolName },
        sessionId: request.sessionId,
        ...(request.origin ? { origin: request.origin } : {}),
        toolCallId: request.toolCallId,
        toolName: request.toolName,
        turnId: request.turnId,
      };
      return startV4AnnounceOrLegacyFallback(
        context,
        V4_METHODS.interactionRequestUserInput,
        params,
        // 偏斜期 legacy 保留路径（M3 删除）：withInteractionRequestRecovery race 逐字。
        (fallbackSignal) =>
          context.requestClient(
            LEGACY_SKEW_FALLBACK_METHODS.interactionRequestUserInput,
            params,
            v4UserInputResponseSchema,
            withInteractionRequestRecovery(options, fallbackSignal),
          ),
        signal,
      );
    },
    // v4 答 AskUserQuestion：freeText/optionId 落到单题 answer 槽位
    // （normalizeAskUserQuestionResponseContent 的 content.answer 兼容路径）；
    // deny 落 decline。多题场景等 v4 投影建模 userInput kind 后再精确映射。
    (answer) => v4AnswerToUserInputResponse(answer),
    createInteractionRegistrationOptions(
      request,
      "askUserQuestion",
      context,
      initialAutoResolution,
    ),
  );

  return userInputResponseToBrokerResult(request, response);
}

function v4AnswerToUserInputResponse(answer: V4InteractionAnswer): V4UserInputResponse {
  // answer.action 存在（host adapter respondElicitation 收敛路径）
  // 时按旧 respondUserInput 语义精确直传——content 携带多题 answers/annotations，
  // normalizeAskUserQuestionResponseContent 继续负责 schema 收敛。
  if (answer.action) {
    return answer.action === "accept"
      ? { action: "accept", content: answer.content ?? {} }
      : { action: answer.action };
  }
  const text = answer.freeText?.trim();
  if (text) {
    return { action: "accept", content: { answer: text } };
  }
  if (answer.optionId === "allowOnce" || answer.optionId === "allowAlways") {
    return { action: "accept", content: {} };
  }
  return { action: "decline" };
}

async function requestExitPlanModeApproval(
  context: ACodeProtocolAgentServerContext,
  request: PermissionBrokerRequest,
  options?: PermissionBrokerRequestOptions,
): Promise<PermissionBrokerResult> {
  const response = await raceClientRequestWithV4Interaction(
    context,
    request.requestId,
    options?.signal,
    // M2-4 dual-form（§2.2）：plan approval 在 wire 上与 requestUserInput 同法（schema 字段
    // 区分 plan_approval），dual-form 逻辑同前两条。
    (signal) => {
      const params = {
        input: request.input,
        prompt: request.reason,
        questions: [createExitPlanModeApprovalQuestion()],
        requestId: request.requestId,
        schema: { interaction: "plan_approval", toolName: request.toolName },
        sessionId: request.sessionId,
        ...(request.origin ? { origin: request.origin } : {}),
        toolCallId: request.toolCallId,
        toolName: request.toolName,
        turnId: request.turnId,
      };
      return startV4AnnounceOrLegacyFallback(
        context,
        V4_METHODS.interactionRequestUserInput,
        params,
        // 偏斜期 legacy 保留路径（M3 删除）：withInteractionRequestRecovery race 逐字。
        (fallbackSignal) =>
          context.requestClient(
            LEGACY_SKEW_FALLBACK_METHODS.interactionRequestUserInput,
            params,
            v4UserInputResponseSchema,
            withInteractionRequestRecovery(options, fallbackSignal),
          ),
        signal,
      );
    },
    // v4 答 plan approval：allow 类 optionId = 批准；freeText = 计划反馈
    // （planApprovalResponseToBrokerResult 走 plan_approval_feedback deny）；否则 decline。
    (answer) => v4AnswerToPlanApprovalResponse(answer),
    createInteractionRegistrationOptions(request, "other"),
  );

  return planApprovalResponseToBrokerResult(response);
}

function v4AnswerToPlanApprovalResponse(answer: V4InteractionAnswer): V4UserInputResponse {
  // 同 v4AnswerToUserInputResponse——host adapter 收敛路径直传
  // action/content，planApprovalResponseToBrokerResult 继续做 approve/feedback 归一。
  if (answer.action) {
    return answer.action === "accept"
      ? { action: "accept", content: answer.content ?? {} }
      : { action: answer.action };
  }
  if (answer.optionId === "allowOnce" || answer.optionId === "allowAlways") {
    return {
      action: "accept",
      content: { answer: EXIT_PLAN_MODE_APPROVAL_APPROVE },
    };
  }
  const feedback = answer.freeText?.trim();
  if (feedback) {
    return { action: "accept", content: { answer: feedback } };
  }
  return { action: "decline" };
}

function createExitPlanModeApprovalQuestion(): V4UserInputQuestion {
  return {
    header: "Plan",
    options: [
      {
        description: "Exit plan mode and start implementation.",
        label: "Approve",
        value: EXIT_PLAN_MODE_APPROVAL_APPROVE,
      },
    ],
    question: EXIT_PLAN_MODE_APPROVAL_QUESTION,
  };
}

function withInteractionRequestRecovery(
  options: PermissionBrokerRequestOptions | undefined,
  signal: AbortSignal,
): PermissionBrokerRequestOptions & { reannounceIntervalMs: number } {
  return {
    ...options,
    // v4 竞速：内部 signal 已级联外层 options.signal（见 raceClientRequestWithV4Interaction），
    // v4 应答命中时经它取消悬空的反向 RPC。
    signal,
    // 桌面/恢复链路里 UI 可能只从 snapshot 恢复出 pending 交互，
    // 但 host 里原 protocol id 对应的内存登记已丢失。等待用户响应期间按同一业务
    // requestId 重发现有协议请求，让 host 重新登记可响应的 protocolRequestId。
    reannounceIntervalMs: INTERACTION_REQUEST_REANNOUNCE_INTERVAL_MS,
  };
}

/**
 * M2-4 dual-form announce sender（specs/m2-4-inbound-interaction.md §2.2）。
 *
 * permission/userInput 的 v4 请求是 announce + immediate ack：host 登记镜像 + emitSessionEvent
 * 后立刻回 {}；真正应答走既有 v4 resolveInteraction command（race wrapper 的 register 回调）。
 *
 * 流程：
 * 1. 发 v4 announce（经 requestClient，短暂登记在 pendingClientRequests 直到 ack）；
 * 2. 收到 ack {} → 返回 hold promise（不在 pendingClientRequests，只随 signal abort 以 -32021 拒绝）；
 * 3. -32601 → host 缺 v4 inbound 分支，回落 legacy withInteractionRequestRecovery race（逐字）；
 * 4. 其他错误（超时/断连/响应非法）直接抛出（只有 -32601 能证明能力偏斜，见 §2.1）。
 *
 * v4 路径无 reannounce：host-restart 恢复走 v4 snapshot PendingInteraction 行，
 * 不靠 legacy 的 protocolRequestId 重发。
 */
async function startV4AnnounceOrLegacyFallback<T>(
  context: ACodeProtocolAgentServerContext,
  v4Method: V4Method,
  params: unknown,
  legacyFallback: (signal: AbortSignal) => Promise<T>,
  signal: AbortSignal,
): Promise<T> {
  try {
    await context.requestClient(v4Method, params, v4InteractionRequestAckSchema);
    // Ack 收到：真正应答由 v4 resolveInteraction 到达（race wrapper register 回调）。
    // Hold promise 不登记在 pendingClientRequests——它不是协议请求，只是等 v4 应答的占位。
    const { promise, reject } = Promise.withResolvers<T>();
    const onAbort = () => {
      signal.removeEventListener("abort", onAbort);
      reject(new ProtocolRequestError(-32021, `Client request cancelled: ${v4Method}`));
    };
    if (signal.aborted) {
      onAbort();
    } else {
      signal.addEventListener("abort", onAbort, { once: true });
    }
    return promise;
  } catch (error) {
    // 只有 -32601 能证明该 host 缺 v4 inbound 分支（能力偏斜）；
    // 超时/断连/响应非法等直接抛出，不误判为偏斜（见 §2.1）。
    if (!(error instanceof ProtocolRequestError && error.code === -32601)) {
      throw error;
    }
    // Legacy 回落：withInteractionRequestRecovery race 逐字（偏斜期保留，M3 删除）。
    return legacyFallback(signal);
  }
}

function mapAskUserQuestion(question: AskUserQuestion): V4UserInputQuestion {
  return {
    header: question.header,
    multiSelect: question.multiSelect,
    options: question.options.map((option) => ({
      description: option.description,
      label: option.label,
      preview: option.preview,
      value: option.label,
    })),
    question: question.question,
  };
}

function userInputResponseToBrokerResult(
  request: PermissionBrokerRequest,
  response: V4UserInputResponse,
): PermissionBrokerResult {
  if (response.action !== "accept") {
    return {
      decision: "deny",
      reason:
        response.reason ??
        (response.action === "cancel"
          ? "AskUserQuestion was cancelled"
          : "AskUserQuestion was declined"),
      resolvedAt: new Date(),
    };
  }

  const input = isRecord(request.input) ? request.input : {};
  const content = normalizeAskUserQuestionResponseContent(input, response.content);
  return {
    decision: "modify",
    modifiedInput: {
      ...input,
      ...content,
    },
    reason: response.reason,
    resolvedAt: new Date(),
  };
}

function planApprovalResponseToBrokerResult(
  response: V4UserInputResponse,
): PermissionBrokerResult {
  if (response.action !== "accept") {
    return {
      decision: "deny",
      reason: response.reason,
      resolvedAt: new Date(),
    };
  }

  const answer = normalizePlanApprovalAnswer(response.content);
  if (answer === EXIT_PLAN_MODE_APPROVAL_APPROVE) {
    return {
      decision: "allow",
      reason: response.reason,
      resolvedAt: new Date(),
    };
  }

  if (!answer) {
    return {
      decision: "deny",
      reason: response.reason,
      resolvedAt: new Date(),
    };
  }

  return {
    decision: "deny",
    reason: answer,
    reasonSource: "plan_approval_feedback",
    resolvedAt: new Date(),
  };
}

function normalizePlanApprovalAnswer(
  content: Record<string, unknown> | undefined,
): string | undefined {
  if (!content) {
    return undefined;
  }
  const answers = isRecord(content.answers) ? content.answers : {};
  const answer = normalizeAnswerValue(
    answers[EXIT_PLAN_MODE_APPROVAL_QUESTION] ?? content.answer_0 ?? content.answer,
  )?.trim();
  return answer && answer.length > 0 ? answer : undefined;
}

function normalizeAskUserQuestionResponseContent(
  input: Record<string, unknown>,
  content: Record<string, unknown> | undefined,
): Record<string, unknown> {
  if (!content) {
    return {};
  }

  const normalized: Record<string, unknown> = {};
  const answers = normalizeAskUserQuestionAnswers(input, content);
  if (answers) {
    normalized.answers = answers;
  }

  const annotations = normalizeAskUserQuestionAnnotations(content.annotations);
  if (annotations) {
    normalized.annotations = annotations;
  }

  // UI 为兼容旧单题路径会同时提交 answer_0 / answer。
  // AskUserQuestionInputSchema 是 strict，直接把这些旧字段合并回 tool input 会触发
  // Tool input failed inputSchema validation，所以这里只保留 schema 明确允许的字段。
  return normalized;
}

function normalizeAskUserQuestionAnswers(
  input: Record<string, unknown>,
  content: Record<string, unknown>,
): Record<string, string> | undefined {
  const questionTexts = readAskUserQuestionTexts(input);
  if (questionTexts.length === 0) {
    return undefined;
  }

  const rawAnswers = isRecord(content.answers) ? content.answers : {};
  const answers: Record<string, string> = {};
  questionTexts.forEach((questionText, index) => {
    const rawAnswer =
      rawAnswers[questionText] ??
      content[`answer_${index}`] ??
      (questionTexts.length === 1 ? content.answer : undefined);
    const answer = normalizeAnswerValue(rawAnswer);
    if (answer !== undefined) {
      answers[questionText] = answer;
    }
  });

  // action=accept + content.answers={} 是 runtime 自动继续的显式成功语义；
  // 必须保留空对象，和 content 完全缺失（旧客户端批准但未提供答案）区分。
  if (isRecord(content.answers) && Object.keys(content.answers).length === 0) {
    return {};
  }
  return Object.keys(answers).length > 0 ? answers : undefined;
}

function createInteractionRegistrationOptions(
  request: PermissionBrokerRequest,
  kind: V4InteractionRegistrationOptions["kind"],
  context?: ACodeProtocolAgentServerContext,
  initialAutoResolution?: V4InteractionRegistrationOptions["initialAutoResolution"],
): V4InteractionRegistrationOptions {
  return {
    sessionId: String(request.sessionId),
    kind,
    ...(initialAutoResolution ? { initialAutoResolution } : {}),
    ...(kind === "askUserQuestion" && context
      ? {
          onAutoResolutionUpdated: async (autoResolution) => {
            const record = context.sessions?.get(String(request.sessionId));
            if (!record) return;
            try {
              await record.app.runtime.recordUserInputAutoResolutionUpdate({
                interactionId: request.requestId,
                toolCallId: request.toolCallId,
                autoResolution,
                traceContext: {
                  ...record.traceContext,
                  traceId: request.traceId,
                  turnId: request.turnId,
                },
              });
            } catch (error) {
              context.logger?.error(
                "Failed to persist user input auto-resolution state",
                error instanceof Error ? error : new Error(String(error)),
                {
                  interactionId: request.requestId,
                  sessionId: request.sessionId,
                },
              );
            }
          },
        }
      : {}),
  };
}

async function readPersistedAutoResolution(
  context: ACodeProtocolAgentServerContext,
  request: PermissionBrokerRequest,
): Promise<V4InteractionRegistrationOptions["initialAutoResolution"]> {
  const sessionStore = context.deps?.sessionStore;
  if (!sessionStore?.sessionEntries) return undefined;
  try {
    const entries = await sessionStore.sessionEntries({
      sessionID: request.sessionId,
      type: SESSION_ENTRY_USER_INPUT_AUTO_RESOLUTION,
    });
    const matching = entries
      .filter((entry) => {
        const data = isRecord(entry.data) ? entry.data : {};
        return (
          data.interactionId === request.requestId &&
          String(data.toolCallId ?? "") === String(request.toolCallId)
        );
      })
      .sort((left, right) => right.time.updated - left.time.updated)[0];
    if (!matching || !isRecord(matching.data)) return undefined;
    return parsePersistedAutoResolution(matching.data.autoResolution);
  } catch (error) {
    context.logger?.warn("Failed to restore user input auto-resolution state", {
      error: error instanceof Error ? error.message : String(error),
      event: "acode_protocol.user_input_auto_resolution_restore_failed",
      interactionId: request.requestId,
      module: "bootstrap.acode_protocol",
      sessionId: request.sessionId,
    });
    return undefined;
  }
}

function parsePersistedAutoResolution(
  value: unknown,
): V4InteractionRegistrationOptions["initialAutoResolution"] {
  if (!isRecord(value) || typeof value.startedAt !== "number") return undefined;
  if (
    (value.state === "hiddenGrace" || value.state === "visibleCountdown") &&
    typeof value.visibleAt === "number" &&
    typeof value.deadlineAt === "number"
  ) {
    return {
      state: value.state,
      startedAt: value.startedAt,
      visibleAt: value.visibleAt,
      deadlineAt: value.deadlineAt,
    };
  }
  if (value.state === "snoozed" && typeof value.snoozedAt === "number") {
    return {
      state: "snoozed",
      startedAt: value.startedAt,
      snoozedAt: value.snoozedAt,
    };
  }
  return undefined;
}

function readAskUserQuestionTexts(input: Record<string, unknown>): string[] {
  const questions = input.questions;
  if (!Array.isArray(questions)) {
    return [];
  }
  return questions
    .map((question) =>
      isRecord(question) && typeof question.question === "string" ? question.question : undefined,
    )
    .filter((question): question is string => question !== undefined);
}

function normalizeAnswerValue(value: unknown): string | undefined {
  if (typeof value === "string") {
    // 旧客户端曾用空字符串表示跳过；统一丢弃 blank，避免其进入
    // answers 后被 core 当作用户偏好。非空答案同时在协议边界去除外围空白。
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }
  if (Array.isArray(value)) {
    return value
      .map((item) => (typeof item === "string" ? item.trim() : ""))
      .filter((item) => item.length > 0)
      .join(", ");
  }
  return undefined;
}

function normalizeAskUserQuestionAnnotations(
  value: unknown,
): Record<string, { preview?: string; notes?: string }> | undefined {
  if (!isRecord(value)) {
    return undefined;
  }

  const entries = Object.entries(value)
    .map(([question, annotation]) => {
      if (!isRecord(annotation)) {
        return undefined;
      }
      const normalizedAnnotation = {
        ...(typeof annotation.preview === "string" ? { preview: annotation.preview } : {}),
        ...(typeof annotation.notes === "string" ? { notes: annotation.notes } : {}),
      };
      return Object.keys(normalizedAnnotation).length > 0
        ? ([question, normalizedAnnotation] as const)
        : undefined;
    })
    .filter(
      (entry): entry is readonly [string, { preview?: string; notes?: string }] =>
        entry !== undefined,
    );

  return entries.length > 0 ? Object.fromEntries(entries) : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
