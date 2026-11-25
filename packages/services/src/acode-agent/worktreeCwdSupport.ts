// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename; capability negotiation via v4 capabilitiesQuery
// (ACode has no legacy runtime/capabilities RPC). Spec: managed-worktree-port.md §3.
// Host 更新不代表远端 CLI 已更新；旧 CLI 会静默丢弃 cwd / targetCwd 并把会话建在
// workspace 目录，因此受管 worktree 命令必须在发送前确认执行端能力（fail-closed）。
import type { ACodeAgentRpcClient } from "./acodeAgentRpcClient.js";
import {
  V4_CAPABILITY_KEYS,
  V4_METHODS,
  v4CapabilityQueryParamsSchema,
  v4CapabilityQueryResultSchema,
} from "@acode/shared/acode-protocol-v4";

// 结果按连接缓存（成功 true/false 都缓存）；CLI 换代后 getClient 返回新连接，结果随之重算。
const checks = new WeakMap<object, Promise<boolean>>();

export function queryWorktreeCwdSupport(
  client: Pick<ACodeAgentRpcClient, "request">,
): Promise<boolean> {
  const cached = checks.get(client);
  if (cached) return cached;
  const check = client
    .request(
      V4_METHODS.capabilitiesQuery,
      v4CapabilityQueryParamsSchema.parse({ capability: V4_CAPABILITY_KEYS.worktreeCwd }),
      v4CapabilityQueryResultSchema,
    )
    .then(
      (result) =>
        result.capability === V4_CAPABILITY_KEYS.worktreeCwd && result.supported === true,
    )
    .catch(() => {
      // 查询失败不缓存：下次发送重试协商，避免一次网络抖动把能力永久判死。
      checks.delete(client);
      return false;
    });
  checks.set(client, check);
  return check;
}