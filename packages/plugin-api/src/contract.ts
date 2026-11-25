// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；根入口只转出 @acode/shared/extension-host 的类型，
// 不手写第二份，也没有运行时代码（上游 §17.9）。
export type {
  // ctx 与入口模块
  CommandCall,
  Disposable,
  ExtensionContext,
  ExtensionLocalContext,
  ExtensionModule,
  CapabilitySubscriptionErrorListener,
  // 能力的入参与返回（与 ctx 成员同一份推导）
  CapabilityId,
  ExtensionCapabilityInput,
  ExtensionCapabilityOutput,
  // 错误：按 code 区分；ExtensionError 只有类型
  ExtensionError,
  ExtensionErrorCode,
  // 作用域与插槽值
  ResolvedScope,
  ScopeInput,
  SlotBadge,
  SlotItemPatch,
  SlotValue,
  WorkspaceRef,
  // 扩展视图
  ExtensionViewInput,
  JsonSchemaObject,
  McpServerLike,
  ViewCall,
  ViewDefinition,
  ViewInstance,
  ViewResource,
  ViewServerFactory,
  ViewTool,
  // 各能力的值类型
  ExtensionEnv,
  ExtensionModel,
  ExtensionSettings,
  ExtensionSettingsUpdate,
  GenerationMetrics,
  MentionCommandArgs,
  MentionItemsResult,
  NotificationSkipReason,
  NotificationsShowInput,
  NotificationsShowResult,
  WorkbenchSession,
  WorkbenchStartDraftInput,
} from "@acode/shared/extension-host";
