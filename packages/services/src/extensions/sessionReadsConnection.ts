// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；B1-d 会话读连接的作用域与镜像订阅生命周期（§17.5）。
import type { IDisposable } from "@acode/rpc";
import { EXTENSION_API_VERSION, ExtensionError } from "@acode/shared/extension-host";
import { V4_WIRE_PROTOCOL_VERSION } from "@acode/shared/acode-protocol-v4";
import type { ServiceLogger } from "#src/logger/serviceLogger.js";
import type { IACodeAgentService } from "#src/acode-agent/acodeAgent.js";
import {
  createACodeAgentConnectionScope,
  type ACodeAgentConnectionScope,
} from "#src/acode-agent/acodeAgentConnectionScope.js";
import {
  describe,
  workspaceKeyOf,
  type SessionReadMirror,
  type SessionReadRegistration,
  type SessionReadTarget,
} from "#src/extensions/sessionReadsTypes.js";
import {
  createSessionMirrorRuntime,
  type SessionMirrorRuntime,
} from "#src/extensions/sessionReadsMirror.js";

// 连接作用域属于一代扩展进程：detach 时 scope.dispose() 全部退订，插件重连后重订，
// 第一个事件是 reset。这里只管连接、帧流与镜像订阅；登记与上限在 sessionReads.ts。

export interface SessionReadConnection {
  gen: number;
  scope: ACodeAgentConnectionScope;
  ready: Promise<void>;
  /** 每个工作区一条帧流，按 topic 分给镜像。 */
  workspaces: Map<string, IDisposable[]>;
  runtime: IDisposable[];
}

export interface SessionReadConnectionRuntime {
  mirrorRuntime: SessionMirrorRuntime;
  connect(gen: number): SessionReadConnection;
  releaseConnection(reason: string): void;
  watchWorkspace(current: SessionReadConnection, target: SessionReadTarget): void;
  subscribe(mirror: SessionReadMirror, reason: string): void;
  resync(mirror: SessionReadMirror, reason: string): void;
  closeMirror(mirror: SessionReadMirror, unsubscribe: boolean): void;
}

