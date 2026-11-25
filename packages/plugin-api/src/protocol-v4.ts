// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；完整行、context 组成与生成速率（上游 §17.9）。
// 版本跟 v4 协议走（清单 protocols.rows）。
// ACode 差异：v4 行协议没有 unreadable 降级行（WireConversationRow 即 ConversationRow），
// 故只转出 ACode 实有的类型，不声明不存在的名字。
export type {
  ArtifactRow,
  AssistantTextRow,
  ContextComposition,
  ContextCompositionCategory,
  ContextCompositionCategoryId,
  ContextCompositionItem,
  ContextCompositionPhase,
  ContextCompositionToolOrigin,
  ContextCompositionUsageSource,
  ConversationInputSource,
  ConversationRow,
  ConversationRowKind,
  HookInvocationRow,
  PendingInteraction,
  PermissionRequestPayload,
  ReasoningRow,
  SubagentRow,
  TimelineMarkerRow,
  ToolCallRow,
  TurnHeaderRow,
  UserInputQuestionPayload,
  UserInputRequestPayload,
  UserInputRow,
} from "@acode/shared/acode-protocol-v4";

// 定义在 extension-host（ctx.models.onDidGenerate 的事件）；根入口导出的是同一个类型。
export type { GenerationMetrics } from "@acode/shared/extension-host";
