// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename（zcode/* 扩展键 → acode/*，hostName → acode）；纯 domain，
// 零 IO，页面 ↔ 宿主的 ui/* 线协议仍由官方 @modelcontextprotocol/ext-apps 承担。
import type { McpAppsContentBlock } from "./hostContract.js";

/** 把 content 块里的 text 拼成一段纯文本；非 text 块跳过。 */
export function concatMcpAppsTextContent(content: readonly McpAppsContentBlock[]): string {
  return content
    .filter((block) => block.type === "text" && typeof block.text === "string")
    .map((block) => block.text as string)
    .join("\n");
}
