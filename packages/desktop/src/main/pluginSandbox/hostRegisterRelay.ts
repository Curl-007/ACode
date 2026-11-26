// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；B5-b main 侧登记中继。
//
// host → main 的登记请求在这里落到沙箱宿主：校验过的 payload 进 registry，
// 句柄原路回给 host（按 requestId 配对）。失败只回 `ok:false` + 固定文案，
// 不把内部错误文本（可能带路径）交给 host。
import type { PluginSandboxRegisterInput } from "@acode/shared/mcp-apps";
import { hostPluginSandboxRegisterRequestResponseSchema } from "@acode/shared";
import type { PluginSandboxHost } from "./host.js";

/** 校验过的请求形状（schema 已 refine 过来源一致性）。 */
export type PluginSandboxRegisterRequest = ReturnType<
  typeof hostPluginSandboxRegisterRequestResponseSchema.parse
>;

export type PluginSandboxRegisterResult = {
  type: "plugin-sandbox-register-result";
  requestId: string;
  ok: boolean;
  instance?: PluginSandboxRegisterInput["instance"];
  sandboxId?: string;
  initId?: number;
  shellUrl?: string;
  partition?: string;
  resourceMeta?: Record<string, unknown>;
  error?: string;
};

/**
 * 处理一条登记请求。`getHost` 惰性取（安装早于 host ready 的窗口不能拿到 null 后一直失败）。
 * 成功回句柄；失败回固定文案，调用方只记日志。
 */
export function handlePluginSandboxRegisterRequest(input: {
  request: PluginSandboxRegisterRequest;
  getHost(): PluginSandboxHost | null;
  log?(message: string): void;
}): PluginSandboxRegisterResult {
  const { request } = input;
  const host = input.getHost();
  if (!host) {
    return {
      type: "plugin-sandbox-register-result",
      requestId: request.requestId,
      ok: false,
      error: "MCP App sandbox is not available",
    };
  }
  try {
    const handle = host.registerFromHost(request as PluginSandboxRegisterInput);
    return {
      type: "plugin-sandbox-register-result",
      requestId: request.requestId,
      ok: true,
      instance: handle.instance,
      sandboxId: handle.sandboxId,
      initId: handle.initId,
      shellUrl: handle.shellUrl,
      partition: handle.partition,
      ...(handle.resourceMeta ? { resourceMeta: handle.resourceMeta } : {}),
    };
  } catch (error) {
    // 原始错误可能带路径或内部标识：只进日志，回给 host 的是固定文案。
    input.log?.(
      `[plugin-sandbox] register failed ${error instanceof Error ? error.name : typeof error}`,
    );
    return {
      type: "plugin-sandbox-register-result",
      requestId: request.requestId,
      ok: false,
      error: "MCP App sandbox registration failed",
    };
  }
}
