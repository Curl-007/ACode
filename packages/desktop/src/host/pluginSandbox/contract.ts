// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；B5-b host 侧登记桥契约。
import type { PluginSandboxHandle, PluginSandboxRegisterInput } from "@acode/shared/mcp-apps";

/** Host 到 Main 的登记请求关联；只拥有 pending 传输，不保存沙箱或会话事实。 */
export interface PluginSandboxRegistrationBridge {
  register(input: PluginSandboxRegisterInput): Promise<PluginSandboxHandle>;
  accept(
    result: Partial<PluginSandboxHandle> & { requestId: string; ok: boolean; error?: string },
  ): void;
  dispose(): void;
}
