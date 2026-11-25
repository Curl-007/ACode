// 扩展输入来源能力协商（上游 v4 B1-d，spec: apps/acode-cli/specs/session-control-port.md）。
// 旧 CLI 不识别 sendText.source / createSession.firstInput.source，Host 发送前必须确认。
import type { ACodeAgentRpcClient } from "./acodeAgentRpcClient.js";
import {
  V4_CAPABILITY_KEYS,
  V4_METHODS,
  v4CapabilityQueryParamsSchema,
  v4CapabilityQueryResultSchema,
} from "@acode/shared/acode-protocol-v4";

// 结果按连接缓存；CLI 换代后 getClient 返回新连接，结果随之重算。
const checks = new WeakMap<object, Promise<boolean>>();

export function queryExtensionInputSourceSupport(
  client: Pick<ACodeAgentRpcClient, "request">,
): Promise<boolean> {
  const cached = checks.get(client);
  if (cached) return cached;
  const check = client
    .request(
      V4_METHODS.capabilitiesQuery,
      v4CapabilityQueryParamsSchema.parse({
        capability: V4_CAPABILITY_KEYS.extensionInputSource,
      }),
      v4CapabilityQueryResultSchema,
    )
    .then(
      (result) =>
        result.capability === V4_CAPABILITY_KEYS.extensionInputSource && result.supported === true,
    )
    .catch(() => {
      // 查询失败不缓存：下次发送重试协商，避免一次网络抖动把能力永久判死。
      checks.delete(client);
      return false;
    });
  checks.set(client, check);
  return check;
}
