// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；B1-d 起按能力表 grant/protocol 做声明与授权复查。
import type { IDisposable } from "@acode/rpc";
import {
  ExtensionError,
  capabilityCallInputSchema,
  capabilitySubscribeInputSchema,
  getCapabilityDef,
  isExtensionError,
  type CapabilityInput,
  type CapabilityOutput,
  type CapabilitySubscriptionMessage,
  type ExtensionCapabilityTable,
  type CapabilityId,
  type ExtensionGrant,
  type ExtensionProtocols,
  type IExtensionWindowChannel,
  EXTENSION_PROTOCOL_VERSIONS,
  grantsCover,
  isProtocolCompatible,
} from "@acode/shared/extension-host";
import type { ServiceLogger } from "#src/logger/serviceLogger.js";
import type { WorkbenchState } from "#src/extensions/workbenchState.js";
import type { EnvState } from "#src/extensions/envState.js";
import type { ExtensionDraftRelay } from "#src/extensions/draftRelay.js";
import type { GrantRequestRelay } from "#src/extensions/grantRequestRelay.js";
import type { NotificationRelay } from "#src/extensions/notificationRelay.js";
import type { SettingsBackend } from "#src/extensions/settingsBackend.js";
import type { ExtensionViewRelay } from "#src/extensions/viewRelay.js";
import type { ContextPump } from "#src/extensions/contextPump.js";
import type { GenerationPump } from "#src/extensions/generationPump.js";
import type { ModelsBackend } from "#src/extensions/modelsBackend.js";
import type { SessionCapabilityHandlers } from "#src/extensions/capabilitySessions.js";

// 能力网关：插件访问 App 的唯一入口。
// 收到 call / subscribe 后依次：查表 → 按 input 校验 → 分派。
// 新增一个能力只改两处：协议里的能力表加一行，这里的处理函数表加一项。

export interface CapabilityCallContext {
  pluginId: string;
  /** 连接代际：处理函数据此构造 fence，旧代际的在途调用不当作新代际的调用。 */
  gen: number;
}

/**
 * 能力准入的插件事实来源（授权记录的 owner）：静态表给出声明档位与协议版本，
 * grantsStore 给出用户授予。两者都按 pluginId 现查，不缓存第二份。
 */
/** 网关只读的两份静态声明事实（静态表是 owner，网关不缓存）。 */
export interface ExtensionDeclarationFacts {
  grants: readonly ExtensionGrant[];
  protocols: ExtensionProtocols;
}

export interface CapabilityAdmission {
  /** 插件当前静态声明（合法、兼容的 extension）；插件不在表里或不可运行时为 undefined。 */
  extension(pluginId: string): ExtensionDeclarationFacts | undefined;
  /** 用户授予的档位是否覆盖 needed。 */
  covers(pluginId: string, needed: ExtensionGrant): boolean;
}

/** 订阅后端：返回的函数登记 listener，结束错误经 onError 上抛（信封 error）。 */
export type CapabilitySubscription<T> = (
  listener: (event: T) => void,
  onError: (error: unknown) => void,
) => IDisposable;

export type CapabilityHandler<K extends CapabilityId> =
  ExtensionCapabilityTable[K]["kind"] extends "call"
    ? (input: CapabilityInput<K>, call: CapabilityCallContext) => Promise<CapabilityOutput<K>>
    : (
        input: CapabilityInput<K>,
        call: CapabilityCallContext,
      ) => CapabilitySubscription<CapabilityOutput<K>>;

/** 处理函数表：少写一个能力就编译失败。 */
export type CapabilityHandlerMap = { [K in CapabilityId]: CapabilityHandler<K> };

