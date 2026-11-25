// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename（zcode/* 扩展键 → acode/*，hostName → acode）；纯 domain，
// 零 IO，页面 ↔ 宿主的 ui/* 线协议仍由官方 @modelcontextprotocol/ext-apps 承担。
import { z } from "zod";

/** Agent 签发的内存凭证；Main 的 initId 只用于端口握手。 */
export const mcpAppInstanceSchema = z
  .object({
    runtimeId: z.string().min(1),
    generation: z.number().int().positive(),
    appIdentity: z.string().regex(/^[a-f0-9]{64}$/),
    token: z.string().min(1),
  })
  .strict();
export type McpAppInstance = z.infer<typeof mcpAppInstanceSchema>;
