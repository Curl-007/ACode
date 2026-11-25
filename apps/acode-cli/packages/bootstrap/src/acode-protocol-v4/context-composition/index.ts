// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename（@acode/*）。
// context-composition（CLI bootstrap 部分）公开入口。规格：apps/zcode-cli/docs/design/v2/model/context-composition.md。
export { getConversationContextComposition } from "./handler.js";
export {
  ContextCompositionRevisionTracker,
  getContextCompositionTracker,
  subscribeSessionContextComposition,
} from "./tracker.js";