/** 处理函数按后端分派：调现有服务（settings）、Renderer 报告（env/workbench）、视图中转（views.open）。 */
export interface CapabilityBackends {
  workbench: WorkbenchState;
  env: EnvState;
  settings: SettingsBackend;
  views: ExtensionViewRelay;
  context: ContextPump;
  generation: GenerationPump;
  models: ModelsBackend;
  /** B1-d：会话能力处理函数（读/写/交互经 sessionsBackend，订阅类显式 unavailable）。 */
  sessions: SessionCapabilityHandlers;
  /** B1-d 剩余批：workbench.startDraft 的 Renderer 中继。 */
  drafts: ExtensionDraftRelay;
  /** B1-d 剩余批：grants.request 的 Renderer 中继。 */
  grantRequests: GrantRequestRelay;
  /** B1-d 剩余批：notifications.show 的 Renderer 中继。 */
  notifications: NotificationRelay;
}

export function createCapabilityHandlers(backends: CapabilityBackends): CapabilityHandlerMap {
  return {
    "context.get": (input) => backends.context.get(input.sessionId),
    "context.onDidChange": () => backends.context.onDidChange,
    "models.onDidGenerate": () => backends.generation.onDidGenerate,
    "models.list": () => backends.models.list(),
    // 屏幕上的会话：owner 是 Renderer 的 workbench 报告，Window Host 只持最近一份。
    "workbench.visibleSessions": async () => backends.workbench.sessions(),
    // 订阅后的第一个事件是整份列表（重新订阅也一样），之后只在列表变化时推。
    "workbench.onDidChange": () => (listener) => {
      listener({ sessions: backends.workbench.sessions() });
      return backends.workbench.onDidChangeSessions((sessions) => listener({ sessions }));
    },
    // 请 Renderer 开预填草稿并等回执（上游 §18.1 H2）；插件 id 只用于日志归因。
    "workbench.startDraft": (input, call) => backends.drafts.requestStart(call.pluginId, input),
    // 语言只在 Renderer：还没有报告过时没有可信的值，按 host-unavailable 处理（与 views.open 相同）。
    "env.get": async () => {
      const env = backends.env.current();
      if (!env)
        throw new ExtensionError("host-unavailable", "no window has reported the app environment");
      return env;
    },
    // 订阅后的第一个事件是当前值（已报告过时），之后只在变化时推。
    "env.onDidChange": () => (listener) => {
      const env = backends.env.current();
      if (env) listener(env);
      return backends.env.onDidChange(listener);
    },
    // 只给调用方自己的插件：插件 id 来自网关，入参里没有。
    ...backends.sessions,
    "settings.get": (_input, call) => backends.settings.get(call.pluginId),
    "settings.onDidChange": (_input, call) => backends.settings.onDidChange(call.pluginId),
    // settings.update 仍明确 unavailable（要 Renderer 侧设置写入面与用户配置校验链）。
    "settings.update": async () => {
      throw new ExtensionError("unavailable", "settings updates are not available in this build");
    },
    // 只问调用方自己的插件：插件 id 来自网关，入参里没有。
    "grants.request": (_input, call) => backends.grantRequests.request(call.pluginId),
    // 网关已查 notifications 档位；插件 id 来自网关。
    "notifications.show": (input, call) => backends.notifications.show(call.pluginId, input),
    "views.open": (input, call) => backends.views.requestOpen(call.pluginId, input),
  } satisfies CapabilityHandlerMap;
}

