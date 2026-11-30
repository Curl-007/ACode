export type {
  FileBinaryPreview,
  FileEntry,
  FileMediaPreview,
  FileStat,
  FileTextSlice,
  FileWatchEvent,
  WorkspaceFileEntry,
  SystemInfo,
  AppSettings,
  ElectronReleaseChannel,
  IntegratedTerminalShellDialect,
  IntegratedTerminalShellOption,
  IntegratedTerminalShellSelection,
  Locale,
  LocalePreference,
  ACodeInteractionBehavior,
  TabId,
  TabState,
  ResourceUsageCategory,
  ResourceUsageBaseGroupKey,
  ResourceUsageProcess,
  HostResourceUsageProcess,
  ResourceUsageSnapshot,
  RemoteTargetSnapshot,
  RemoteWorkspaceSessionEntry,
  PersistedWorkspaceSessionEntry,
} from "./protocol.js";
export type { WorkspacePurpose } from "./workspacePurpose.js";
// 桌面端 AppSettings 持久化形状与 onboarding 职业闭集（protocol.ts 400 行闸拆分产物）。
export type { DesktopWindowSizeSettings } from "./desktopAppSettings.js";
export type { AppSettingsOccupation } from "./appSettingsOccupation.js";
export { DEFAULT_LOCALE, SUPPORTED_LOCALES, isLocale } from "./protocol.js";
export { ACODE_VERSION, ACODE_COMMIT, ACODE_BUILD_TIME } from "./version.js";
export type { HelloMessage, HelloAckMessage } from "./handshake.js";
export type { ACodeEnv, ACodeProductFlavor } from "./env.js";
export type { RemoteAssetInstallMode } from "./remoteAssetInstallMode.js";
export type {
  RemoteResourcePackageId,
  RemoteResourcePackageSelection,
} from "./remoteResourcePackages.js";
export type {
  DockerConnectOptions,
  RemoteTarget,
  ServerConnectOptions,
  SSHConnectOptions,
  WSLConnectOptions,
} from "./remoteTarget.js";
export { stripRemoteTargetSecrets } from "./remoteTarget.js";
export {
  normalizeServerEndpoint,
  normalizeServerIdForIdentity,
  resolveServerIdentityId,
} from "./serverEndpoint.js";
export { buildSshRemoteHostKey } from "./remoteSshHostKey.js";
export { buildRemoteEnvironmentKey } from "./remoteEnvironmentKey.js";
export type {
  ShortcutChannel,
  ShortcutCommandEntry,
  ShortcutCommandId,
  ParsedShortcutBinding,
} from "./shortcutCommands.js";
export {
  SHORTCUT_COMMANDS,
  getDefaultShortcutBindings,
  isValidShortcutBinding,
  normalizeShortcutKey,
  parseShortcutBinding,
  serializeShortcutBinding,
} from "./shortcutCommands.js";
export {
  ACODE_ENV,
  ACODE_PRODUCT_FLAVOR,
  ACODE_APP_VERSION_ENV,
  ACODE_APP_IS_PACKAGED_ENV,
  ACODE_BUILD_COMMIT_ID_ENV,
  RUNTIME_ACODE_DEBUG,
  isPackagedACodeDesktopRuntime,
  normalizeACodeEnv,
  normalizeACodeProductFlavor,
} from "./env.js";
export * from "./errors.js";
export type { SessionCreateSource } from "./sessionCreateSource.js";
export { resolveSafeEndpointHostname } from "./endpointHostname.js";
export * from "./validation.js";
export * from "./channel-mention.js";
export * from "./api.js";
// M4：legacy barrel（acode-protocol/）已整删，承重面收编为一组中立模块（见
// apps/acode-cli/specs/m4-shared-barrel-removal.md §0）。legacy-types 同步甄别迁出。
export * from "./acode-protocol-envelope.js";
export * from "./acode-storage-startup.js";
export * from "./userInstructions.js";
export * from "./acode-agent-notifications.js";
export * from "./acode-model-options.js";
export * from "./acode-session-types.js";
export * from "./acode-message-types.js";
export * from "./acode-interaction-types.js";
export * from "./acode-session-runtime-types.js";
export * from "./acode-session-projection.js";
export * from "./acode-session-events.js";
export * from "./acode-session-event-payloads.js";
export * from "./acode-tool-result-display.js";
export * from "./acode-protocol-legacy-survivors.js";
export * from "./acode-protocol-legacy-skew.js";
// 中立叶子原本只经 barrel 的 re-export 暴露到根；barrel 删除后直接暴露（M2-B 模式）。
export * from "./acode-protocol-shared.js";
export * from "./account-access-types.js";
// barrel 的 3 个 `export *` 转发模块里仅这两个此前不在根入口公开面；直接暴露保持既有消费不破。
export * from "./background-bash-output.js";
export * from "./process-diagnostic.js";
export * from "./account-provider-state.js";
export * from "./acode-task-types-core.js";
export * from "./task-realtime-core.js";
export * from "./remote-workspace-identity.js";
export * from "./acode-api-retry-status.js";
export * from "./acode-network-debug-status.js";
export * from "./acode-session-visible-content.js";
export * from "./official-mcp-auth.js";
export * from "./official-mcp-tool-error.js";
export * from "./conversation-message-projection-policy.js";
export * from "./officialPlatformPolicy.js";
export * from "./conversation-preview-artifacts.js";
export * from "./acode-session-task-status.js";
export * from "./acode-tool-projection-memory.js";
export * from "./acode-slash-command-help.js";
export * from "./acodeEndpoint.js";
export * from "./acode-source-headers.js";
export * from "./acode-agent-policy.js";
export * from "./bot-remote-guard.js";
export * from "./acode-agent-registry.js";
export * from "./acode-media-policy.js";
export * from "./media-preview.js";
export * from "./plugin-display-name.js";
export * from "./acode-agent-runtime.js";
export * from "./acode-agent-idle-exit.js";
export * from "./process-v8-heap-guard.js";
export * from "./runtimeEnv.js";
// git posture 意图网关判定器（packages/services/specs/git-posture-gateway.md）：
// 纯函数 argv 形状白名单，services 漏斗与 acode-cli 孪生漏斗共用的单一所有者。
export * from "./git-posture/index.js";
export * from "./sensitive-env-guard.js";
export * from "./dynamic-workflow-feature.js";
// 脚本工作流三档本机产品开关（apps/acode-cli/specs/script-workflow-management-surface.md §3）：
// 刻意独立文件，不与 dynamic-workflow-feature 共用词表文件。
export * from "./script-workflow-feature.js";
// 工具按需检索 App 设置档位（apps/acode-cli/specs/tool-search.md R1/R11）：同为独立
// 文件——App 三值域是 CLI 四值域（@acode/contracts ToolSearchModeSchema）的子集，
// shared 不得深导入 CLI 包，词表在此独立定义。
export * from "./tool-search-feature.js";
export * from "./markdown-artifact-images.js";
export * from "./serviceAuthority.js";
export * from "./server-remote.js";

