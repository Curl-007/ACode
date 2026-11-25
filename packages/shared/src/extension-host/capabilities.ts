// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；能力表是唯一定义：表里没有的能力就不存在。
// B1-d 起会话能力（sessions.*）拆在 capabilities-sessions.ts，这里 spread 合并。
import { z } from "zod";
import { contextCompositionSchema } from "../acode-protocol-v4/index.js";
import { generationMetricsSchema } from "./generation.js";
import { extensionModelListSchema } from "./models.js";
import { EXTENSION_ERROR_CODES, type ExtensionError } from "./errors.js";
import { extensionEnvSchema } from "./env.js";
import { extensionLocalIdSchema } from "./manifest.js";
import { extensionSettingsSchema, extensionSettingsUpdateSchema } from "./settings.js";
import { scopeInputSchema } from "./slots.js";
import { extensionGrantSchema, type CapabilityGrant, type ExtensionProtocolName } from "./grants.js";
import { notificationsShowInputSchema, notificationsShowResultSchema } from "./notifications.js";
import { workbenchSessionSchema, workbenchStartDraftInputSchema } from "./workbench.js";
import { EXTENSION_SESSION_CAPABILITIES } from "./capabilities-sessions.js";

export interface CapabilityDef {
  kind: "call" | "subscribe";
  /** 入参 schema；没有入参用 z.undefined()。 */
  input: z.ZodType;
  /** call 的返回，或 subscribe 的事件。 */
  output: z.ZodType;
  /** 后端三块：service（Host 服务）/pump（Host 泵）/renderer（Renderer 独有状态）。 */
  backend: "service" | "pump" | "renderer";
  /**
   * 需要的档位：none 不需要授权；其余档位要清单声明（否则 not-declared）且用户授予
   * （否则 not-granted）。write 包含 read，fullAccess 包含 write。
   */
  grant: CapabilityGrant;
  /** 返回值属于哪个稳定投影；清单声明的版本对不上时报 incompatible。 */
  protocol?: ExtensionProtocolName;
  /** 入参带必填 requestId（幂等键）；ctx 类型改可选，扩展进程补。 */
  requestIdentity?: true;
}

/** 键是能力 id `<命名空间>.<名字>`，例如 `context.get`。 */
export const EXTENSION_CAPABILITIES = {
  // context 组成（上游 v4 A2b/B1-c）：owner 是 CLI；查询 existing-only，草稿预演。
  "context.get": {
    kind: "call",
    input: z.strictObject({ sessionId: z.string().min(1) }),
    output: contextCompositionSchema.nullable(),
    backend: "pump",
    grant: "none",
  },
  // 变更通知只带修订号，扩展按需重新拉取。草稿换模型由 pump 补一条。
  "context.onDidChange": {
    kind: "subscribe",
    input: z.undefined(),
    output: z.strictObject({ sessionId: z.string().min(1), revision: z.number().int().nonnegative() }),
    backend: "pump",
    grant: "none",
  },
  // 生成速率：Window Host 聚合，流式估算 + 完成准确值。只统计主轮请求。
  "models.onDidGenerate": {
    kind: "subscribe",
    input: z.undefined(),
    output: generationMetricsSchema,
    backend: "pump",
    grant: "none",
  },
  // 与输入框模型选择器同一份视图。
  "models.list": {
    kind: "call",
    input: z.undefined(),
    output: extensionModelListSchema,
    backend: "service",
    grant: "none",
  },
  // App 环境：Renderer 还没有报告过时抛 host-unavailable。
  "env.get": {
    kind: "call",
    input: z.undefined(),
    output: extensionEnvSchema,
    backend: "renderer",
    grant: "none",
  },
  // 订阅后的第一个事件是当前值（Renderer 已报告过时），之后只在变化时推。
  "env.onDidChange": {
    kind: "subscribe",
    input: z.undefined(),
    output: extensionEnvSchema,
    backend: "renderer",
    grant: "none",
  },
  // 插件设置：只给调用方自己的插件（网关注入插件 id）。值是 user 层有效值。
  "settings.get": {
    kind: "call",
    input: z.undefined(),
    output: extensionSettingsSchema,
    backend: "service",
    grant: "none",
  },
  // 本插件的 user 层设置保存或重置成功后推一次当前值。订阅后不推初始值。
  "settings.onDidChange": {
    kind: "subscribe",
    input: z.undefined(),
    output: extensionSettingsSchema,
    backend: "service",
    grant: "none",
  },
  // 写本插件的 user 层设置：网关注入插件 id；键与值类型按本插件的 userConfig 校验。
  "settings.update": {
    kind: "call",
    input: extensionSettingsUpdateSchema,
    output: z.undefined(),
    backend: "service",
    grant: "none",
  },
  // 屏幕上的会话：owner 是 Renderer（workbench 报告）。
  "workbench.visibleSessions": {
    kind: "call",
    input: z.undefined(),
    output: z.array(workbenchSessionSchema),
    backend: "renderer",
    grant: "none",
  },
  // 订阅后的第一个事件是整份列表。
  "workbench.onDidChange": {
    kind: "subscribe",
    input: z.undefined(),
    output: z.strictObject({ sessions: z.array(workbenchSessionSchema) }),
    backend: "renderer",
    grant: "none",
  },
  // 请 Renderer 开一个预填文字的新草稿并等回执（上游 §18.1 H2）：走新建任务同一条路径，不自动发送。
  // 回执表示窗口已接手；没有窗口时 host-unavailable。
  "workbench.startDraft": {
    kind: "call",
    input: workbenchStartDraftInputSchema,
    output: z.undefined(),
    backend: "renderer",
    grant: "none",
  },
  // 请宿主弹授权对话框：只问本插件清单声明的档位；已授予或没有声明时不弹。
  // 返回请求结束时本插件生效的档位；用户取消不是错误。
  "grants.request": {
    kind: "call",
    input: z.undefined(),
    output: z.strictObject({ granted: z.array(extensionGrantSchema) }),
    backend: "renderer",
    grant: "none",
  },
  // 系统通知：要 notifications 档位。不弹不是错误，返回原因；网关注入插件 id，
  // 标题由宿主加插件名前缀。
  "notifications.show": {
    kind: "call",
    input: notificationsShowInputSchema,
    output: notificationsShowResultSchema,
    backend: "renderer",
    grant: "notifications",
  },
  // 请 Renderer 打开扩展视图并等回执。ctx 上的入口是本地部分的 ctx.views.open。
  "views.open": {
    kind: "call",
    input: z.strictObject({ viewId: extensionLocalIdSchema, scope: scopeInputSchema.optional() }),
    output: z.undefined(),
    backend: "renderer",
    grant: "none",
  },
  ...EXTENSION_SESSION_CAPABILITIES,
} as const satisfies Record<string, CapabilityDef>;

