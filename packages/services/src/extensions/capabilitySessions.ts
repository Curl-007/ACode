// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；B1-d 会话能力处理函数。读/写都经 sessionsBackend
// （与模型的会话控制工具同一份 facade）；订阅类能力与行分页经 sessionReads（连接镜像，
// §17.5）。回答审批/切换模式经 sessionControls（§17.12），走界面同一套 V4 命令。
import type { AppSessionControl, AppTrustedContext } from "@acode/session-control/contracts";
import {
  ExtensionError,
  type CapabilityId,
  type CapabilityInput,
  type CapabilityOutput,
  type ExtensionCapabilityTable,
} from "@acode/shared/extension-host";
import type { CapabilityCallContext, CapabilitySubscription } from "#src/extensions/capabilityTypes.js";
import type { SessionsBackend, SessionAuditDetails } from "#src/extensions/sessionsBackend.js";
import type { SessionReads } from "#src/extensions/sessionReads.js";
import type { SessionControls } from "#src/extensions/sessionControls.js";
import type { PluginProjects } from "#src/extensions/pluginProjects.js";
import { EXTENSION_FULL_ACCESS_MODE } from "@acode/shared/extension-host";

/** 会话读连接缺席时，订阅类与行分页会话能力统一以 unavailable 结束（不伪造事件）。 */
const PROJECTION_UNAVAILABLE = "session projections are not available in this build";
/** 交互控制缺席时，回答审批与切换权限模式统一以 unavailable 结束（不伪造成功）。 */
const INTERACTION_UNAVAILABLE = "interaction answers are not available in this build";

/** 由 sessionsBackend 支撑的会话能力 id 闭集。 */
type SessionFacadeCapabilityId =
  | "sessions.listProjects"
  | "sessions.listSessions"
  | "sessions.readSession"
  | "sessions.waitSessions"
  | "sessions.createSession"
  | "sessions.forkSession"
  | "sessions.sendToSession"
  | "sessions.interruptSession"
  | "sessions.renameSession"
  | "sessions.openSession"
  | "sessions.setSessionArchived"
  | "sessions.setSessionPinned";

type SessionProjectionCapabilityId =
  | "sessions.readRows"
  | "sessions.onDidChangeList"
  | "sessions.onDidChangeConversation"
  | "sessions.onDidChangeRows"
  | "sessions.onDidChangeInteractions";

type SessionInteractionCapabilityId = "sessions.resolveInteraction" | "sessions.setPermissionMode";

export type SessionCapabilityId =
  | SessionFacadeCapabilityId
  | SessionProjectionCapabilityId
  | SessionInteractionCapabilityId;

type SessionIds = SessionCapabilityId & CapabilityId;

/**
 * 会话能力处理函数表：形状直接取自能力表（call → Promise，subscribe → 订阅函数），
 * 与网关的 CapabilityHandlerMap 合并时无需再断言。
 */
export type SessionCapabilityHandlers = {
  [K in SessionIds]: ExtensionCapabilityTable[K]["kind"] extends "call"
    ? (
        input: CapabilityInput<K>,
        call: CapabilityCallContext,
      ) => Promise<CapabilityOutput<K>>
    : (
        input: CapabilityInput<K>,
        call: CapabilityCallContext,
      ) => CapabilitySubscription<CapabilityOutput<K>>;
};

interface SessionCallOptions {
  details?(input: unknown): SessionAuditDetails;
}

