// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；B5-b host 侧登记桥（spec §2：Host 只持在途关联）。
import { randomUUID } from "node:crypto";
import type {
  PluginSandboxHandle,
  PluginSandboxRegisterRequestPayload,
} from "@acode/shared/mcp-apps";
import type { PluginSandboxRegistrationBridge } from "./contract.js";

/** 请求/响应/关闭共享同一生命周期，入口不再维护第二处 pending Map。 */
export function createPluginSandboxRegistrationBridge(deps: {
  send(
    message: PluginSandboxRegisterRequestPayload & { type: "plugin-sandbox-register-request" },
  ): void;
  createRequestId?: () => string;
}): PluginSandboxRegistrationBridge {
  const pending = new Map<
    string,
    { resolve(handle: PluginSandboxHandle): void; reject(error: Error): void }
  >();
  let closed = false;
  return {
    register(input) {
      if (closed) return Promise.reject(new Error("Plugin sandbox registration bridge closed"));
      const requestId = (deps.createRequestId ?? randomUUID)();
      return new Promise<PluginSandboxHandle>((resolve, reject) => {
        pending.set(requestId, { resolve, reject });
        try {
          deps.send({ type: "plugin-sandbox-register-request", requestId, ...input });
        } catch (error) {
          pending.delete(requestId);
          reject(error instanceof Error ? error : new Error(String(error)));
        }
      });
    },
    accept(result) {
      const request = pending.get(result.requestId);
      if (!request) return;
      pending.delete(result.requestId);
      if (
        result.ok &&
        result.instance &&
        result.sandboxId &&
        result.initId !== undefined &&
        result.shellUrl &&
        result.partition
      ) {
        request.resolve({
          instance: result.instance,
          sandboxId: result.sandboxId,
          initId: result.initId,
          shellUrl: result.shellUrl,
          partition: result.partition,
          // 资源级尺寸 / 边框提示原样回 renderer。
          ...(result.resourceMeta ? { resourceMeta: result.resourceMeta } : {}),
        });
      } else request.reject(new Error(result.error ?? "插件 UI 沙箱登记失败"));
    },
    dispose() {
      // 修复依据：Host 退出只释放 services 时，未完成的登记 Promise 没有明确终态。
      closed = true;
      for (const request of pending.values())
        request.reject(new Error("Plugin sandbox registration bridge closed"));
      pending.clear();
    },
  };
}