/** 由本地部分包装的能力：ctx 入口在 ExtensionLocalContext，先在扩展进程内校验 id 是否声明。 */
export const LOCALLY_WRAPPED_CAPABILITIES = ["views.open"] as const;
export type LocallyWrappedCapabilityId = (typeof LOCALLY_WRAPPED_CAPABILITIES)[number];

export function isLocallyWrappedCapability(id: string): id is LocallyWrappedCapabilityId {
  return (LOCALLY_WRAPPED_CAPABILITIES as readonly string[]).includes(id);
}

export type ExtensionCapabilityTable = typeof EXTENSION_CAPABILITIES;
export type CapabilityId = keyof ExtensionCapabilityTable & string;
export type CapabilityInput<K extends CapabilityId> = z.input<ExtensionCapabilityTable[K]["input"]>;
export type CapabilityOutput<K extends CapabilityId> = z.output<
  ExtensionCapabilityTable[K]["output"]
>;

export function getCapabilityDef(id: string): CapabilityDef | undefined {
  return Object.hasOwn(EXTENSION_CAPABILITIES, id)
    ? (EXTENSION_CAPABILITIES as Record<string, CapabilityDef>)[id]
    : undefined;
}

export function listCapabilities(): Array<[string, CapabilityDef]> {
  return Object.entries(EXTENSION_CAPABILITIES as Record<string, CapabilityDef>);
}

// —— extension-window 频道的两个通用入口的线格式 ——

export const capabilityCallInputSchema = z.strictObject({
  pluginId: z.string().min(1),
  capabilityId: z.string().min(1),
  // 没有入参的能力传 undefined；跨 RPC 走 JSON 时这个键会消失，所以是可选的。
  input: z.unknown().optional(),
});
export type CapabilityCallInput = z.infer<typeof capabilityCallInputSchema>;

export const capabilitySubscribeInputSchema = capabilityCallInputSchema;
export type CapabilitySubscribeInput = CapabilityCallInput;

/** onDynamicSubscribe 的事件信封：event 是能力的事件；error 结束这次订阅，之后不再有事件。 */
export const capabilitySubscriptionMessageSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("event"), event: z.unknown() }),
  z.strictObject({
    kind: z.literal("error"),
    code: z.enum(EXTENSION_ERROR_CODES),
    message: z.string(),
  }),
]);
export type CapabilitySubscriptionMessage = z.infer<typeof capabilitySubscriptionMessageSchema>;

// —— ctx 能力部分的类型推导：表里加一行，ctx 的类型自动跟上 ——

export interface CapabilityDisposable {
  dispose(): void;
}

/** 订阅结束时的错误；之后这个监听不再收到事件。 */
export type CapabilitySubscriptionErrorListener = (error: ExtensionError) => void;

type CallInput<D extends CapabilityDef> = D["requestIdentity"] extends true
  ? Omit<z.input<D["input"]>, "requestId"> & { requestId?: string }
  : z.input<D["input"]>;

type CapabilityMember<D extends CapabilityDef> = D["kind"] extends "call"
  ? z.input<D["input"]> extends undefined
    ? () => Promise<z.output<D["output"]>>
    : (input: CallInput<D>) => Promise<z.output<D["output"]>>
  : z.input<D["input"]> extends undefined
    ? (
        listener: (event: z.output<D["output"]>) => void,
        onError?: CapabilitySubscriptionErrorListener,
      ) => CapabilityDisposable
    : (
        input: z.input<D["input"]>,
        listener: (event: z.output<D["output"]>) => void,
        onError?: CapabilitySubscriptionErrorListener,
      ) => CapabilityDisposable;

type NamespaceOf<K extends string> = K extends `${infer NS}.${string}` ? NS : never;
type MemberOf<K extends string, NS extends string> = K extends `${NS}.${infer Name}` ? Name : never;

/** 由能力表推导出 ctx 的能力部分：`"context.get"` → `ctx.context.get`。 */
export type CapabilityContext<T extends Record<string, CapabilityDef>> = {
  readonly [NS in NamespaceOf<keyof T & string>]: {
    readonly [K in keyof T & string as MemberOf<K, NS>]: CapabilityMember<T[K]>;
  };
};

/** 能力 K 在 ctx 上的入参：与 ctx 成员同一份推导，requestId 可选。 */
export type ExtensionCapabilityInput<K extends CapabilityId> = CallInput<
  ExtensionCapabilityTable[K]
>;
/** 能力 K 在 ctx 上的返回：call 是 Promise 解出的值，subscribe 是监听收到的事件。 */
export type ExtensionCapabilityOutput<K extends CapabilityId> = z.output<
  ExtensionCapabilityTable[K]["output"]
>;