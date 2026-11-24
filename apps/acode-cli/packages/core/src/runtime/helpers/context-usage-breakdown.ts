import type { ContextUsageCategory, ContextUsageMetric } from "../types.js";

type ContextUsageContributorKind = "context_section" | "tool_schema" | "skill" | "message_role";

export interface ContextUsageContributor extends ContextUsageMetric {
  cacheHint?: string;
  categorySource: ContextUsageCategory["source"];
  count?: number;
  injectionTarget?: string;
  kind: ContextUsageContributorKind;
  label: string;
  name?: string;
  path?: string;
  readOnly?: boolean;
  role?: string;
  scope?: string;
  serverName?: string;
  sideEffectScope?: string;
  source?: string;
}

export interface ContextUsageCategoryBreakdown extends ContextUsageCategory {
  contributors: ContextUsageContributor[];
}

// 逐类 contributor 构造器（sectionContributor/toolContributor/skillContributor/
// messageRoleContributor/buildCategoryBreakdown）已随分类器移植移除
// （specs/context-composition-classifier.md）：贡献者统一由
// context-usage.ts 的 compositionContributors 从细类别条目派生，不再按旧 7 类各抄一份。