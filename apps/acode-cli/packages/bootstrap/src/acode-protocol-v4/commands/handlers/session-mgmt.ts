// 会话管理命令组：createSession / renameSession / deleteSession / closeSession。
// 每个命令组一个文件：handler 纯函数 (host, envelope) → CommandResult|undefined，
// 决策逻辑直驱 core，环境能力走 host 钩子（见 ../types.ts 的过渡标注）。
import type {
  CommandEnvelope,
  CommandPayloadMap,
  CommandResult,
} from "@acode/shared/acode-protocol-v4";
import { mapAttachmentRefsToTurnAttachments } from "../attachment-refs.js";
import { inputIntentMetadata } from "../input-intent.js";
import { commandAdmissionOf } from "../executor.js";
import { startPromptTurn } from "../prompt-turn.js";
import { requireRecord } from "../record-access.js";
import type { V4CommandCoreHost } from "../types.js";
import { applyRequestedSessionConfig } from "./model-config.js";
import {
  hasPromptInput,
  V4InputAdmissionRejectedError,
  resolveSubmittedExecutionState,
} from "./session-flow.js";

/**
 * createSession：回落面最后一项的原生化。
 * 语义决策（原生层持有）：
 * - draft 语义：新会话一律 deferred（不进 sqlite），首条发送时由 prompt-turn 提升
 *   immediate——record 创建钩子固定传 deferred，提升逻辑不在钩子里。
 * - firstInput 可选：有则经原生 prompt turn 提交（与 sendText 同一条写路径——
 *   draft 提升/提交即返/ready 边界三个语义免费获得），不再经旧 sendPrompt op。
 * - workspaceId：本地工作区 = workspacePath（Workspace Identity 约束的本地 fallback）；
 *   远程 identity（remote:ssh/wsl/docker:...）由 host.createSessionRecord 经
 *   @acode/shared parseRemoteWorkspaceIdentity 统一解析（跨 workspace 分屏 pane）。
 * 执行面（过渡钩子）：record 建立/事件接线/catalog 同步/失败清理与旧宿主纠缠，
 * 走 host.createSessionRecord（见 ../types.ts）。
 */
