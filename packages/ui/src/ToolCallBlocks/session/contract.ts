// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；spec: packages/ui/specs/session-tool-cards.md。
/** 会话工具展示入口；只消费既有 tool call，不发起会话操作或额外查询。 */
export { SessionToolCallBlock, isSessionToolName } from "@/ToolCallBlocks/session/session.js";
export { ToolDetailSection } from "@/ToolCallBlocks/session/ToolDetailSection.js";
