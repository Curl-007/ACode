// context-composition（CLI core 部分）公开入口。
// 规格：apps/acode-cli/specs/context-composition-classifier.md。
// 本批只有分类器与条目明细（A2a）；v4 查询/预演/修订号（A2b）随 Extension Host 另批。
// 来源：目录结构参照 zai-org/ZCode v4.0.0（Apache-2.0，Copyright 2026 Z.AI Co., Ltd）。
// Modified by ACode: A2a + A2b（state/query/preview 随 B1-c 落地）。
export {
  CONTEXT_COMPOSITION_CATEGORY_IDS,
  CONTEXT_COMPOSITION_MAX_ITEMS,
  CONTEXT_COMPOSITION_MAX_ITEM_NAME_CHARS,
  contextCompositionUsageSource,
  truncateContextCompositionItemName,
  type ContextCompositionCategoryId,
  type ContextCompositionToolOrigin,
  type ContextCompositionUsageSource,
} from "./categories.js";
export {
  classifyContextComposition,
  projectContextCompositionToUsageSources,
  toContextCompositionCategories,
  CONTEXT_USAGE_SOURCE_ORDER,
  type ContextCompositionBreakdown,
  type ContextCompositionBreakdownCategory,
  type ContextCompositionBreakdownItem,
  type ContextCompositionClassifierInput,
  type ContextCompositionNamedSize,
} from "./classifier.js";
export { collectContextCompositionItems } from "./items.js";export {
  subscribeContextCompositionChanged,
  markContextCompositionChanged,
  supersedeContextComposition,
  recordRequestContextComposition,
  recordRequestContextCompositionUsage,
  recordedRequestComposition,
  compositionModelOf,
  type ContextCompositionMeasurement,
  type ContextCompositionChangeListener,
} from "./state.js";
export { getContextComposition, buildContextCompositionMeasurement } from "./query.js";
export { previewContextComposition } from "./preview.js";