export interface ICredentialStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
}

export * from "./test-ids.js";
export * from "./test-ids-workflow.js";
export * from "./test-ids-composer-usage-bar.js";
export * from "./channels.js";
export * from "./storage.js";
export * from "./oauth.js";
export * from "./desktopMenu.js";
export * from "./feedback.js";
export * from "./e2e-test-bridge.js";
export * from "./remoteAppConfig.js";
export * from "./helpAppConfig.js";
export * from "./remoteAssetInstallMode.js";
export * from "./onboardingRecord.js";
export * from "./remoteResourcePackages.js";
export * from "./plan-identity.js";
export {
  BROWSER_SCREENSHOT_SURFACE_PREPARE_TIMEOUT_MS,
  BROWSER_VIEW_RESTORE_BOOTSTRAP_URL,
  LOCAL_MEDIA_PREVIEW_SCHEME,
  VISUALIZATION_VENDOR_SCHEME,
  VISUALIZATION_VENDOR_SCHEME_HOST,
  DesktopCommandIds,
  buildLocalMediaPreviewUrl,
  createOpenInEditorRemoteTarget,
} from "./platform.js";
export type { LaunchMarks } from "./launchMarks.js";
export { LAUNCH_MARKS_QUERY_KEY, parseLaunchMarks, serializeLaunchMarks } from "./launchMarks.js";
export type {
  AppNavigationHandler,
  AppNavigationResult,
  AppNavigationTarget,
} from "./app-control/navigation.js";
export type {
  CancelPendingRemoteConnectionRequest,
  BindRemoteWorkspaceSessionContextRequest,
  BotRemoteWorkspaceReconnectedEvent,
  BrowserTabResidencyState,
  BrowserViewCloseTabNotification,
  BrowserViewCloseTabRequest,
  BrowserViewOperationPayload,
  BrowserViewResidencyReportPayload,
  BrowserViewResidencyTransitionPayload,
  BrowserViewRestoredTabShell,
  BrowserViewRestoreTabsRequest,
  BrowserViewScreenshotSurfacePreparePayload,
  BrowserViewScreenshotSurfaceReadyPayload,
  BrowserViewScreenshotSurfaceReleasePayload,
  BrowserViewViewportChangedPayload,
  ChromeBrowserDataImportError,
  ChromeBrowserDataImportResult,
  ConnectRemoteRequest,
  CreateTempTextAttachmentRequest,
  CreateTempTextAttachmentResult,
  SaveFileRequest,
  SaveFileResult,
  PrintPageToPdfResult,
  CaptureBrowserGuestPageClip,
  CaptureBrowserGuestPageRequest,
  CaptureBrowserGuestPageResult,
  DesktopCommandId,
  CuaOsSupport,
  DesktopWindowChromeState,
  DesktopTitleBarTheme,
  DockerContainerInfo,
  EditorInfo,
  ApplicationIconInfo,
  ApplicationIconLocator,
  ApplicationIconRequest,
  BrowserGuestAttachRejectReason,
  BrowserGuestAttachResult,
  EmbeddedBrowserDataClearResult,
  EmbeddedBrowserOpenUrlRequest,
  IPlatformService,
  OpenInEditorRemoteTarget,
  OpenInEditorOptions,
  PostUpdateReleaseNotesPayload,
  RemoteConnectionRuntimeLog,
  RemoteSSHHostKeyChallenge,
  RespondSSHHostKeyChallengeRequest,
  SSHHostKeyChallengeStatus,
  SSHHostKeyDecisionAction,
  RemoteSessionClosedEvent,
  RemoteServiceSession,
  SSHConfigAliasOption,
  SSHConfigAliasUnsupportedReason,
  SSHConfigAliasUnsupportedInfo,
  DesktopZoomState,
  TaskNotificationPayload,
  UpdateCheckResultPayload,
  UpdateStatePayload,
  WindowControlsOverlayMetrics,
  WindowControlsOverlayReadyPayload,
  WSLDistro,
  ACodeStdioTapDevState,
} from "./platform.js";
export type {
  CuaAccessibilitySettingsResult,
  CuaPermissionKind,
  OpenCuaPermissionOnboardingOptions,
  PrepareCuaHelperPermissionDragResult,
} from "./cuaAccessibilitySettings.js";
export type { ACodeTaskCreateResult } from "./acode-task-types.js";
export * from "./acode-task-types.js";
export * from "./automation-types.js";
export * from "./automation-notice.js";
export * from "./automation-manual-trigger.js";
export * from "./off-peak-types.js";
export * from "./background-task-control-merge.js";
export * from "./background-task-controls.js";
export * from "./background-task-notifications.js";
export * from "./background-bash-jobs.js";
export * from "./acode-agent-model-state.js";
export * from "./task-realtime.js";
export { formatTimestamp, formatLogPrefix } from "./log-format.js";
export * from "./model-provider-types.js";
export * from "./model-provider-family.js";
export * from "./provider-family-connection-selection.js";
export * from "./provider-provisioning.js";
export * from "./custom-model-value.js";
export * from "./new-task-defaults.js";
export * from "./model-selection-types.js";
export * from "./model-selection-key.js";
export * from "./model-selection.js";
// 结构化对话引用线格式（apps/acode-cli/specs/conversation-quote-context.md）。
export * from "./conversationSelection.js";
export * from "./legacy-model-provider-identity.js";
export * from "./official-glm-model-id.js";
export * from "./skills-types.js";
export * from "./plugin-official-marketplace-partition.js";
export * from "./skill-sync.js";
export * from "./mcp-sync.js";
export * from "./plugin-sync.js";
export * from "./remote-sync.js";
export * from "./plugin-types.js";
export * from "./subagents-types.js";
export * from "./settings-source.js";
export * from "./settings-errors.js";
export * from "./app-runtime-preferences.js";
export * from "./command-types.js";
export * from "./plugin-marketplaces.js";
// 官方插件 cache 版本目录判据单点（M1 规则 V2/V3 择优与 D2 清理「更旧」判定共享）。
export * from "./plugin-official-cache-version.js";
export * from "./lineChangeStat.js";
export * from "./process-names.js";
export * from "./mcp.js";
export * from "./runtime-tool-runtime.js";
export * from "./git.js";
export * from "./bots.js";
export * from "./assistant-message-parts.js";
export * from "./acodePersistedMessageMerge.js";
export * from "./assistant-presentation.js";
export * from "./tool-call-summary.js";
export * from "./tool-identity.js";
export * from "./streaming-tool-input-preview.js";
export * from "./tool-plan-adapter.js";
export * from "./permission-request-preview.js";
export * from "./settings-sync.js";
export * from "./uuid.js";
export * from "./usage-stats.js";
export * from "./coding-plan-subscription.js";
export * from "./forceUpdate.js";
export * from "./intranetProbe.js";
export * from "./intranetDefaults.js";
export * from "./hooks.js";
export * from "./openrouter-attribution.js";
export * from "./workspaceSessionRestore.js";
export * from "./skill-scan-policy.js";
export * from "./browser-use/index.js";