async function createSession(
  host: V4CommandCoreHost,
  envelope: CommandEnvelope,
): Promise<CommandResult | undefined> {
  const payload = envelope.payload as CommandPayloadMap["createSession"];
  if (!host.createSessionRecord) {
    throw new Error("v4 createSession requires host.createSessionRecord capability");
  }
  // "已创建 worktree" 只描述 cwd 指向的 worktree；缺 cwd 时没有可绑定的目录（上游 v4 A1）。
  if (payload.worktreeCreation && !payload.cwd) {
    throw new V4InputAdmissionRejectedError("proto.invalidPayload", "worktreeCreation requires cwd");
  }
  // 完全空的 firstInput 必须在创建 record 前拒绝，避免失败请求遗留无效 deferred session。
  if (
    payload.firstInput &&
    !hasPromptInput(payload.firstInput.text, payload.firstInput.attachments)
  ) {
    throw new V4InputAdmissionRejectedError("proto.invalidPayload", "input must not be empty");
  }
  const { sessionId } = await host.createSessionRecord({
    workspaceId: payload.workspaceId,
    ...(payload.cwd ? { cwd: payload.cwd } : {}),
    mcpServers: payload.mcpServers,
    offPeakToolEnabled: payload.offPeakToolEnabled,
    dynamicWorkflowEnabled: payload.dynamicWorkflowEnabled,
    // 脚本工作流产品开关：true/false 都透传（Host 按折叠出口显式写 false 才能关；
    // 缺席 = 调用方不参与门控，CLI 按本机缺省档 onDemand 放行，见 ../types.ts 注释）。
    scriptWorkflowEnabled: payload.scriptWorkflowEnabled,
    // 工具按需检索档位（specs/tool-search.md R3/R11）：auto/local/off 都透传（Host
    // 折叠出口现读 AppSettings，显式 off 也要传——冷恢复兜底缓存靠它刷新旧档位）；
    // 缺席 = 调用方不参与（旧 Host/legacy 面），CLI 按缺席即 off 处理。
    toolSearchMode: payload.toolSearchMode,
    // U11 图片外置引用生产门的**可信** clientMode（specs/tool-media-attachment-ref.md R10.2a）：
    // 该值由受信 Host（services/acodeAgentService）用 commandClientMode 盖进 payload，非 renderer
    // 自选。desktop-continuous / web-remote-replayable 都透传；缺席（旧 Host/TUI/headless）= CLI 侧
    // 按缺席即 inline 处理（fail-closed）。经 runtimeFlags 侧通道物化进 AgentRuntimeConfig.clientMode。
    clientMode: payload.clientMode,
    // M2-3 parity 字段直通（specs/m2-3-session-readwrite.md §2.1）：织进 legacy
    // createSessionWithProjection 的 rawParams；sessionId 仅限 importedHistory 的
    // 裁决、persistence 缺省 deferred 都在下游既有逻辑承载。
    sessionId: payload.sessionId,
    persistence: payload.persistence,
    titleGenerationEnabled: payload.titleGenerationEnabled,
    toolAllowlist: payload.toolAllowlist,
    toolDenylist: payload.toolDenylist,
    importedHistory: payload.importedHistory,
    mode: payload.mode,
    model: payload.model,
    thoughtLevel: payload.thoughtLevel,
  });
  if (payload.worktreeCreation) {
    // 首轮持久化会话后、TurnStarted 之前落盘并投影（上游 v4 A1，§6.6.4）。
    requireRecord(host, sessionId).app.runtime.recordPendingWorktreeCreation(
      payload.worktreeCreation,
    );
  }
  // createSession.config 消费——草稿态 UI 的先行选择（模型/思考深度/
  // 模式）在首发之前应用并补发事件，首条 turn 即用所选配置。必须在 firstInput 之前。
  // 应用失败不连坐会话创建（record 已建成，failed ACK 只会泄漏会话）：降级 warn，
  // 会话保持 runtime 缺省。
  if (payload.config) {
    const record = requireRecord(host, sessionId);
    try {
      await applyRequestedSessionConfig(host, record, payload.config);
    } catch (error) {
      // guarded 是明确的授权选择，失败不得用缺省模式执行（上游 v4 A6b）：
      // 吞掉模式应用失败后仍提交首轮会让 guarded 静默退化。
      if (payload.config.mode === "guarded" || payload.firstInput?.mode === "guarded") {
        try {
          await host.closeSession(sessionId);
        } catch (closeError) {
          host.logger?.warn?.("v4 guarded draft cleanup failed", { sessionId, closeError });
        }
        throw error;
      }
      host.logger?.warn?.("v4 createSession config apply failed; session keeps runtime defaults", {
        error: error instanceof Error ? error.message : String(error),
        sessionId,
      });
    }
  }
  let firstInput:
    | {
        delivery: "startNow" | "queue" | "guide";
        inputId: string;
        messageId?: string;
      }
    | undefined;
  if (payload.firstInput) {
    // 附件命令面：firstInput.attachments（AttachmentRef → TurnAttachment）随首条发送。
    const record = requireRecord(host, sessionId);
    const admission = commandAdmissionOf(envelope);
    const durableAdmission =
      (await host.admitInputCommand?.(envelope, sessionId, admission)) ?? null;
    try {
      const attachments = await mapAttachmentRefsToTurnAttachments(
        record.app,
        payload.firstInput.attachments,
      );
      const intent = inputIntentMetadata(envelope, {
        text: payload.firstInput.text,
        requestedDelivery: "startNow",
        attachmentRefs: payload.firstInput.attachments,
        ...(payload.firstInput.source ? { source: payload.firstInput.source } : {}),
        ...resolveSubmittedExecutionState(record, payload.firstInput),
      });
      const started = await startPromptTurn(host, record, {
        content: payload.firstInput.text,
        inputId: envelope.commandId,
        intent,
        ...(attachments ? { attachments } : {}),
      });
      firstInput = {
        delivery: started.admission.kind === "queued" ? "queue" : "startNow",
        inputId: envelope.commandId,
        ...(started.messageId ? { messageId: started.messageId } : {}),
      };
    } catch (error) {
      if (durableAdmission) {
        try {
          await host.cancelInputCommand?.(
            sessionId,
            admission.queueItemId,
            "fault.command.inputRejected",
          );
        } catch (cancelError) {
          // 取消账本失败不能覆盖真正的首发失败；否则客户端会拿到错误的失败原因，
          // 而 admission 仍可在重启查询时按 discarded 收口，不会被误判为成功。
          host.logger?.warn?.("v4 createSession first input cancellation failed", {
            cancelError: cancelError instanceof Error ? cancelError.message : String(cancelError),
            inputError: error instanceof Error ? error.message : String(error),
            queueItemId: admission.queueItemId,
            sessionId,
          });
        }
      }
      throw error;
    }
  }
  return { type: "createSession", sessionId, ...(firstInput ? { input: firstInput } : {}) };
}

