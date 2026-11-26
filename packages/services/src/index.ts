// Descriptors & collection (browser-safe)
export { type ServiceDescriptor, createServiceDescriptor } from "./descriptors.js";
export { ServiceCollection } from "./collection.js";
export {
  IModelSelectionService,
  IProviderSettingsService,
  type ModelSelectionView,
  type ModelSelectionViewInput,
  type ProviderSettingsProviderView,
  type ProviderSettingsView,
} from "./model-provider/providerFacadeServices.js";
// 模型发现结果类型（纯类型导出，浏览器安全；运行时实现只在 host 侧装配）。
export type {
  ProviderModelDiscoveryErrorKind,
  ProviderModelDiscoveryResult,
} from "./model-provider/providerModelDiscovery.js";
// provider 配置导入（docs/specs/provider-config-import.md）纯类型导出：视图/结果/warning/error
// 与 RPC 端口接口。实现（node:fs / node:sqlite）只在 host 侧装配，不经本 barrel 进入 renderer。
export type {
  ProviderImportCandidateModelView,
  ProviderImportCandidateView,
  ProviderImportError,
  ProviderImportErrorCode,
  ProviderImportImportedItem,
  ProviderImportResult,
  ProviderImportScanResult,
  ProviderImportServicePort,
  ProviderImportSkippedItem,
  ProviderImportSource,
  ProviderImportWarning,
  ProviderImportWarningCode,
} from "./model-provider/provider-import/providerImportTypes.js";
export {
  createAccountRequestAuthService,
  type IAccountRequestAuthService,
  type AccountRequestAuthInput,
  type AccountRequestAuthMaterial,
  type AccountRequestAuthResolver,
} from "./model-provider/accountRequestAuthService.js";
export { IProviderProvisioningTargetService } from "./model-provider/providerProvisioning.js";
export {
  collectServiceMemoryDiagnostics,
  memoryDiagnosticsRegistry,
  registerMemoryDiagnosticsProvider,
} from "./memoryDiagnostics.js";

// Accessor
export type { IServiceAccessor } from "./accessor.js";
export { IProjectService, LEGACY_SINGLE_ROOT_PROJECT_PREFIX } from "./project/contract.js";
export { IRemoteProjectService } from "./remote-projects/contract.js";
export type {
  RemoteProjectDirectory,
  RemoteProjectEntry,
  RemoteProjectHost,
} from "./remote-projects/contract.js";
// 扩展 Window Host 门面（上游 v4 B1，spec: apps/acode-cli/specs/extension-host-port.md）。
export { IExtensionsService } from "./extensions/index.js";
export type {
  ExtensionsContributionsMessage,
  WindowHostExtensions,
  WindowHostExtensionsDeps,
} from "./extensions/index.js";
export { IExtensionViewsService } from "./extensions/views/contract.js";
export {
  IExtensionGrantsService,
  type ExtensionGrantRequest,
  type ExtensionGrantRequestAck,
} from "./extensions/grants/contract.js";
export type {
  PrepareExtensionViewInput,
  PreparedExtensionView,
  ExtensionViewOpenRequest,
  ExtensionViewOpenAck,
  ExtensionViewNotification,
} from "./extensions/views/contract.js";
// Gen UI 服务（上游 v4 B5-b，spec: apps/acode-cli/specs/mcp-apps-sandbox-port.md）。
// 只从 contract 转出：gen-ui/index.js 带 node:* 实现（文件系统与沙箱登记），
// 进根 barrel 会让 renderer 值导入闭包命中 node: builtin（浏览器安全不变量）。
export { IGenUiService } from "./gen-ui/contract.js";
export type { GenUiPrepareParams } from "./gen-ui/contract.js";
// 受管 worktree（上游 v4 A1，spec: apps/acode-cli/specs/managed-worktree-port.md）。
export { IManagedWorktreeService } from "./managed-worktree-tasks/index.js";
export type {
  ManagedWorktreeGroup,
  ManagedWorktreeWorkspace,
  ManagedWorktreeServicePorts,
  StartManagedWorktreeCreationResult,
  WorktreeRemovalGate,
} from "./managed-worktree-tasks/index.js";
export type {
  ProjectTree,
  ProjectTask,
  ProjectTaskRef,
  VirtualProject,
  ProjectRoot,
  SaveProjectInput,
  ProjectDirectories,
} from "./project/contract.js";
export {
  createConversationTelemetryService,
  type ConversationTelemetryWorkspaceTarget,
  type IConversationTelemetryService,
} from "./conversation-telemetry/conversationTelemetry.js";

