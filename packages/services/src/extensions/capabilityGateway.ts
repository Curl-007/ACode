// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；B1-a 全部能力 grant:"none"，无授权档位复查（随 B3）。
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
  type IExtensionWindowChannel,
} from "@acode/shared/extension-host";
import type { ServiceLogger } from "#src/logger/serviceLogger.js";
import type { EnvState } from "#src/extensions/envState.js";
import type { SettingsBackend } from "#src/extensions/settingsBackend.js";
import type { ExtensionViewRelay } from "#src/extensions/viewRelay.js";
import type { ContextPump } from "#src/extensions/contextPump.js";
import type { GenerationPump } from "#src/extensions/generationPump.js";
import type { ModelsBackend } from "#src/extensions/modelsBackend.js";

// 能力网关：插件访问 App 的唯一入口。
// 收到 call / subscribe 后依次：查表 → 按 input 校验 → 分派。
// 新增一个能力只改两处：协议里的能力表加一行，这里的处理函数表加一项。

export interface CapabilityCallContext {
  pluginId: string;
  /** 连接代际：处理函数据此构造 fence，旧代际的在途调用不当作新代际的调用。 */
  gen: number;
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

/** 处理函数按后端分派：调现有服务（settings）、Renderer 报告（env）、视图中转（views.open）。 */
export interface CapabilityBackends {
  env: EnvState;
  settings: SettingsBackend;
  views: ExtensionViewRelay;
  context: ContextPump;
  generation: GenerationPump;
  models: ModelsBackend;
}

export function createCapabilityHandlers(backends: CapabilityBackends): CapabilityHandlerMap {
  return {
    "context.get": (input) => backends.context.get(input.sessionId),
    "context.onDidChange": () => backends.context.onDidChange,
    "models.onDidGenerate": () => backends.generation.onDidGenerate,
    "models.list": () => backends.models.list(),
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
    "settings.get": (_input, call) => backends.settings.get(call.pluginId),
    "settings.onDidChange": (_input, call) => backends.settings.onDidChange(call.pluginId),
    "views.open": (input, call) => backends.views.requestOpen(call.pluginId, input),
  } satisfies CapabilityHandlerMap;
}

/** 一条连接（一代扩展进程）上的网关。gen 来自连接本身。 */
export function createCapabilityGateway(
  handlers: CapabilityHandlerMap,
  logger: Pick<ServiceLogger, "debug">,
  gen: number,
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
