// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；B5-b 窗口侧的沙箱登记中继绑定。
import type { UtilityProcess } from "electron";
import { hostPluginSandboxRegisterRequestResponseSchema } from "@acode/shared";
import { handlePluginSandboxRegisterRequest } from "./hostRegisterRelay.js";
import { getPluginSandboxHost } from "./host.js";

/**
 * 绑定一个 Window Host 的登记请求：校验 → 登记 → 回执原路返回。
 * 只持在途关联，沙箱事实在 registry（main）；窗口关闭时解绑。
 */
export function bindPluginSandboxRegisterHost(
  host: UtilityProcess,
  log?: (message: string) => void,
): (payload: unknown) => boolean {
  return (payload: unknown) => {
    const parsed = hostPluginSandboxRegisterRequestResponseSchema.safeParse(payload);
    if (!parsed.success) return false;
    const result = handlePluginSandboxRegisterRequest({
      request: parsed.data,
      getHost: () => getPluginSandboxHost(),
      ...(log ? { log } : {}),
    });
    host.postMessage(result);
    return true;
  };
}