// File service — IFileService is both a type (interface) and value (descriptor)
export { IFileService } from "./file/file.js";
export { IMediaPreviewService } from "./media-preview/mediaPreview.js";
export type { MediaPreviewPreparation } from "./media-preview/mediaPreview.js";

// Git service — IGitService is both a type (interface) and value (descriptor)
export { IGitService } from "./git/git.js";
export { IGitCheckpointService } from "./git/gitCheckpoint.js";

// System service — ISystemService is both a type (interface) and value (descriptor)
export { ISystemService } from "./system/system.js";

// Terminal service — ITerminalService is both a type (interface) and value (descriptor)
export { ITerminalService } from "./terminal/terminal.js";

// Setting service — ISettingService is both a type (interface) and value (descriptor)
export { ISettingService } from "./setting/setting.js";

// Credential service — ICredentialService is both a type (interface) and value (descriptor)
export { ICredentialService } from "./credential/credential.js";

// Broadcast service — IBroadcastService is both a type (interface) and value (descriptor)
export { IBroadcastService } from "./broadcast/broadcast.js";

// Onboarding 完成记录服务（本地持久化，后续上传服务器）
export { IOnboardingRecordService } from "./onboarding/onboardingRecord.js";
export type {
  CreateOnboardingRecordServiceOptions,
  OnboardingRecordServiceFactory,
} from "./onboarding/onboardingRecord.js";
// 这里只能导出 descriptor 和类型。根 index 会被 renderer 经 value import 拉进浏览器包，
// 若 value 导出 createOnboardingRecordService，会连带 fs/atomicFileUtils → @acode/shared/node →
// node:timers/promises 整条 Node 链进浏览器，模块加载直接抛错导致整个应用黑屏。
// 工厂函数由 host 侧（node.ts）与测试从实现文件路径直接导入，与 createSettingService 同惯例。
export type {
  BroadcastClaimAcquireResult,
  BroadcastClaimLease,
  BroadcastMessage,
} from "./broadcast/broadcast.js";

// ACode task wrapper service — task 列表/置顶/归档等 app 侧包装状态入口。
// 消费方符号经 session 契约面出面（specs/session-module-boundary.md「Public boundary」）。
// 修复依据（同 spec「浏览器安全不变量」，2026-10-30 白屏事故）：本 barrel 是 desktop/web
// renderer 的值导入面，值边经 contract.ts hub 转发时，rolldown 会把 hub 上 Node-only 仓库件
// （automationRepo/offPeakTaskRepo 顶层 createRequire("node:sqlite")、paths.ts 顶层 homedir()）
// 的副作用 re-export 保守保留进 renderer 产物，Windows 生产构建启动即白屏，vite dev 全图求值
// 同样炸（node:crypto externalized）。故值导出直指浏览器安全叶子；类型导出仍经 contract.ts
// （export type 被擦除，不产生 bundle 边）。
export { IACodeTaskService } from "./session/acodeTaskService.js";
export type {
  ACodeArchivedTaskDeletionResult,
  ACodeModelTrajectory,
  ACodeModelTrajectoryCallSource,
  ACodeModelTrajectoryCallSourceKind,
  ACodeModelTrajectoryContentPart,
  ACodeModelTrajectoryMessage,
  ACodeModelTrajectoryRecord,
  ACodeModelTrajectoryUsage,
  ACodeTaskListKind,
  ACodeTaskListQuery,
  ACodeTaskListResult,
  ACodeTaskListSortBy,
  ACodeTaskListWorkspaceScope,
  ACodeTaskReadyOutcome,
  ACodeGroupedTaskRef,
  ACodeGroupedTaskView,
  ACodeGroupedTaskViewNode,
  ACodeGroupedTaskViewOrderInput,
  ACodeGroupedTaskViewQuery,
  ACodeGroupedTaskViewStructure,
  ACodeGroupedTaskViewStructureMember,
  ACodeGroupedTaskViewStructureTopOrder,
  ACodeGroupedTaskViewTopLevelNodeRef,
  ACodeTaskGroup,
  ACodeTaskGroupColor,
  ACodeTaskListItem,
} from "./session/contract.js";