export * from "./coding-plan-reset.js";
export {
  parseSubagentMarkdownSelection,
  formatSubagentMarkdownModel,
} from "./subagent-markdown-selection.js";
export * from "./memoryDiagnostics.js";
export * from "./database-startup.js";
export * from "./processResourceSample.js";
export * from "./execution-state.js";

export { bashOutputDisplaySchema } from "./bash-output-display.js";

export * from "./localTtft.js";
export * from "./pluginStoreOrder.js";
export * from "./clientConfig.js";
export * from "./pluginStoreOrdering.js";
export * from "./session-debug.js";
export { redactFeedbackText } from "./feedbackPrivacy.js";
// 日志隐私脱敏机制（specs/log-privacy-redaction.md）：敏感键名单源、主机名注册表、
// 身份模型、URL/SID 策略、机密形态、管线工厂与 session id 出网门。
export * from "./sensitiveKeyNames.js";
export * from "./logRedactionHostNames.js";
export * from "./logRedactionIdentity.js";
export * from "./logRedactionUrls.js";
export * from "./logRedactionSecrets.js";
export * from "./logRedactionPipeline.js";
export * from "./sessionEgressGate.js";

export * from "./remoteWorkspaceConnection.js";

export * from "./localDiagnosticReport.js";
// U08 provider 诊断的跨进程契约（specs 见 packages/services/specs/provider-diagnostics.md）。
// 中立叶子：不进 legacy acode-protocol barrel（冻结面只删不增）。
export * from "./providerDiagnostics.js";