export function createSessionCapabilityHandlers(deps: {
  sessions: SessionsBackend;
  /** B1-d 会话读连接：列表泵、按会话共享的镜像与 readRows；缺席时显式 unavailable。 */
  reads?: SessionReads;
  /** B1-d 交互控制（§17.12）：回答审批与切换权限模式；缺席时显式 unavailable。 */
  controls?: SessionControls;
  /** B1-d 插件项目（§17.4）：createSession 不带 project 时放进插件项目。 */
  pluginProjects?: Pick<PluginProjects, "ensure" | "projectIds">;
}): SessionCapabilityHandlers {
  const projectionUnavailable = () => {
    throw new ExtensionError("unavailable", PROJECTION_UNAVAILABLE);
  };
  const reads = deps.reads;
  const controls = deps.controls;
  const interactionUnavailable = () => {
    throw new ExtensionError("unavailable", INTERACTION_UNAVAILABLE);
  };

  /**
   * 统一的 facade 调用：能力 id 决定档位、wait 上限与审计；input 原样进审计
   * （审计只取身份、目标与长度，不写正文）。
   */
  const handler =
    (
      capabilityId: SessionFacadeCapabilityId,
      invoke: (ctx: AppTrustedContext, control: AppSessionControl, input: never) => Promise<unknown>,
      options: SessionCallOptions = {},
    ) =>
    (input: unknown, context: CapabilityCallContext): Promise<unknown> =>
      deps.sessions.run(
        context,
        capabilityId,
        (ctx, control) => invoke(ctx, control, input as never),
        input,
        options.details?.(input),
      );

  const handlers = {
    "sessions.listProjects": handler("sessions.listProjects", (ctx, control) =>
      control.listProjects(ctx, {}),
    ),
    "sessions.listSessions": handler("sessions.listSessions", (ctx, control, input) =>
      control.listSessions(ctx, input),
    ),
    "sessions.readSession": handler("sessions.readSession", (ctx, control, input) =>
      control.readSession(ctx, input),
    ),
    "sessions.waitSessions": handler("sessions.waitSessions", (ctx, control, input) =>
      control.waitSessions(ctx, input),
    ),
    "sessions.readRows": reads ? reads.readRows : projectionUnavailable,
    "sessions.onDidChangeList": reads ? reads.onDidChangeList : projectionUnavailable,
    "sessions.onDidChangeConversation": reads
      ? reads.onDidChangeConversation
      : projectionUnavailable,
    "sessions.onDidChangeRows": reads ? reads.onDidChangeRows : projectionUnavailable,
    "sessions.onDidChangeInteractions": reads
      ? reads.onDidChangeInteractions
      : projectionUnavailable,
    "sessions.resolveInteraction": controls
      ? (input: CapabilityInput<"sessions.resolveInteraction">, call: CapabilityCallContext) =>
          controls.resolveInteraction(call, input)
      : interactionUnavailable,
    "sessions.setPermissionMode": controls
      ? (input: CapabilityInput<"sessions.setPermissionMode">, call: CapabilityCallContext) =>
          controls.setPermissionMode(call, input)
      : interactionUnavailable,
    // 不带 project 时先找（或新建）插件项目，再按带 project 的普通调用进 facade（§17.4）。
    // 带 mode 时（§17.12）：只能建在插件项目里，完全访问另要 sessions.fullAccess。
    "sessions.createSession": (
      input: CapabilityInput<"sessions.createSession">,
      call: CapabilityCallContext,
    ) =>
      deps.sessions.run(
        call,
        "sessions.createSession",
        async (ctx, control) => {
          if (input.mode === EXTENSION_FULL_ACCESS_MODE) controls?.assertFullAccess(call.pluginId);
          if (input.mode && input.project) {
            const allowed = await deps.pluginProjects?.projectIds(call.pluginId);
            if (!allowed?.has(input.project.projectId))
              throw new ExtensionError(
                "forbidden",
                "a permission mode can only be chosen for sessions in the plugin's project",
              );
          }
          // 不带 project 时放进插件项目（§17.4）：没有插件项目后端就明确报 unavailable，
          // 不退化成「随便找个工作区建会话」。
          const project =
            input.project ??
            (deps.pluginProjects
              ? await deps.pluginProjects.ensure(call.pluginId)
              : (() => {
                  throw new ExtensionError(
                    "unavailable",
                    "creating a session without a project is unavailable",
                  );
                })());
          return control.createSession(ctx, { ...input, project });
        },
        input,
      ),
    "sessions.forkSession": handler("sessions.forkSession", (ctx, control, input) =>
      control.forkSession(ctx, input),
    ),
    "sessions.sendToSession": handler("sessions.sendToSession", (ctx, control, input) =>
      control.sendToSession(ctx, input),
    ),
    "sessions.interruptSession": handler("sessions.interruptSession", (ctx, control, input) =>
      control.interruptSession(ctx, input),
    ),
    "sessions.renameSession": handler("sessions.renameSession", (ctx, control, input) =>
      control.renameSession(ctx, input),
    ),
    "sessions.openSession": handler("sessions.openSession", (ctx, control, input) =>
      control.openSession(ctx, input),
    ),
    "sessions.setSessionArchived": handler(
      "sessions.setSessionArchived",
      (ctx, control, input) => control.setSessionArchived(ctx, input),
    ),
    "sessions.setSessionPinned": handler("sessions.setSessionPinned", (ctx, control, input) =>
      control.setSessionPinned(ctx, input),
    ),
  };
  // 入参已由网关按能力表 schema 校验；这里只把实现体收口到表推导的形状。
  return handlers as unknown as SessionCapabilityHandlers;
}
