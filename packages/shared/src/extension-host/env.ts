// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename. Spec: extension-host-port.md.
// App 环境：唯一 owner 是 Renderer（界面语言只在 Renderer）。Renderer 报告给 Window Host，
// Host 只持最近一份，扩展经能力 env.get / env.onDidChange 读。
import { z } from "zod";

/** BCP 47 语言标签，如 `zh-CN`、`en-US`。 */
export const extensionEnvSchema = z.strictObject({
  locale: z.string().min(2).max(35),
});
export type ExtensionEnv = z.infer<typeof extensionEnvSchema>;