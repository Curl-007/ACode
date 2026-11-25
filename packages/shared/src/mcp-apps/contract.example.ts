// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；示例只用虚构值。
import { buildMcpAppsClientCapabilities } from "./contract.js";

/** 示例：agent 构造 MCP Client 时声明 ui 扩展能力。 */
export function exampleCapabilities() {
  return buildMcpAppsClientCapabilities();
}
