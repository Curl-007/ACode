// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；B1-d 会话读连接（§17.5）：登记、上限、解析与 readRows。
import type { AppSessionRef } from "@acode/session-control/contracts";
import {
  ExtensionError,
  MAX_SESSION_MIRRORS,
  MAX_SESSION_SUBSCRIPTIONS_PER_PLUGIN,
  type SessionConversationEvent,
  type SessionInteractionsEvent,
  type SessionListEvent,
  type SessionReadRowsInput,
  type SessionReadRowsResult,
  type SessionRowsEvent,
  type SessionTargetInput,
} from "@acode/shared/extension-host";
import type { ServiceLogger } from "#src/logger/serviceLogger.js";
import type { IACodeAgentService } from "#src/acode-agent/acodeAgent.js";
import type {
  CapabilityCallContext,
  CapabilitySubscription,
} from "#src/extensions/capabilityTypes.js";
import {
  createSessionListPump,
  type ExtensionTaskRowsSource,
} from "#src/extensions/sessionListPump.js";
import type { SessionsBackend } from "#src/extensions/sessionsBackend.js";
import {
  describe,
  mirrorKeyOf,
  newMirror,
  type SessionReadMirror,
  type SessionReadRegistration,
  type SessionReadTarget,
} from "#src/extensions/sessionReadsTypes.js";
import { createSessionReadConnectionRuntime } from "#src/extensions/sessionReadsConnection.js";

// 会话读连接（docs/plugins/extension-host.md §17.5，P3b）：插件是与手机同级的客户端，读走自己的连接。
//
//   ctx.sessions.onDidChangeRows({ sessionId }) ──► 网关（已查声明、协议、授权）
//       ├─ 上限：该插件的不同会话 ≤ 8，全局镜像 ≤ 32（limit-exceeded）
//       ├─ 解析：facade readSession(view: summary) → 会话引用（与模型工具同一份授权）
//       └─ 镜像（按会话共享）：scope（extension-host:<gen>，replayable）订阅 conversation topic，
//          snapshot → reset；deltas → apply 后的整行；断档 → forceSnapshot 重同步 → reset
//
// 连接作用域与镜像订阅在 sessionReadsConnection.ts，帧投影在 sessionReadsMirror.ts。
// ACode 差异：v4 没有 per-session lifecycle topic，会话停止时订阅以 unavailable 收敛；
// runtime restart 时旧订阅失效，该工作区的镜像重新订阅（第一个事件是 reset）。

export interface SessionReadsDeps {
  /** 连接作用域的底座：Window Host 的 IACodeAgentService（只在本进程内）。 */
  agent: IACodeAgentService | undefined;
  /** 解析会话目标走 facade（客户端类调用方，与 readSession 同一份授权与代际检查）。 */
  sessions: SessionsBackend;
  /** Window Host 控制器的任务投影；缺省时列表订阅报 unavailable。 */
  taskRows: ExtensionTaskRowsSource | undefined;
  /** 本机来源 id（会话引用的 sourceServerId）；没有会话 facade 时为 undefined。 */
  localSourceServerId(): string | undefined;
  /** 当前连接的扩展进程代际；没有连接时为 null。 */
  currentGen(): number | null;
  /**
   * 回答审批与切换权限模式的范围检查（§17.12）：会话不在调用方插件的项目里时抛 forbidden。
   * 只用于 interactions 一类的登记；缺省时这类登记一律 forbidden。
   */
  controlScope?(pluginId: string, session: AppSessionRef): Promise<void>;
  logger: Pick<ServiceLogger, "debug" | "info" | "warn">;
}

/** 一次性读取的结果：会话目标与当前交互（§17.12，回答与切换前的检查用）。 */
export interface SessionInteractionsRead {
  target: SessionReadTarget;
  event: SessionInteractionsEvent;
}

export interface SessionReads {
  readRows(
    call: CapabilityCallContext,
    input: SessionReadRowsInput,
  ): Promise<SessionReadRowsResult>;
  onDidChangeList(call: CapabilityCallContext): CapabilitySubscription<SessionListEvent>;
  onDidChangeConversation(
    call: CapabilityCallContext,
    input: SessionTargetInput,
  ): CapabilitySubscription<SessionConversationEvent>;
  onDidChangeRows(
    call: CapabilityCallContext,
    input: SessionTargetInput,
  ): CapabilitySubscription<SessionRowsEvent>;
  /** 插件项目里的会话：待处理的审批与提问、当前权限模式（§17.12）。 */
  onDidChangeInteractions(
    call: CapabilityCallContext,
    input: SessionTargetInput,
  ): CapabilitySubscription<SessionInteractionsEvent>;
  /**
   * 读一次当前交互（同样经范围检查）：会话已有镜像时直接取，没有时临时挂一个、拿到快照就释放
   * （计入每插件的会话上限）。换代或断开时以 cancelled 结束。
   */
  readInteractions(call: CapabilityCallContext, sessionId: string): Promise<SessionInteractionsRead>;
  /** 换代或断开：释放连接作用域与全部镜像。 */
  detach(): void;
  dispose(): void;
}

