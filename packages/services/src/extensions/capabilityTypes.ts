// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；B1-d 抽出，后端不必依赖网关本身（否则成环）。
import type { IDisposable } from "@acode/rpc";
import type { ExtensionError } from "@acode/shared/extension-host";

// 能力网关与各后端共用的调用类型。

export interface CapabilityCallContext {
  /** 调用方插件 id。按插件的授权与审计用于归因，不是安全边界。 */
  pluginId: string;
  /** 调用到达的扩展进程代际（这条连接的 gen）。 */
  gen: number;
}

/**
 * 订阅处理函数的返回：比 Event 多一个 fail，后端用它以错误结束这次订阅（上限、目标不可用等）。
 * 只用 listener 的普通 Event 也满足这个类型。
 */
export type CapabilitySubscription<T> = (
  listener: (event: T) => void,
  fail: (error: ExtensionError) => void,
) => IDisposable;
