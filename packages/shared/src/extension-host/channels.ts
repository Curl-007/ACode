// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename. Spec: extension-host-port.md §1.
// L1 业务面：Window Host 与扩展进程经 Main 牵线的 MessageChannelMain 直连，
// 端口上跑双向 @acode/rpc。两端都用 ProxyChannel 暴露/代理这两个接口。
import { z } from "zod";
import type {
  CapabilityCallInput,
  CapabilitySubscribeInput,
  CapabilitySubscriptionMessage,
  CapabilityDisposable,
} from "./capabilities.js";
import type { ContributionMessage } from "./contributions.js";
import type { ExtensionDeclarations } from "./staticTable.js";
import { resolvedScopeSchema } from "./slots.js";
import type {
  CloseViewInput,
  OpenViewInput,
  OpenViewResult,
  ViewNotification,
  ViewRequestInput,
} from "./views.js";

export const EXTENSION_HOST_CHANNEL = "extension-host";
export const EXTENSION_WINDOW_CHANNEL = "extension-window";

/** 与 @acode/rpc 的 Event 结构兼容；shared 不依赖 rpc，这里只声明调用形状。 */
export type ExtensionEvent<T> = (listener: (event: T) => void) => CapabilityDisposable;

export const executeCommandInputSchema = z.strictObject({
  /** 命令全局 id：`<pluginId>/<commandId>`。 */
  commandId: z.string().min(1),
  scope: resolvedScopeSchema,
});
export type ExecuteCommandInput = z.infer<typeof executeCommandInputSchema>;

/** Renderer 的 executeCommand 不带参数；Window Host 交给扩展进程时多一个 args。 */
export const commandInvocationSchema = executeCommandInputSchema.extend({
  args: z.record(z.string(), z.unknown()).optional(),
});
export type CommandInvocation = z.infer<typeof commandInvocationSchema>;

/** `extension-host` 频道：Window Host 调扩展进程（扩展声明、命令、视图、贡献表订阅）。 */
export interface IExtensionHostChannel {
  /**
   * 整份扩展声明：Window Host 读清单校验后，只给合法、兼容的 extension。
   * 扩展进程对比后激活新出现的扩展、停用消失的扩展；已激活扩展的声明变了就请求计划重启。
   */
  setDeclarations(declarations: ExtensionDeclarations): Promise<void>;
  /** 执行扩展命令，返回命令的返回值（JSON）。 */
  executeCommand(input: CommandInvocation): Promise<unknown>;
  /** 订阅贡献表：先收一份完整快照，再收增量与后续快照。 */
  onDynamicContributions(input?: undefined): ExtensionEvent<ContributionMessage>;
  /**
   * 打开视图实例：必要时按 onView 激活扩展，建 MCP server 与进程内 Client，读页面资源返回。
   * 实例 id 由 Window Host 生成。
   */
  openView(input: OpenViewInput): Promise<OpenViewResult>;
  /** 页面的 MCP 请求，经该实例的 Client 发给视图 MCP server。 */
  viewRequest(input: ViewRequestInput): Promise<unknown>;
  /** 关闭实例：关 Client 与 server，触发 onDidClose。 */
  closeView(input: CloseViewInput): Promise<void>;
  /** 所有实例的 server 通知，带实例 id；Window Host 按实例转给 Renderer。 */
  onDynamicViewNotifications(input?: undefined): ExtensionEvent<ViewNotification>;
}

/**
 * `extension-window` 频道：扩展进程调 Window Host。只有能力表的两个通用入口，
 * 不为单个能力加方法。subscribe 在 ProxyChannel 上的名字是 onDynamicSubscribe。
 */
export interface IExtensionWindowChannel {
  call(input: CapabilityCallInput): Promise<unknown>;
  /** 事件是信封：error 结束这次订阅。 */
  onDynamicSubscribe(
    input: CapabilitySubscribeInput,
  ): ExtensionEvent<CapabilitySubscriptionMessage>;
}