export function createSessionReads(deps: SessionReadsDeps): SessionReads {
  const { logger } = deps;
  const list = createSessionListPump({
    taskRows: deps.taskRows,
    localSourceServerId: deps.localSourceServerId,
    logger,
  });
  const mirrors = new Map<string, SessionReadMirror>();
  const registrations = new Set<SessionReadRegistration>();
  const connections = createSessionReadConnectionRuntime({
    agent: deps.agent,
    currentGen: deps.currentGen,
    mirrors,
    registrations,
    logger,
  });

  // —— 登记：上限、解析、挂到镜像 ——

  /** 会话目标经 facade 解析：与 sessions.readSession 同一份授权与代际检查，只读本机来源。 */
  const resolve = async (
    call: CapabilityCallContext,
    sessionId: string,
    capabilityId: string,
    kind?: SessionReadRegistration["kind"],
  ): Promise<SessionReadTarget> => {
    // 交互一类的能力是写档：解析会话只是读，按 readSession 走（不写审计行；审计由调用方的写动作写一次）。
    const runAs = kind === "interactions" ? "sessions.readSession" : capabilityId;
    const result = await deps.sessions.run(call, runAs, (ctx, control) =>
      control.readSession(ctx, { sessionId, view: "summary" }),
    );
    if (result.view !== "summary") throw new ExtensionError("internal", "unexpected session view");
    const session = result.summary.session as AppSessionRef;
    if (session.kind !== "app" || session.sourceServerId !== deps.localSourceServerId()) {
      throw new ExtensionError("forbidden", "only sessions on this device can be read");
    }
    // 交互与权限模式只对插件项目里的会话开放（§17.12）：在挂镜像之前检查。
    if (kind === "interactions") {
      if (!deps.controlScope) {
        throw new ExtensionError("forbidden", "session approvals are not available");
      }
      await deps.controlScope(call.pluginId, session);
    }
    return {
      workspacePath: session.workspacePath,
      ...(session.workspaceIdentity ? { workspaceIdentity: session.workspaceIdentity } : {}),
      sessionId: session.sessionId,
    };
  };

  const attach = (
    registration: SessionReadRegistration,
    target: SessionReadTarget,
    gen: number,
  ) => {
    const current = connections.connect(gen);
    const key = mirrorKeyOf(target);
    let mirror = mirrors.get(key);
    if (!mirror) {
      if (mirrors.size >= MAX_SESSION_MIRRORS) {
        throw new ExtensionError(
          "limit-exceeded",
          `at most ${MAX_SESSION_MIRRORS} sessions can be read at the same time`,
        );
      }
      mirror = newMirror(target);
      mirrors.set(key, mirror);
      connections.watchWorkspace(current, target);
      connections.subscribe(mirror, `first listener plugin=${registration.pluginId}`);
    }
    registration.mirror = mirror;
    mirror.registrations.add(registration);
    // 镜像已有快照：新的监听先收当前值（与镜像第一次收到快照时相同）。
    connections.mirrorRuntime.deliverCurrent(mirror, registration);
  };

  const release = (registration: SessionReadRegistration) => {
    if (registration.disposed) return;
    registration.disposed = true;
    registrations.delete(registration);
    const mirror = registration.mirror;
    if (!mirror) return;
    mirror.registrations.delete(registration);
    if (mirror.registrations.size === 0) connections.closeMirror(mirror, true);
  };

  /**
   * 登记一个监听：上限按插件的不同会话数算（会话状态、行与交互合计），在解析前同步检查；
   * 解析（含范围检查）成功后挂到镜像。失败时以 fail 结束。返回登记（已失败时为 null）。
   */
  const admitRegistration = (
    call: CapabilityCallContext,
    input: SessionTargetInput,
    kind: SessionReadRegistration["kind"],
    capabilityId: string,
    listener: (event: never) => void,
    fail: (error: ExtensionError) => void,
    oneShot = false,
  ): SessionReadRegistration | null => {
    const sessions = new Set(
      [...registrations]
        .filter((entry) => entry.pluginId === call.pluginId)
        .map((entry) => entry.sessionId),
    );
    if (!sessions.has(input.sessionId) && sessions.size >= MAX_SESSION_SUBSCRIPTIONS_PER_PLUGIN) {
      fail(
        new ExtensionError(
          "limit-exceeded",
          `at most ${MAX_SESSION_SUBSCRIPTIONS_PER_PLUGIN} sessions per plugin can be subscribed`,
        ),
      );
      return null;
    }
    const registration: SessionReadRegistration = {
      pluginId: call.pluginId,
      sessionId: input.sessionId,
      kind,
      ...(oneShot ? { oneShot } : {}),
      listener,
      fail,
      mirror: null,
      disposed: false,
    };
    registrations.add(registration);
    void resolve(call, input.sessionId, capabilityId, kind)
      .then((target) => {
        if (registration.disposed) return;
        attach(registration, target, call.gen);
      })
      .catch((error: unknown) => {
        if (registration.disposed) return;
        registration.disposed = true;
        registrations.delete(registration);
        fail(
          error instanceof ExtensionError
            ? error
            : new ExtensionError("unavailable", "the session is not available to read"),
        );
      });
    return registration;
  };

  const register =
    <E>(kind: SessionReadRegistration["kind"], capabilityId: string) =>
    (call: CapabilityCallContext, input: SessionTargetInput): CapabilitySubscription<E> =>
    (listener, fail) => {
      const registration = admitRegistration(
        call,
        input,
        kind,
        capabilityId,
        listener as (event: never) => void,
        fail,
      );
      return { dispose: () => (registration ? release(registration) : undefined) };
    };

  return {
    async readRows(call, input) {
      const target = await resolve(call, input.sessionId, "sessions.readRows");
      const current = connections.connect(call.gen);
      try {
        await current.ready;
        const result = await current.scope.service.conversationRowsRangeV4({
          workspacePath: target.workspacePath,
          ...(target.workspaceIdentity ? { workspaceIdentity: target.workspaceIdentity } : {}),
          sessionId: target.sessionId,
          ...(input.beforeRowId !== undefined ? { beforeRowId: input.beforeRowId } : {}),
          limit: input.limit,
        });
        return {
          logEpoch: result.atLogEpoch,
          revision: result.atRevision,
          rows: result.rows,
          hasMore: result.hasMore,
        };
      } catch (error) {
        // 原始错误文本可能带路径：日志与扩展都只拿错误码。
        logger.warn(undefined, `sessions.readRows failed (${describe(error)})`);
        throw new ExtensionError("unavailable", "the session rows are not available to read");
      }
    },
    onDidChangeList: (call) => list.subscribe(call.pluginId),
    onDidChangeConversation: register<SessionConversationEvent>(
      "conversation",
      "sessions.onDidChangeConversation",
    ),
    onDidChangeRows: register<SessionRowsEvent>("rows", "sessions.onDidChangeRows"),
    onDidChangeInteractions: register<SessionInteractionsEvent>(
      "interactions",
      "sessions.onDidChangeInteractions",
    ),
    readInteractions(call, sessionId) {
      // 临时挂一个交互登记：第一个事件就是当前值（镜像已有快照时立刻到，没有时等首个快照），拿到就释放。
      return new Promise<SessionInteractionsRead>((resolveRead, rejectRead) => {
        let settled = false;
        let registration: SessionReadRegistration | null = null;
        const finish = (outcome: () => void) => {
          if (settled) return;
          settled = true;
          if (registration) release(registration);
          outcome();
        };
        registration = admitRegistration(
          call,
          { sessionId },
          "interactions",
          "sessions.resolveInteraction",
          ((event: SessionInteractionsEvent) => {
            const target = registration?.mirror?.target;
            finish(() =>
              target
                ? resolveRead({ target: { ...target }, event })
                : rejectRead(
                    new ExtensionError("unavailable", "the session is not available to read"),
                  ),
            );
          }) as (event: never) => void,
          (error) => finish(() => rejectRead(error)),
          true,
        );
        // 登记时同步失败（上限）：fail 已经结束了这次读取；镜像已有快照时首个事件也是同步到达的。
        if (settled && registration) release(registration);
      });
    },
    detach() {
      // 网关的订阅随 RPC 服务端一起释放；这里先清登记，再释放镜像与作用域。
      // 一次性读取没有 RPC 订阅兜底：以 cancelled 结束，调用方据此报告换代。
      for (const registration of registrations) {
        registration.disposed = true;
        if (registration.oneShot) {
          registration.fail(
            new ExtensionError("cancelled", "the extension host generation changed"),
          );
        }
      }
      registrations.clear();
      connections.releaseConnection("extension host detached");
    },
    dispose() {
      this.detach();
      list.dispose();
    },
  };
}