/**
 * renameSession：用户显式重命名 → core runtime.setCustomSessionTitle。
 * - titleSource=custom 的粘性（此后自动标题生成被 custom_title 短路跳过）由 core 保证
 *   （core/src/runtime/methods/session-title.ts），handler 不重复实现。
 * - traceContext 透传会话根 traceContext（record 窄视图字段）：重命名归属该会话的
 *   任务链，不另起 trace（可观测性纪律）。
 * - 不做 legacy 广播：core 发 SessionTitleUpdated 事件，经 gateway 投影收口，
 *   v4 消费者由此感知标题变更。
 */
async function renameSession(
  host: V4CommandCoreHost,
  envelope: CommandEnvelope,
): Promise<CommandResult | undefined> {
  const payload = envelope.payload as CommandPayloadMap["renameSession"];
  const record = requireRecord(host, envelope.sessionId);
  // 注意：方法必须经 runtime 调用（不可解构，实现依赖 this 绑定，见 methods/index.ts 挂载方式）。
  await record.app.runtime.setCustomSessionTitle({
    title: payload.title,
    traceContext: record.traceContext,
  });
  return undefined;
}

/**
 * deleteSession：语义 = closeSession（关闭 + 清理运行时资源），非真删 record——
 * message 库无删除 API，与旧协议路径一致（旧协议的“删除”同样只是 close，历史仍在库里，
 * 只是不再出现在活跃注册表）。
 * 会话注册表仍归宿主，实际关闭走 host.closeSession 过渡钩子（归宿：v4 自持会话注册表，见 ../types.ts）。
 */
async function deleteSession(
  host: V4CommandCoreHost,
  envelope: CommandEnvelope,
): Promise<CommandResult | undefined> {
  const record = requireRecord(host, envelope.sessionId);
  if (!host.closeSession) {
    // 关闭不能静默降级：钩子缺失说明 binder 接线不完整，直接失败（ACK failed）。
    throw new Error("v4 deleteSession requires host.closeSession capability");
  }
  await host.closeSession(record.app.sessionId);
  return undefined;
}

// 对话分享已下线：discardSharedContext 命令已删除
// （specs/conversation-share-removal.md 2.2）。

/**
 * closeSession（M2-2 裁决 2026-10-28：close ≠ delete 两语义并存，spec
 * specs/m2-2-session-control.md §2.3）：close = 终止/归档 snapshot 写入
 * （关闭运行时 + 清通道），与 deleteSession 共用 host.closeSession 过渡钩子，
 * 差异只在 expectedPersistence 条件断言——payload 期望档与 record.persistence
 * 不匹配时 graceful no-op（typed result closed:false，不断言失败不抛错，对齐
 * 旧 shouldCloseSessionForExpectedPersistence/{closed:false} 语义）。
 */
async function closeSession(
  host: V4CommandCoreHost,
  envelope: CommandEnvelope,
): Promise<CommandResult | undefined> {
  const payload = envelope.payload as CommandPayloadMap["closeSession"];
  const record = requireRecord(host, envelope.sessionId);
  if (
    payload.expectedPersistence !== undefined &&
    record.persistence !== payload.expectedPersistence
  ) {
    // 连接切换与跨端首发可能并发；条件关闭必须在 record 上原子判断（legacy 注释原意），
    // 不匹配 = 不关闭，不是错误。
    return { type: "closeSession", closed: false };
  }
  if (!host.closeSession) {
    // 与 deleteSession 同一纪律：钩子缺失 = binder 接线不完整，直接失败（ACK failed）。
    throw new Error("v4 closeSession requires host.closeSession capability");
  }
  await host.closeSession(record.app.sessionId);
  return { type: "closeSession", closed: true };
}

export const sessionMgmtHandlers = {
  createSession,
  renameSession,
  deleteSession,
  closeSession,
};