export function createSessionReadConnectionRuntime(options: {
  agent: IACodeAgentService | undefined;
  currentGen(): number | null;
  mirrors: Map<string, SessionReadMirror>;
  registrations: Set<SessionReadRegistration>;
  logger: Pick<ServiceLogger, "debug" | "info" | "warn">;
}): SessionReadConnectionRuntime {
  const { logger, mirrors, registrations } = options;
  let connection: SessionReadConnection | null = null;

  const unsubscribeQuietly = async (
    current: SessionReadConnection,
    target: SessionReadTarget,
    subscriptionId: string,
  ) => {
    try {
      await current.scope.service.unsubscribeConversationV4({
        workspacePath: target.workspacePath,
        ...(target.workspaceIdentity ? { workspaceIdentity: target.workspaceIdentity } : {}),
        subscriptionId,
      });
    } catch (error) {
      logger.debug(undefined, `session mirror unsubscribe failed (${describe(error)})`);
    }
  };

  /** 释放镜像。unsubscribe 为 false 时由 scope.dispose() 统一退订（换代）。 */
  function closeMirror(mirror: SessionReadMirror, unsubscribe: boolean): void {
    if (mirror.phase === "closed") return;
    const subscriptionId = mirror.subscriptionId;
    mirror.phase = "closed";
    mirror.attempt += 1;
    mirror.assembler.clear();
    mirror.snapshot = null;
    mirrors.delete(mirror.key);
    if (unsubscribe && connection && subscriptionId) {
      void unsubscribeQuietly(connection, mirror.target, subscriptionId);
    }
    logger.info(undefined, `session mirror released session=${mirror.target.sessionId}`);
  }

  /** 镜像不能恢复：它的订阅都以 unavailable 结束，镜像释放。 */
  function failMirror(mirror: SessionReadMirror, reason: string): void {
    logger.warn(undefined, `session mirror failed session=${mirror.target.sessionId} (${reason})`);
    const error = new ExtensionError("unavailable", "the session is not available to read");
    for (const registration of mirror.registrations) {
      registration.disposed = true;
      registrations.delete(registration);
      registration.fail(error);
    }
    mirror.registrations.clear();
    closeMirror(mirror, true);
  }

  const mirrorRuntime = createSessionMirrorRuntime({
    logger,
    resync: (mirror, reason) => resync(mirror, reason),
    failMirror: (mirror, reason) => failMirror(mirror, reason),
  });

  function subscribe(mirror: SessionReadMirror, reason: string): void {
    const current = connection;
    if (!current || mirror.phase === "closed") return;
    mirror.attempt += 1;
    const attempt = mirror.attempt;
    mirror.phase = "subscribing";
    mirror.subscriptionId = null;
    mirror.assembler.clear();
    void (async () => {
      await current.ready;
      const result = await current.scope.service.subscribeConversationV4({
        workspacePath: mirror.target.workspacePath,
        ...(mirror.target.workspaceIdentity
          ? { workspaceIdentity: mirror.target.workspaceIdentity }
          : {}),
        sessionId: mirror.target.sessionId,
        visibility: "background",
      });
      if (attempt !== mirror.attempt || mirror.phase === "closed" || connection !== current) {
        void unsubscribeQuietly(current, mirror.target, result.ack.subscriptionId);
        return;
      }
      mirror.subscriptionId = result.ack.subscriptionId;
      logger.info(
        undefined,
        `session mirror subscribed session=${mirror.target.sessionId} connectionId=extension-host:${current.gen} mode=${result.ack.mode} (${reason})`,
      );
    })().catch((error: unknown) => {
      if (attempt !== mirror.attempt || mirror.phase === "closed" || connection !== current) return;
      failMirror(mirror, `subscribe failed: ${describe(error)}`);
    });
  }

  function resync(mirror: SessionReadMirror, reason: string): void {
    const current = connection;
    const subscriptionId = mirror.subscriptionId;
    if (!current || mirror.phase !== "live" || !subscriptionId) return;
    mirror.phase = "resyncing";
    const attempt = mirror.attempt;
    // 与 Renderer 相同：RPC 前先清掉这条路由的组装状态，迟到的旧残片照常丢弃。
    mirror.assembler.abort(mirror.topic, subscriptionId);
    logger.info(undefined, `session mirror resync session=${mirror.target.sessionId} (${reason})`);
    void current.scope.service
      .resyncConversationV4({
        workspacePath: mirror.target.workspacePath,
        ...(mirror.target.workspaceIdentity
          ? { workspaceIdentity: mirror.target.workspaceIdentity }
          : {}),
        subscriptionId,
        base: null,
        forceSnapshot: true,
      })
      .catch((error: unknown) => {
        if (attempt !== mirror.attempt || mirror.phase === "closed") return;
        failMirror(mirror, `resync failed: ${describe(error)}`);
      });
  }

  const connect = (gen: number): SessionReadConnection => {
    if (connection?.gen === gen) return connection;
    if (options.currentGen() !== gen) {
      throw new ExtensionError("cancelled", "the extension host generation changed");
    }
    const agent = options.agent;
    if (!agent) throw new ExtensionError("unavailable", "session reads are unavailable");
    releaseConnection("replaced");
    const connectionId = `extension-host:${gen}`;
    const scope = createACodeAgentConnectionScope(agent, {
      connectionId,
      clientMode: "web-remote-replayable",
    });
    const ready = (async () => {
      await scope.service.helloConversationV4();
      await scope.service.initializeConversationV4({
        kind: "clientHello",
        protocolVersion: V4_WIRE_PROTOCOL_VERSION,
        clientId: "extension-host",
        appVersion: `extension-host/${EXTENSION_API_VERSION}`,
      });
    })();
    void ready.catch(() => undefined);
    const next: SessionReadConnection = { gen, scope, ready, workspaces: new Map(), runtime: [] };
    // 运行时重启后旧订阅全部失效（scope 已忘掉 owner）：该工作区的镜像重新订阅，第一个事件是 reset。
    next.runtime.push(
      scope.service.onAgentRuntimeRestarted(({ workspaceKey }) => {
        for (const mirror of mirrors.values()) {
          if (workspaceKeyOf(mirror.target) === workspaceKey) subscribe(mirror, "runtime restarted");
        }
      }),
    );
    connection = next;
    logger.info(undefined, `session read connection open connectionId=${connectionId}`);
    return next;
  };

  function releaseConnection(reason: string): void {
    const current = connection;
    if (!current) return;
    connection = null;
    for (const mirror of mirrors.values()) closeMirror(mirror, false);
    for (const disposables of current.workspaces.values()) {
      for (const disposable of disposables) disposable.dispose();
    }
    for (const disposable of current.runtime) disposable.dispose();
    // scope.dispose() 向 CLI 退订本连接的全部订阅（与手机断开相同）。
    void current.scope.dispose().catch((error: unknown) => {
      logger.warn(undefined, `session read connection dispose failed (${describe(error)})`);
    });
    logger.info(
      undefined,
      `session read connection closed connectionId=extension-host:${current.gen} (${reason})`,
    );
  }

  /** 每个工作区只挂一次帧流；按 topic 交给镜像。 */
  function watchWorkspace(current: SessionReadConnection, target: SessionReadTarget): void {
    const key = workspaceKeyOf(target);
    if (current.workspaces.has(key)) return;
    const workspace = {
      workspacePath: target.workspacePath,
      ...(target.workspaceIdentity ? { workspaceIdentity: target.workspaceIdentity } : {}),
    };
    current.workspaces.set(key, [
      current.scope.service.onDynamicConversationFrame(workspace)((wire) => {
        for (const mirror of mirrors.values()) {
          if (mirror.topic === wire.topic && workspaceKeyOf(mirror.target) === key) {
            mirrorRuntime.acceptWire(mirror, wire);
          }
        }
      }),
    ]);
  }

  return {
    mirrorRuntime,
    connect,
    releaseConnection,
    watchWorkspace,
    subscribe,
    resync,
    closeMirror,
  };
}