/** 一条连接（一代扩展进程）上的网关。gen 来自连接本身。 */
export function createCapabilityGateway(
  handlers: CapabilityHandlerMap,
  logger: Pick<ServiceLogger, "debug">,
  gen: number,
  admission?: CapabilityAdmission,
): IExtensionWindowChannel {
  const admit = (raw: unknown, kind: "call" | "subscribe") => {
    const parsed = (
      kind === "call" ? capabilityCallInputSchema : capabilitySubscribeInputSchema
    ).safeParse(raw);
    if (!parsed.success) throw new ExtensionError("invalid-input", parsed.error.message);
    const { pluginId, capabilityId, input } = parsed.data;
    const def = getCapabilityDef(capabilityId);
    if (!def || def.kind !== kind) {
      throw new ExtensionError("not-declared", `unknown capability: ${capabilityId}`);
    }
    const checked = def.input.safeParse(input);
    if (!checked.success) {
      throw new ExtensionError("invalid-input", `${capabilityId}: ${checked.error.message}`);
    }
    // 授权与协议复查：声明（否则 not-declared）→ 协议版本（否则 incompatible）→ 用户授予
    // （否则 not-granted）。none 档位不查授权，但仍要求插件可运行。
    const extension = admission?.extension(pluginId);
    if (admission) {
      if (!extension) throw new ExtensionError("not-declared", `plugin ${pluginId} is not active`);
      if (def.protocol && !isProtocolCompatible(extension.protocols, def.protocol)) {
        throw new ExtensionError(
          "incompatible",
          `${capabilityId} requires protocol ${def.protocol} v${EXTENSION_PROTOCOL_VERSIONS[def.protocol]}`,
        );
      }
      if (def.grant !== "none") {
        if (!extension.grants.some((grant) => grantsCover([grant], def.grant))) {
          throw new ExtensionError("not-declared", `${def.grant} is not declared`);
        }
        if (!admission.covers(pluginId, def.grant)) {
          throw new ExtensionError("not-granted", `${def.grant} is not granted`);
        }
      }
    }
    // 调用按 debug 记一行（不含入参）。
    if (kind === "call") {
      logger.debug(undefined, `audit call ${capabilityId} plugin=${pluginId} gen=${gen}`);
    }
    const handler = (handlers as Record<string, unknown>)[capabilityId];
    if (typeof handler !== "function") {
      throw new ExtensionError("internal", `capability has no handler: ${capabilityId}`);
    }
    return {
      handler: handler as (input: unknown, call: CapabilityCallContext) => unknown,
      input: checked.data,
      pluginId,
      capabilityId,
    };
  };
  const toMessage = (error: unknown, capabilityId: string): CapabilitySubscriptionMessage => {
    if (isExtensionError(error)) return { kind: "error", code: error.code, message: error.message };
    // 原始错误文本可能带路径：只交给扩展固定文案。
    return { kind: "error", code: "internal", message: `${capabilityId} failed` };
  };
  return {
    async call(raw) {
      const { handler, input, pluginId } = admit(raw, "call");
      return handler(input, { pluginId, gen });
    },
    // 事件是信封：准入被拒、后端 fail 都以一条 error 结束这次订阅。
    onDynamicSubscribe(raw) {
      return (listener) => {
        const label = (() => {
          const parsed = capabilitySubscribeInputSchema.safeParse(raw);
          return parsed.success
            ? `${parsed.data.capabilityId} plugin=${parsed.data.pluginId} gen=${gen}`
            : `invalid gen=${gen}`;
        })();
        let admitted: ReturnType<typeof admit>;
        try {
          admitted = admit(raw, "subscribe");
        } catch (error) {
          const message = toMessage(error, "subscription");
          logger.debug(
            undefined,
            `subscription rejected ${label} ${message.kind === "error" ? message.code : ""}`,
          );
          listener(message);
          return { dispose() {} };
        }
        const { handler, input, pluginId, capabilityId } = admitted;
        let closed = false;
        let inner: IDisposable | null = null;
        const close = () => {
          closed = true;
          inner?.dispose();
          inner = null;
        };
        const end = (error: unknown) => {
          if (closed) return;
          close();
          const message = toMessage(error, capabilityId);
          // 订阅只记开始与结束（debug），不记事件内容。
          logger.debug(
            undefined,
            `subscription ended ${label} ${message.kind === "error" ? message.code : ""}`,
          );
          listener(message);
        };
        const subscribe = handler(input, { pluginId, gen }) as CapabilitySubscription<unknown>;
        try {
          const subscription = subscribe((event) => {
            if (!closed) listener({ kind: "event", event });
          }, end);
          // 后端可能在登记时同步 fail（例如超过上限）：此时补释放。
          if (closed) subscription.dispose();
          else inner = subscription;
        } catch (error) {
          end(error);
          return { dispose() {} };
        }
        if (!closed) logger.debug(undefined, `subscription open ${label}`);
        return {
          dispose() {
            if (closed) return;
            close();
            logger.debug(undefined, `subscription close ${label}`);
          },
        };
      };
    },
  };
}