export { IWindowControllerService } from "./window-controller/windowController.js";
export type {
  WindowHostControllerFrame,
  WindowHostControllerMutation,
  WindowHostControllerTaskListItem,
  WindowHostControllerTaskListResult,
} from "./window-controller/windowController.js";

// ACode agent service — IACodeAgentService is both a type (interface) and value (descriptor)
export {
  IACodeAgentService,
  type ACodeAgentLocalRuntimeChildProcesses,
  ACODE_AGENT_RUNTIME_UNAVAILABLE_CODE,
} from "./acode-agent/acodeAgent.js";
export {
  isACodeAgentMcpStatusModeUnsupportedError,
  ACODE_AGENT_MCP_STATUS_MODE_UNSUPPORTED_ERROR_CODE,
  ACodeAgentMcpStatusModeUnsupportedError,
} from "./acode-agent/acodeAgentErrors.js";
export {
  createACodeAgentConnectionScope,
  readTrustedACodeAgentV4Connection,
} from "./acode-agent/acodeAgentConnectionScope.js";
export type {
  ACodeAgentConnectionScope,
  ACodeAgentV4ClientMode,
  ACodeAgentV4ConnectionContext,
} from "./acode-agent/acodeAgentConnectionScope.js";
export type {
  ACodeAgentAttachmentBeginParams,
  ACodeAgentAttachmentChunkParams,
  ACodeAgentAttachmentTerminalParams,
  ACodeAgentCreateSessionParams,
  ACodeAgentCuaPermissionObservation,
  ACodeAgentInitializeResult,
  ACodeAgentStorageStartupSnapshot,
  ACodeAgentRuntimeLifecycleEvent,
  ACodeAgentRuntimePolicy,
  ACodeAgentReadSessionParams,
  ACodeAgentResumeSessionParams,
  ACodeAgentRunAutomationNowResult,
  ACodeAgentSavedWorkflowTarget,
  ACodeAgentSendPromptParams,
  ACodeAgentServiceEvent,
  ACodeAgentSessionSubscribeParams,
  ACodeAgentSessionTarget,
  ACodeAgentSetModeParams,
  ACodeAgentSetModelParams,
  ACodeAgentSetThoughtLevelParams,
  ACodeAgentWorkspaceTarget,
} from "./acode-agent/acodeAgent.js";

// ACode session service — app-facing session facade without ACode Agent naming.
export { IACodeSessionService } from "./acode-session/acodeSession.js";
export type {
  ACodeSessionCreateParams,
  ACodeSessionEventsParams,
  ACodeSessionInitializeResult,
  ACodeSessionListParams,
  ACodeSessionMessagesParams,
  ACodeSessionReadParams,
  V4SessionResumeParams,
  ACodeSessionServiceEvent,
  ACodeSessionSetModeParams,
  ACodeSessionSetModelParams,
  ACodeSessionSetThoughtLevelParams,
  ACodeSessionSubscribeParams,
  ACodeTaskTarget,
  ACodeSessionWorkspaceTarget,
} from "./acode-session/acodeSession.js";

// Bots service — IBotsService is both a type (interface) and value (descriptor).
export { IBotsService } from "./bots/bots.js";
export type {
  BotBindCodeResult,
  BotCreateBindCodeParams,
  BotListWorkspaceRefsParams,
  BotSaveBotParams,
  BotTestResult,
} from "./bots/bots.js";

// Hooks service — IHooksService is both a type (interface) and value (descriptor).
export { IHooksService } from "./hooks/hooks.js";

// Memory service — IMemoryService is both a type (interface) and value (descriptor).
export {
  IMemoryService,
  PROJECT_MEMORY_FILE_CHANGED_ERROR_CODE,
  PROJECT_MEMORY_PREVIEW_LIMIT_EXCEEDED_ERROR_CODE,
} from "./memory/memory.js";
export type { ProjectMemoryFileSummary, ProjectMemoryWorkspaceSummary } from "./memory/memory.js";

export type { SessionRealtimePort } from "./session/contract.js";

// FileWatcher service — IFileWatcherService is both a type (interface) and value (descriptor)
export { IFileWatcherService } from "./fileWatcher/fileWatcher.js";

// OAuth service — IOAuthService is both a type (interface) and value (descriptor)
export { IOAuthService } from "./oauth/oauth.js";

// UsageStats service — IUsageStatsService is both a type (interface) and value (descriptor)
export { IUsageStatsService } from "./usage-stats/usageStats.js";

// Storage（资源管理器「存储」tab）：数据类型在 @acode/shared；这里只导出服务接口与卷分组纯函数
export type { IStorageService } from "./storage/contract.js";

// CodingPlanSubscription service — ICodingPlanSubscriptionService is both a type (interface) and value (descriptor)
export {
  ICodingPlanSubscriptionService,
  type OffPeakClientConfig,
} from "./coding-plan-subscription/codingPlanSubscription.js";
export {
  IClientScenesService,
  type ClientSceneConfig,
  type ClientSceneItem,
  type ClientSceneOption,
  type ClientSceneResponseBody,
  type ClientScenesResponse,
} from "./client-scenes/clientScenes.js";
// 浏览器安全不变量（见上方 IACodeTaskService 注释）：值导出直连叶子，不经 contract hub。
export { isValidCronExpr } from "./session/automationCronValidation.js";
// 闲时任务管理服务（与 automation 服务面独立）；接口/描述符 browser-safe。
export { IOffPeakTaskService, type OffPeakUpdateTaskParams } from "./session/offPeakTask.js";

// Skills service — ISkillsService is both a type (interface) and value (descriptor)
export { ISkillsService } from "./skills/skills.js";
export { ISkillSyncService } from "./skill-sync/skillSync.js";
export { IMcpSyncService } from "./mcp-sync/mcpSync.js";
export { IPluginSyncService } from "./plugin-sync/pluginSync.js";
export {
  ICuaPermissionService,
  type CuaPermissionState,
  type CuaPermissionRestartOptions,
  type CuaPermissionStatus,
  type CuaPermissionStatusQueryOptions,
  type CuaPermissionStatusResult,
  type CuaPermissionStatusUnavailable,
  isCuaPermissionStatusAvailable,
} from "./cua-permission-broker/cuaPermissionService.js";
export {
  ICuaPipSessionService,
  type CuaPipSessionService,
} from "./cua-permission-broker/cuaPipSession.js";

// Plugins service — IPluginsService is both a type (interface) and value (descriptor)
export { IPluginsService } from "./plugins/plugins.js";
// 设置页插件管理薄服务（UI 平台能力面不再直触 acodeAgentService）
export { IPluginManagementService } from "./plugins/pluginManagement.js";

// Subagents service — ISubagentsService is both a type (interface) and value (descriptor)
export { ISubagentsService } from "./subagents/subagents.js";

// Commands service — ICommandsService is both a type (interface) and value (descriptor)
export { ICommandsService } from "./commands/commands.js";

export { ISettingsSyncService } from "./settings-sync/settingsSync.js";

export { IFeedbackService } from "./feedback/feedback.js";
export type { FeedbackUploadProgress } from "./feedback/feedback.js";
export { IPromptAttachmentTransferService } from "./prompt-attachment-transfer/promptAttachmentTransfer.js";
export type {
  PromptAttachmentStageParams,
  PromptAttachmentStageResult,
  PromptAttachmentTransferPhase,
  PromptAttachmentTransferProgress,
} from "./prompt-attachment-transfer/promptAttachmentTransfer.js";
export type {
  CreateFeedbackTicketInput,
  FeedbackAttachment,
  FeedbackAttachmentKind,
  FeedbackComment,
  FeedbackDeviceInfo,
  FeedbackListQuery,
  FeedbackListResult,
  FeedbackReporter,
  FeedbackTicketDetail,
  FeedbackTicketFramework,
  FeedbackTicketModule,
  FeedbackTicketSeverity,
  FeedbackTicketStatus,
  FeedbackTicketSummary,
  FeedbackTicketType,
} from "@acode/shared";
export { IClientConfigService } from "./client-config/clientConfig.js";
// App 会话控制 facade 句柄（上游 v4 B3-b）：只在进程内交接，类型面浏览器安全。
export type { AppControlServiceHandle } from "./app-control/contract.js";
