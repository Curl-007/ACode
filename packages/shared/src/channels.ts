/* eslint-disable max-lines -- 通信频道和请求响应映射必须集中定义，避免跨进程 channel 字符串散落。 */
// 直引具体叶子模块而非 "./index.js" barrel：index.ts 对本文件 export *，
// 反向引用 barrel 会形成 channels ↔ index 的文件级循环依赖（forbidCycles 命中）。
import type {
  LoadCliMcpFromUserDirectoryRequest,
  LoadCliMcpFromUserDirectoryResult,
  MigrateLegacyCommonMcpRequest,
  MigrateLegacyCommonMcpResult,
  SaveCliMcpToUserDirectoryRequest,
} from "./mcp.js";
import type { OAuthStateRegistration } from "./oauth.js";
import type { AppSettings, Locale, ResourceUsageSnapshot } from "./protocol.js";
import type { ContentBreadcrumbWirePayload } from "./contentBreadcrumbWire.js";
import type { StorageCleanRequest, StorageCleanResult, StorageUsageSnapshot } from "./storage.js";
import type {
  CancelPendingRemoteConnectionRequest,
  BindRemoteWorkspaceSessionContextRequest,
  BotRemoteWorkspaceReconnectedEvent,
  BrowserViewScreenshotSurfacePreparePayload,
  BrowserViewScreenshotSurfaceReadyPayload,
  BrowserViewScreenshotSurfaceReleasePayload,
  BrowserViewCloseTabNotification,
  BrowserViewCloseTabRequest,
  BrowserViewResidencyReportPayload,
  BrowserViewResidencyTransitionPayload,
  BrowserViewRestoredTabShell,
  BrowserViewRestoreTabsRequest,
  BrowserViewViewportChangedPayload,
  ConnectRemoteRequest,
  DesktopCommandId,
  DesktopTitleBarTheme,
  DockerContainerInfo,
  EmbeddedBrowserOpenUrlRequest,
  EmbeddedBrowserPermissionPromptPayload,
  EmbeddedBrowserPermissionResolvePayload,
  EmbeddedBrowserSitePermissionDecision,
  EditorInfo,
  CreateTempTextAttachmentRequest,
  CreateTempTextAttachmentResult,
  MaterializeWorkflowArtifactFilePayload,
  SaveFileRequest,
  SaveFileResult,
  PrintPageToPdfResult,
  CaptureBrowserGuestPageRequest,
  CaptureBrowserGuestPageResult,
  OpenInEditorOptions,
  PostUpdateReleaseNotesPayload,
  RemoteSessionClosedEvent,
  SSHConfigAliasOption,
  TaskNotificationPayload,
  WSLDistro,
  UpdateCheckResultPayload,
  UpdateStatePayload,
  DesktopZoomState,
  DesktopWindowChromeState,
  WindowControlsOverlayMetrics,
  WindowControlsOverlayReadyPayload,
} from "./platform.js";
import type { BrowserViewportSize } from "./browser-use/command-metadata.js";
import type {
  CuaAccessibilitySettingsResult,
  OpenCuaPermissionOnboardingOptions,
  PrepareCuaHelperPermissionDragResult,
} from "./cuaAccessibilitySettings.js";
import { APP_NAVIGATION_CHANNEL } from "./app-control/navigation.js";
import type { AppNavigationRendererIpc } from "./app-control/navigation.js";

// ============================================================================
// RPC 服务频道 —— 通过 ChannelServer/ChannelClient 传输
// ============================================================================

/** RPC 服务频道名。与 ServiceDescriptor.channelName 对应。 */
export const ServiceChannels = {
  File: "file",
  /** Host 项目组织态服务（上游 v4 B2）。 */
  Project: "project",
  /** 远端项目入口缓存（上游 v4 B2）。 */
  RemoteProjects: "remote-projects",
  /** 受管 worktree 生命周期唯一管理者（上游 v4 A1；仅本地桌面 Host）。 */
  ManagedWorktrees: "managed-worktrees",
  /** 扩展门面（上游 v4 B1；仅本地桌面 Window Host，不进远程 workspace RPC）。 */
  Extensions: "extensions",
  /** 扩展视图与「请 Renderer 执行」回执通道（上游 v4 B1）。 */
  ExtensionViews: "extension-views",
  /** Gen UI 服务（上游 v4 B5-b）：文档读取、widget 状态与沙箱准备。 */
  GenUi: "gen-ui",
  /** 扩展授权门面（上游 v4 B1-d 剩余批）：授予、撤销、启用确认与最近操作。 */
  ExtensionGrants: "extension-grants",
  MediaPreview: "media-preview",
  System: "system",
  Terminal: "terminal",
  /** Git 服务 */
  Git: "git",
  /** Git checkpoint 服务 */
  GitCheckpoint: "git-checkpoint",
  Setting: "setting",
  /** 凭据管理（从 main IPC 迁移到 host RPC） */
  Credential: "credential",
  /** Computer Use Helper macOS 权限服务 */
  CuaPermission: "cua-permission",
  /** producer-owned PiP session presentation client */
  CuaPipSession: "cua-pip-session",
  /** 跨窗口广播 */
  Broadcast: "broadcast",
  /** ACode task wrapper 服务 */
  ACodeTask: "acode-task",
  /** 窗口 Host 聚合 workspace/task 投影与列表写路由 */
  WindowController: "window-controller",
  /** ACode Protocol agent 服务 */
  ACodeAgent: "acode-agent",
  /** ACode session 应用服务 */
  ACodeSession: "acode-session",
  /** 文件系统监视服务 */
  FileWatcher: "file-watcher",
  /** OAuth 认证服务 */
  OAuth: "oauth",
  /** 新 Provider Config 的设置读写 Facade */
  ProviderSettings: "provider-settings",
  /** 新 Provider Registry 的模型选择 Facade */
  ModelSelection: "model-selection",
  /** 远端 Environment 内部 Provider Provisioning target */
  ProviderProvisioningTarget: "provider-provisioning-target",
  /** 本地 usage 统计服务 */
  UsageStats: "usage-stats",
  /** Coding Plan 订阅购买服务 */
  CodingPlanSubscription: "coding-plan-subscription",
  ClientConfig: "client-config",
  /** ACode 客户端场景配置服务 */
  ClientScenes: "client-scenes",
  /** Skills 管理服务 */
  Skills: "skills",
  /** SSH 远程 skills 同步服务 */
  SkillSync: "skill-sync",
  /** SSH 远程 MCP 同步服务 */
  McpSync: "mcp-sync",
  /** SSH 远程 plugin 同步服务 */
  PluginSync: "plugin-sync",
  /** 插件管理服务 */
  Plugins: "plugins",
  /** 设置页插件管理服务（UI 平台能力面收敛，不再直触 acodeAgentService） */
  PluginManagement: "plugin-management",
  /** Subagents 管理服务 */
  Subagents: "subagents",
  /** Commands 管理服务 */
  Commands: "commands",
  /** Hooks 管理服务 */
  Hooks: "hooks",
  /** Memory 管理服务 */
  Memory: "memory",
  /** 首次启动设置同步服务 */
  SettingsSync: "settings-sync",
  /** Bots 远程聊天控制服务 */
  Bots: "bots",
  /** 用户反馈工单服务 */
  Feedback: "feedback",
  /** Composer 附件在 host-local 与 remote runtime 之间的预传服务 */
  PromptAttachmentTransfer: "prompt-attachment-transfer",
  /** 闲时任务管理服务（与 automation 服务面独立） */
  OffPeakTask: "off-peak-task",
  /** Onboarding 完成记录服务（本地持久化，后续上传服务器） */
  OnboardingRecord: "onboarding-record",
} as const;

export type ServiceChannelName = (typeof ServiceChannels)[keyof typeof ServiceChannels];

// ============================================================================
// 平台频道 —— 仅 Desktop main 进程能处理的操作（Electron IPC）
// ============================================================================

/** Electron IPC 频道名。仅在 preload ↔ main 之间使用。 */
export const PlatformChannels = {
  /** 打开系统目录选择框 */
  SelectDirectory: "acode:select-directory",
  /** 打开系统文件选择框 */
  SelectFile: "acode:select-file",
  /** 打开系统多文件选择框 */
  SelectFiles: "acode:select-files",
  /** Renderer → Main：写入宿主 ~/.acode 临时文本附件 */
  CreateTempTextAttachment: "acode:create-temp-text-attachment",
  /** Renderer → Main：通过原生另存为对话框保存文件 */
  SaveFile: "acode:save-file",
  /** Renderer → Main：用 Chromium 打印引擎把当前页面 print 媒体版面导出为 PDF */
  PrintToPdf: "acode:print-to-pdf",
  /** Renderer → Main：在 main 截取内置浏览器 guest 当前视口为 PNG（renderer 侧 capturePage 会原生崩溃） */
  CaptureBrowserGuestPage: "acode:capture-browser-guest-page",
  /** Main → Renderer：转发远程连接过程日志 */
  RemoteConnectionLog: "acode:remote-connection-log",
  /** Main → Renderer：认证前等待用户确认的 SSH 主机密钥候选 */
  RemoteSSHHostKeyChallenge: "acode:remote-ssh-host-key-challenge",
  /** Renderer → Main：回传绑定 requestId/challengeId 的 SSH 主机密钥决策 */
  RespondSSHHostKeyChallenge: "acode:respond-ssh-host-key-challenge",
  /** Main → Renderer：远程 workspace session 已关闭 */
  RemoteSessionClosed: "acode:remote-session-closed",
  /** Main → Renderer：Bot 已触发远端 workspace 重连成功 */
  BotRemoteWorkspaceReconnected: "acode:bot-remote-workspace-reconnected",
  /** 检查目录是否已在其他窗口打开，如果是则激活该窗口 */
  ActivateOrSetWorkspace: "acode:activate-or-set-workspace",
  /** 建立 SSH 远程连接 */
  ConnectRemote: "acode:connect-remote",
  /** 取消当前窗口正在进行中的远程连接 */
  CancelPendingRemoteConnection: "acode:cancel-pending-remote-connection",
  /** Renderer → Main：绑定远程 logical session 的 canonical workspace context */
  BindRemoteWorkspaceSessionContext: "acode:bind-remote-workspace-session-context",
  /** 释放当前窗口里的远程 session */
  DisposeRemoteSession: "acode:dispose-remote-session",
  /** Renderer → Main：检查本机 Docker daemon 是否可用 */
  IsDockerAvailable: "acode:is-docker-available",
  /** Renderer → Main：列出本机可用的 WSL 发行版 */
  ListWSLDistros: "acode:list-wsl-distros",
  /** Renderer → Main：列出当前可连接的 Docker 容器 */
  ListDockerContainers: "acode:list-docker-containers",
  /** Renderer → Main：列出 SSH config 里可用于快速填表的 alias */
  ListSSHConfigAliases: "acode:list-ssh-config-aliases",
  /** Renderer → Main：从用户目录加载 CLI MCP 配置 */
  LoadMcpFromUserDirectory: "acode:load-mcp-from-user-directory",
  /** Renderer → Main：保存 CLI MCP 配置到用户目录 */
  SaveMcpToUserDirectory: "acode:save-mcp-to-user-directory",
  /** Renderer 日志转发到 main 进程统一存储 */
  Log: "acode:log",
  /** Renderer → Main：同步当前窗口所有 tab 的 workspace 路径 */
  SyncWindowTabs: "acode:sync-window-tabs",
  /** Renderer → Main：同步当前窗口的未读 task 数 */
  SyncWindowUnreadCount: "acode:sync-window-unread-count",
  /** Renderer → Main：当前窗口 active task，只更新 Main 的临时焦点映射。 */
  SyncActiveTaskSession: "acode:sync-active-task-session",
  /** Renderer → Main：同步 main 进程需即时感知的应用设置 */
  SyncAppSettings: "acode:sync-app-settings",
  /** Renderer → Main：快捷键设置页录制态开关；true = main 暂时摘除可配置菜单 accelerator */
  SetShortcutRecordingActive: "acode:set-shortcut-recording-active",
  /** Main → Renderer：聚焦到指定 workspace 路径的 tab */
  FocusTab: "acode:focus-tab",
  /** Main → Renderer：菜单触发新建 tab */
  NewTab: "acode:new-tab",
  /** Main → Renderer：菜单或快捷键请求关闭当前上下文 */
  CloseActiveContextRequest: "acode:close-active-context-request",
  /** Main → Renderer：内置 webview 请求打开新的浏览器 tab */
  OpenBrowserUrl: "acode:open-browser-url",
  /** Main → Renderer：agent 首次 browser 命令建好受控 view，通知 renderer 自动开 browser-use tab */
  BrowserViewReady: "acode:browser-view-ready",
  /** Main → Renderer：agent 正在操作某个 browser-use tab，renderer 临时显示状态图标 */
  BrowserViewOperation: "acode:browser-view-operation",
  /** Main → Renderer：browser visibility capability 显示/隐藏 IAB 右侧面板 */
  BrowserViewVisibility: "acode:browser-view-visibility",
  /** Main → Renderer：Agent 设置/重置目标 tab viewport */
  BrowserViewViewportChanged: "acode:browser-view-viewport-changed",
  /** Main → Renderer：截图前请求 owner renderer 准备后台 guest 合成表面。 */
  BrowserViewScreenshotSurfacePrepare: "acode:browser-view-screenshot-surface-prepare",
  /** Renderer → Main：目标 guest 连续两个 animation frame 的 viewport 已稳定。 */
  BrowserViewScreenshotSurfaceReady: "acode:browser-view-screenshot-surface-ready",
  /** Main → Renderer：截图结束或准备失败，释放临时后台合成层。 */
  BrowserViewScreenshotSurfaceRelease: "acode:browser-view-screenshot-surface-release",
  /** Main → Renderer：agent close 命令 detach 受控 guest 后，通知 renderer 卸载对应 tab */
  BrowserViewCloseTab: "acode:browser-view-close-tab",
  /** Main → Renderer：预算淘汰时卸载 guest，但保留 logical tab shell。 */
  BrowserViewSuspend: "acode:browser-view-suspend",
  /** Main → Renderer：为 suspended shell 重新挂载 guest。 */
  BrowserViewRestore: "acode:browser-view-restore",
  /** Main → Renderer：菜单触发新建任务 */
  NewTask: "acode:new-task",
  /** Main → Renderer：菜单触发打开工作区 */
  OpenWorkspace: "acode:open-workspace",
  /** Main → Renderer：deep link 直接打开指定本地工作区目录 */
  OpenWorkspacePath: "acode:open-workspace-path",
  /** Main → Renderer：打开内置反馈对话框 */
  OpenFeedbackDialog: "acode:open-feedback-dialog",
  /** Main → Renderer：打开我的工单面板 */
  OpenTicketsPanel: "acode:open-tickets-panel",
  /** Main → Renderer：窗口全屏状态变化 */
  WindowFullscreenChanged: "acode:window-fullscreen-changed",
  /** Renderer → Main：读取窗口最大化状态与系统原生圆角能力 */
  GetDesktopWindowChromeState: "acode:get-desktop-window-chrome-state",
  /** Main → Renderer：窗口最大化状态与系统原生圆角能力变化 */
  DesktopWindowChromeStateChanged: "acode:desktop-window-chrome-state-changed",
  /** Main → Renderer：原生窗口控制区安全边距变化 */
  WindowControlsOverlayChanged: "acode:window-controls-overlay-changed",
  /** Preload → Main：preload 已同步读到当前窗口控制区安全边距 */
  WindowControlsOverlayReady: "acode:window-controls-overlay-ready",
  /** 获取资源管理器快照（CPU / 内存，按基础服务、内置插件、社区插件归类） */
  GetResourceUsageSnapshot: "acode:get-resource-usage-snapshot",
  SetResourceUsageSamplingActive: "acode:set-resource-usage-sampling-active",
  /** 打开资源管理器窗口（其他窗口触发） */
  OpenResourceManager: "acode:open-resource-manager",
  /** 资源管理器「存储」tab：开始扫描本机 .acode 占用（main 持有 StorageService，Worker 线程遍历） */
  StorageStartScan: "acode:storage-start-scan",
  /** 资源管理器「存储」tab：取消扫描 */
  StorageCancelScan: "acode:storage-cancel-scan",
  /** 资源管理器「存储」tab：读取最近一次快照 */
  StorageGetSnapshot: "acode:storage-get-snapshot",
  /** 资源管理器「存储」tab：按类别清理 */
  StorageClean: "acode:storage-clean",
  /** 资源管理器「存储」tab：在系统文件管理器中定位数据根内的路径 */
  StorageRevealPath: "acode:storage-reveal-path",
  /** Main → 资源管理器 renderer：扫描进度快照推送 */
  StorageScanProgress: "acode:storage-scan-progress",
  /** Renderer → Main：打开外部 URL（用于 OAuth 跳转浏览器） */
  OpenExternal: "acode:open-external",
  /** Renderer → Main：查询当前语言下是否存在可用的用户社群入口 */
  CanOpenCommunity: "acode:can-open-community",
  /** Renderer → Main：在系统文件管理器中打开路径 */
  OpenInFileManager: "acode:open-in-file-manager",
  /** Renderer → Main：使用系统默认应用打开本地文件 */
  OpenExternalFile: "acode:open-external-file",
  /** Renderer → Main：打开 ACode Computer Use 权限引导 */
  OpenCuaPermissionOnboarding: "acode:open-cua-permission-onboarding",
  /** Renderer → Main：取消当前 renderer 发起的一次权限引导 participant */
  CancelCuaPermissionOnboarding: "acode:cancel-cua-permission-onboarding",
  /**
   * Renderer → Main：预热并缓存已验证的 Helper 路径 + bundle 指纹。
   * 必须在拖拽浮窗挂载时调用 —— dragstart 链路里不允许任何异步 I/O。
   */
  PrepareCuaHelperPermissionDrag: "acode:prepare-cua-helper-permission-drag",
  /** Renderer → Main：把已验证的 Helper.app 同步拖出到 macOS 权限列表 */
  StartCuaHelperPermissionDrag: "acode:start-cua-helper-permission-drag",
  /**
   * Renderer → Main：拖拽手势结束。
   * 拖完授权即完成，浮窗该让位（用户此时要看设置页和系统的重启提示）。必须等 dragend 而不是
   * 在 dragstart 里就收窗：startDrag 只是把 drag session 交给 OS，非阻塞，drag source
   * 立刻消失可能打断正在进行的拖拽。
   */
  NotifyCuaHelperPermissionDragEnded: "acode:notify-cua-helper-permission-drag-ended",
  /** Renderer → Main：上报 OAuth state 用于 deep link 路由 */
  OAuthRegisterState: "acode:oauth-register-state",
  /** Main → Renderer：转发 deep link URL */
  OAuthCallback: "acode:oauth-callback",
  /** Main → Renderer：转发支付 deep link URL */
  PaymentCallback: "acode:payment-callback",
  /** Renderer → Main：OAuth 回调已处理完成，可继续后置启动流程 */
  OAuthCallbackHandled: "acode:oauth-callback-handled",
  /** Renderer → Main：renderer 已就绪，可接收缓存的 deep link */
  RendererReady: "acode:renderer-ready",
  /** Renderer → Main：触发任务完成/失败的系统通知 */
  ShowTaskNotification: "acode:show-task-notification",
  /** Main → Preload：通知 renderer 播放任务通知提示音 */
  TaskNotificationSound: "acode:task-notification-sound",
  /** Main → Preload：用户点击了系统通知，携带 taskId 让 renderer 跳转到对应任务 */
  TaskNotificationClick: "acode:task-notification-click",
  /**
   * Renderer ↔ Main：App 会话控制的窗口导航（上游 v4 B3-c）。
   * renderer 上报 generation/结果，main 下发 open/cancel；字面量来自 shared 导航协议。
   */
  AppControlNavigation: APP_NAVIGATION_CHANNEL,
  /** Renderer → Main：导出日志（打包 ~/.acode/v2 及外部 agent 日志为 zip 并在 Finder 中显示） */
  ExportLogs: "acode:export-logs",
  /** Renderer → Main：截取当前窗口作为反馈附件 */
  CaptureWindowScreenshot: "acode:capture-window-screenshot",
  /**
   * Renderer → Main：`<webview>` guest dom-ready 后上报 webContentsId，
   * main 用 BrowserGuestManager attach 该 guest（fire-and-forget）。CDP-on-guest pivot。
   */
  BrowserViewAttachGuest: "acode:browser-view-attach-guest",
  /** Renderer → Main：重建 `<webview>` 前主动断开旧 guest 的 CDP。 */
  BrowserViewDetachGuest: "acode:browser-view-detach-guest",
  /** Renderer → Main：用户显式关闭 Browser tab。 */
  BrowserViewCloseTabFromRenderer: "acode:browser-view-close-tab-from-renderer",
  /** Renderer → Main：上报 Browser tab residency/display facts。 */
  BrowserViewReportResidency: "acode:browser-view-report-residency",
  /** Renderer → Main：指定 generation 的 guest 已卸载。 */
  BrowserViewSuspendReady: "acode:browser-view-suspend-ready",
  /** Renderer → Main：用户访问 suspended tab，请求恢复。 */
  BrowserViewEnsureResident: "acode:browser-view-ensure-resident",
  /** Renderer → Main：读取 workspace/task 的持久化 logical shells。 */
  BrowserViewRestoreTabs: "acode:browser-view-restore-tabs",
  /** Renderer → Main：自由尺寸拖拽/开关回写目标 guest viewport */
  BrowserViewUpdateViewport: "acode:browser-view-update-viewport",
  /** Embedded Browser preload → Main：在网页原生 Dialog 创建前同步请求可信系统框。 */
  EmbeddedBrowserJavaScriptDialog: "acode:embedded-browser-javascript-dialog",
  /** Renderer → Main：把自动发现的本机 Chrome Profile 数据一次性导入内置浏览器分区。 */
  ImportChromeBrowserData: "acode:import-chrome-browser-data",
  /** Renderer → Main：清理内置浏览器缓存或全部站点数据。 */
  ClearEmbeddedBrowserData: "acode:clear-embedded-browser-data",
  /** Main → Renderer：通知有新版本已下载完毕，可以重启安装 */
  UpdateReady: "acode:update-ready",
  /** Main → Renderer：用户手动点击"检查更新"后的结果反馈（toast 用） */
  UpdateCheckResult: "acode:update-check-result",
  /** Main → Renderer：自动更新持续状态变化（菜单 UI 用） */
  UpdateStateChanged: "acode:update-state-changed",
  /** Renderer → Main：主动获取当前自动更新状态（菜单打开时补偿事件丢失） */
  GetUpdateState: "acode:get-update-state",
  /** Renderer → Main：开始下载当前已发现的自动更新 */
  DownloadUpdate: "acode:download-update",
  /** Renderer → Main：取消当前正在下载的自动更新 */
  CancelUpdateDownload: "acode:cancel-update-download",
  /** Renderer → Main：打开独立自动更新窗口 */
  OpenUpdateStatusWindow: "acode:open-update-status-window",
  /** Renderer → Main：读取自动更新偏好 */
  GetAutoUpdatePreferences: "acode:get-auto-update-preferences",
  /** Renderer → Main：写入“自动下载并安装更新”偏好 */
  SetAutoDownloadAndInstallUpdates: "acode:set-auto-download-and-install-updates",
  /** Renderer → Main：查询桌面端正在运行的会话数量 */
  GetDesktopSessionActivity: "acode:get-desktop-session-activity",
  /** Renderer → Main：读取当前窗口页面缩放档位 */
  GetDesktopZoomLevel: "acode:get-desktop-zoom-level",
  /** Main → Renderer：当前窗口页面缩放档位变化 */
  DesktopZoomLevelChanged: "acode:desktop-zoom-level-changed",
  /** Renderer → Main：读取开发态 stdio tap proxy 开关状态 */
  GetACodeStdioTapDevState: "acode:get-acode-stdio-tap-dev-state",
  /** Main → Renderer：本地 setting.json 已由 main 进程更新 */
  SettingsChanged: "acode:settings-changed",
  /** Main → Renderer：应用语言已切换 */
  ApplicationLocaleChanged: "acode:application-locale-changed",
  /** Renderer → Main：读取宿主系统语言 */
  GetSystemLocale: "acode:get-system-locale",
  /** Main → Renderer：更新安装后的版本说明 */
  PostUpdateReleaseNotes: "acode:post-update-release-notes",
  /** Renderer → Main：确认版本说明已读 */
  AcknowledgePostUpdateReleaseNotes: "acode:ack-post-update-release-notes",
  /** Renderer → Main：跳过当前已发现的自动更新版本 */
  SkipUpdateVersion: "acode:skip-update-version",
  /** Renderer → Main：用户确认重启安装更新 */
  QuitAndInstallUpdate: "acode:quit-and-install-update",
  /** Renderer → Main：获取系统中已安装的编辑器/终端列表（含图标） */
  GetInstalledEditors: "acode:get-installed-editors",
  /** Renderer → Main：按 bundle id 获取系统应用图标 */
  GetApplicationIcon: "acode:get-application-icon",
  /** Renderer → Main：用指定编辑器打开路径 */
  OpenInEditor: "acode:open-in-editor",
  /** Renderer → Main：执行桌面窗口级命令 */
  ExecuteDesktopCommand: "acode:execute-desktop-command",
  /** Renderer → Main：同步应用菜单语言，用于重建原生菜单 */
  SetApplicationLocale: "acode:set-application-locale",
  /** Renderer → Main：同步标题栏亮暗色，用于原生窗口控制按钮配色 */
  SetTitleBarTheme: "acode:set-title-bar-theme",
  /** Renderer → Main：迁移旧版 Common MCP 配置 */
  MigrateLegacyCommonMcp: "acode:migrate-legacy-common-mcp",
  /** Renderer → Main：获取当前设备的稳定标识符（deviceMid） */
  GetDeviceId: "acode:get-device-id",
  // ── 嵌入式浏览器站点权限（specs/embedded-browser-site-permissions.md）──
  /** Main → Renderer：未决权限请求弹窗（单向 send；弹窗窗不可用时 main 同步拒） */
  EmbeddedBrowserPermissionPrompt: "acode:embedded-browser-permission-prompt",
  /** Renderer → Main：弹窗应答（单向 send；未知/过期 requestId 按 deny-once 结算） */
  EmbeddedBrowserPermissionResolve: "acode:embedded-browser-permission-resolve",
  /** Renderer → Main：读取站点权限持久表（设置页管理面） */
  GetEmbeddedBrowserSitePermissions: "acode:get-embedded-browser-site-permissions",
  /** Renderer → Main：重置某 origin 的某权限（删该条记录） */
  ResetEmbeddedBrowserSitePermission: "acode:reset-embedded-browser-site-permission",
  /** Renderer → Main：清空全部站点权限 */
  ClearEmbeddedBrowserSitePermissions: "acode:clear-embedded-browser-site-permissions",
  // ── workflow artifact 物化（specs/workflow-artifact-materialization.md）──
  /** Renderer → Main：把 renderer 已持有的产物字节落盘为一次性文件并返回本地路径 */
  MaterializeWorkflowArtifactFile: "acode:materialize-workflow-artifact-file",
  // ── 运行时网络观测（specs/runtime-network-capture.md）──
  /** Renderer（资源管理器）→ Main：开关 agent 网络抓包（main 经 host 转 v4 命令） */
  NetworkCaptureSetEnabled: "acode:network-capture-set-enabled",
  /** Renderer → Main：读取抓包开关状态（agent 重启后按此重发） */
  NetworkCaptureGetState: "acode:network-capture-get-state",
  /** Main → Renderer：观测记录批量推送（单向 send，仅资源管理器窗口接收） */
  NetworkCaptureRecords: "acode:network-capture-records",
  // ── 页内查找（specs/find-in-page.md）──
  /** Renderer → Main：页内查找（webContents.findInPage 三路竞速封装；超时/目标丢失 fail-soft 返回 {0,0}） */
  FindInPage: "acode:find-in-page",
  /** Renderer → Main：清除查找高亮（查询低于阈值/关闭查找栏，会话保留） */
  StopFindInPage: "acode:stop-find-in-page",
  /** Renderer → Main：结束查找会话（清高亮 + 拆失效链监听） */
  EndFindInPageSession: "acode:end-find-in-page-session",
  /** Main → Renderer：请求打开查找栏（主菜单/accelerator 入口的单向推送） */
  OpenFindInPage: "acode:open-find-in-page",
  /** Renderer → Main：二期 provider 双路能力申报（provider 注册表非空即 true；main 失效链会复位） */
  FindInPageProviderActive: "acode:find-in-page-provider-active",
  /** Main → Renderer：provider 路查找请求（单向 send，epoch 守卫；specs/find-in-page.md R8-R10） */
  FindInPageDispatch: "acode:find-in-page-dispatch",
  /** Renderer → Main：provider 路查找结果申报（main 运行时校验后按 epoch 结算 pending） */
  FindInPageReport: "acode:find-in-page-report",
  /** Main → Renderer：清除 provider 路 CSS Custom Highlight 高亮（单向 send） */
  FindInPageClear: "acode:find-in-page-clear",
  // ── 卡顿归因深化层（specs/main-stall-diagnostics.md R11/R12）──
  /** Renderer → Main：内容状态面包屑（send-only，桶化 payload，main 侧 fail-closed 校验） */
  ContentBreadcrumb: "acode:content-breadcrumb",
  /** Renderer → Main：window.print() 前/后上报（send-only boolean，print() 假死守卫） */
  PrintCall: "acode:print-call",
  // ── 嵌入内容可编辑焦点让路（specs/embedded-content-focus-yield.md）──
  /** Renderer → Main：嵌入第三方内容面可编辑焦点上报（send-only boolean） */
  SyncEmbeddedEditableFocus: "acode:sync-embedded-editable-focus",
  // ── 支持包导出（specs/log-privacy-redaction.md）──
  /** Renderer → Main：导出分节支持包，返回保存路径或 null（失败/取消） */
  ExportSupportBundle: "acode:export-support-bundle",
  // ── 本地诊断报告（specs/local-diagnostic-report.md，U12）──
  /**
   * Renderer → Main：采集 Desktop 拥有的诊断事实（app 版本/OS/arch/locale/能力面）。
   * 这些事实只有 main 进程可靠知道（`app.getVersion()` 等），renderer 不得自行猜测。
   */
  CollectLocalDiagnostics: "acode:collect-local-diagnostics",
  /**
   * Renderer → Main：把已脱敏的报告 JSON 存盘（save dialog + 写文件）。
   * main 是哑 sink：不 re-parse、不改写字节，只做大小上限校验与落盘。
   */
  SaveDiagnosticReport: "acode:save-diagnostic-report",
  // ── MCP Apps 沙箱（上游 v4 B5-b）──
  /** Renderer → Main：当前宿主窗口 webContents id（登记时作为 owner） */
  PluginSandboxOwnerWebContentsId: "acode:plugin-sandbox-owner-web-contents-id",
  /** Renderer → Main：为指定代际的 guest 保持可逆后台执行 */
  PluginSandboxExecutionActive: "acode:plugin-sandbox-execution-active",
  /** Renderer → Main：仅宿主操作可用的截图复制 */
  PluginSandboxCopyImage: "acode:plugin-sandbox-copy-image",
  /** Renderer → Main：释放沙箱（带 initId 时只释放捕获的登记） */
  PluginSandboxDispose: "acode:plugin-sandbox-dispose",
  /** Renderer → Main：消费一次性用户手势 */
  PluginSandboxConsumeUserGesture: "acode:plugin-sandbox-consume-user-gesture",
} as const;

export type PlatformChannelName = (typeof PlatformChannels)[keyof typeof PlatformChannels];

// ============================================================================
// 页内查找类型 —— specs/find-in-page.md（desktop main ↔ renderer）
// ============================================================================

/** 页内查找请求（Renderer → Main）。 */
export interface FindInPageRequest {
  /** 查询文本；起搜阈值（CJK 单字即搜、拉丁 3 字符）由两端各自把门。 */
  text: string;
  /** true = 增量续搜（输入流）；false = 重开一轮搜索（步进导航语义）。 */
  findNext: boolean;
  /** 步进方向；缺省 true（向前）。 */
  forward?: boolean;
}

/** 页内查找结果。activeIndex 为 1-based；{0,0} = 无匹配或 fail-soft 收口。 */
export interface FindInPageResult {
  activeIndex: number;
  total: number;
  /**
   * 二期 provider 路：active 命中是否位于已渲染窗口（false = 落在虚拟化列表未渲染区，
   * 需 loadRest 物化后才可定位）。原生路/缺席 = 不携带（向后兼容）。
   */
  activeInRenderedWindow?: boolean;
  /**
   * 二期 provider 路：存在无加载能力（未注册 loadRest）且申报有未渲染内容的虚拟化
   * 作用域——未渲染区不可搜，计数只反映可搜区，不作假命中。缺席 = 全部可搜或原生路。
   */
  hasUnsearchableRegions?: boolean;
}

/** 二期 provider 路：Main → Renderer 查找请求（FindInPageDispatch 载荷）。 */
export interface FindInPageDispatchPayload {
  /** 会话 epoch（main per-sender 单调递增）；report 必须原样带回，失配即被丢弃。 */
  epoch: number;
  text: string;
  findNext: boolean;
  /** 步进方向；dispatch 时已归一（缺省 true 在 main 侧补齐）。 */
  forward: boolean;
}

/** 二期 provider 路：Renderer → Main 结果申报（FindInPageReport 载荷）。 */
export interface FindInPageReportPayload {
  epoch: number;
  result: FindInPageResult;
}

// ============================================================================
// 卡顿归因深化层类型 —— specs/main-stall-diagnostics.md R11（内容面包屑 wire 契约）
// ============================================================================

// 契约类型收敛在叶子模块 contentBreadcrumbWire.ts（platform.ts 的
// IPlatformService.sendContentBreadcrumb 同消费；channels → platform 已有导入边，
// platform 不得反向导入 channels）。此处 re-export 保持通道面消费入口不变。
export type { ContentBreadcrumbWirePayload } from "./contentBreadcrumbWire.js";

// ============================================================================
// 内置 WebView 频道 —— 固定 guest preload ↔ embedder renderer
// ============================================================================

/** Electron `<webview>` 的 `sendToHost` / `ipc-message` 频道，不经过 main process。 */
export const EmbeddedBrowserWebviewChannels = {
  /** Guest 无法继续消费某方向的滚动时，把二维 delta 转交自由尺寸画布。 */
  WheelBoundary: "acode:embedded-browser-wheel-boundary",
  /**
   * 设计运行时的页面事件（packages/ui/specs/browser-design-mode-port.md）：页面主世界
   * `window.postMessage` 带命名空间的信封，preload 校验后把 `events` 数组转给宿主。
   */
  DesignEvents: "acode:embedded-browser-design-events",
  /**
   * 页面上按下 Cmd/Ctrl + Z（Shift 为重做），且按键当下的目标不是可编辑元素：preload 隔离世界只认 isTrusted 的按键，
   * 页面脚本发不出这条，设计工具据此撤销 / 重做源码写回。
   */
  DesignUndoShortcut: "acode:embedded-browser-design-undo-shortcut",
} as const;

/** 设计运行时 postMessage 信封：`{ [messageKey]: 1, events: unknown[] }`；events 序列化后超过上限（UTF-8 字节）的消息 preload 直接丢弃。 */
export const EMBEDDED_BROWSER_DESIGN_BRIDGE = {
  messageKey: "__acodeDesign",
  maxMessageBytes: 256 * 1024,
} as const;

export interface EmbeddedBrowserWheelBoundaryPayload {
  deltaX: number;
  deltaY: number;
}

// ============================================================================
// Coding Plan WebView 频道 —— 官网页 preload ↔ App renderer
// ============================================================================

/**
 * Electron `<webview>`（partition=persist:acode-coding-plan）的 `sendToHost` / `ipc-message` 频道。
 * 官网页通过 preload 注入的 window.acodeBridge 调用，不经过 main process。
 */
export const CodingPlanWebviewChannels = {
  /** 官网页购买成功后通知 App 刷新 entitlements 并关闭 webview。 */
  PurchaseComplete: "acode:coding-plan-purchase-complete",
} as const;

/** 购买完成回传 payload。provider 与官网 CodingPlanProvider / auth-ready 事件 detail.provider 同构。 */
export interface CodingPlanPurchaseCompletePayload {
  provider: "zai" | "bigmodel";
  /** 客户端时间戳，用于 App 侧去重/日志，不参与判等。 */
  timestamp: number;
}

/**
 * 官网页 window.__acodeLang__ 的取值，与 App IntlProvider 的 Locale 一致。
 * App locale 变化时通过 executeJavaScript 重写此变量并派发 lang-change 事件。
 */
export type CodingPlanWebviewLocale = "zh-CN" | "en-US";

/**
 * 官网页 lang-change 事件 detail。App 用 executeJavaScript 在 main world 派发
 * `acode-coding-plan-lang-change` CustomEvent，website 侧（acodeBridge.onLangChange 或
 * 直接 window.addEventListener）订阅后切换 copy。
 */
export interface CodingPlanWebviewLangChangeDetail {
  locale: CodingPlanWebviewLocale;
}

// ============================================================================
// 内部传输频道 —— 框架级别的通信
// ============================================================================
/** 内部传输频道。用于 MessagePort 转发等框架级通信。 */
export const InternalChannels = {
  DatabaseStartupState: "acode:database-startup-state",
  DatabaseStartupControl: "acode:database-startup-control",
  /** main → renderer 转发 MessagePort（通过 webContents.postMessage） */
  ServicePort: "acode:service-port",
  /** main → renderer 转发窗口 Host 的 scoped MessagePort */
  ScopedServicePort: "acode:scoped-service-port",
  /** renderer → main：scoped MessagePort 已注册，可安全切换 attachment */
  ScopedServicePortReady: "acode:scoped-service-port-ready",
  /** preload → renderer：主进程已确认系统通知展示，renderer 可播放提示音 */
  TaskNotificationSound: "acode:task-notification-sound",
  /** main → 宿主 renderer：转交沙箱 RPC MessagePort（上游 v4 B5-b；preload 转 window.postMessage） */
  PluginSandboxPorts: "acode:plugin-sandbox-ports",
} as const;

/** 沙箱 guest 与 relay shell 之间的 postMessage 通道（上游 v4 B5-b）。 */
export const PluginSandboxChannels = {
  /** main → guest：交 port1 与资源声明的 iframe allow */
  Init: "acode:plugin-sandbox-init",
} as const;

/** @deprecated `/ws` 已忽略该头；保留常量仅供旧客户端兼容。 */
export const ACODE_RPC_CLIENT_MODE_HEADER = "x-acode-rpc-client-mode";
/** desktop 先经受保护 HTTP endpoint 申请，再在 `/ws/host` 握手时一次性消费。 */
export const ACODE_RPC_HOST_CAPABILITY_HEADER = "x-acode-rpc-host-capability";

// ============================================================================
// 进程间消息类型 —— main ↔ host process 之间的 postMessage
// ============================================================================

/** main → host process 的初始化消息类型 */
export const HostMessageTypes = {
  DatabaseStartupControl: "database-startup-control",
  /** 初始化本地服务 */
  InitLocal: "init-local",
  /** main → window Host：在当前窗口建立一个远程 logical session */
  ConnectRemoteWorkspace: "connect-remote-workspace",
  /** main → window Host：取消尚未完成的远程连接 */
  CancelRemoteWorkspaceConnect: "cancel-remote-workspace-connect",
  /** main → window Host：回传已绑定 request/challenge 的 SSH 主机密钥决策 */
  SSHHostKeyDecision: "ssh-host-key-decision",
  /** main → window Host：为 logical session 绑定 canonical workspace 身份 */
  BindRemoteWorkspaceContext: "bind-remote-workspace-context",
  /** main → window Host：释放一个远程 logical session */
  DisposeRemoteWorkspaceSession: "dispose-remote-workspace-session",
  /** main → host：复用现有服务，对新的 RPC MessagePort 暴露服务 */
  AttachServicePort: "attach-service-port",
  /** main → host：精确释放一个 RPC MessagePort attachment */
  DetachServicePort: "detach-service-port",
  /** 窗口关闭，清理资源 */
  Dispose: "dispose",
  /** 广播消息中转 */
  Broadcast: "broadcast",
  /** main → host：跨窗口原子 claim 结果 */
  BroadcastClaimResult: "broadcast-claim-result",
  /** main → host：task realtime invalidation delivery */
  TaskRealtimeDeliver: "task-realtime-deliver",
  /** main → host：task run lease acquire result */
  TaskRunLeaseResult: "task-run-lease-result",
  /** main → host：deliver owner-only task command */
  TaskOwnerCommandDeliver: "task-owner-command-deliver",
  /** main → host：deliver owner command result to requester */
  TaskOwnerCommandResult: "task-owner-command-result",
  /** main → host：Bot 远端 workspace 重连结果 */
  BotRemoteWorkspaceReconnectResult: "bot-remote-workspace-reconnect-result",
  /** main → host：Bot 远端 workspace 连接状态查询结果 */
  BotRemoteWorkspaceConnectionStatusResult: "bot-remote-workspace-connection-status-result",
  /** main → host：Bot 远端 workspace runtime RPC 端口 */
  BotRemoteWorkspaceRuntimePort: "bot-remote-workspace-runtime-port",
  /** main → host：把 session message 投递到该 host 管理的目标 session */
  SessionMessageDeliver: "session-message-deliver",
  /** main → host：把 session message 投递结果回写到源 session */
  SessionMessageDeliveryResult: "session-message-delivery-result",
  /** main → host：反馈日志归档创建结果 */
  FeedbackLogArchiveResult: "feedback-log-archive-result",
  /** main → host：定时任务到点派发；会话内 cron 复用 targetTaskId，历史未绑定任务才建 session */
  CronRun: "cron-run",
  /** main → host：闲时任务派发；首跑 createTask 新建 session，续跑带 conversationId/sessionId resume */
  OffPeakRun: "off-peak-run",
  /** main → host：browser-use 命令执行结果（CDP 执行完回传，按 requestId 关联） */
  BrowserExecuteResult: "browser-execute-result",
  /** main → host：本地视频 canonical path 授权结果 */
  LocalMediaPreviewPathAuthorizeResult: "local-media-preview-path-authorize-result",
  /** Main → Host：全局前台 ACode 窗口派生的 producer focus fact。 */
  CuaPipFocusChanged: "cua-pip-focus-changed",
  /** main → host：要求 Host 现读本地 Source，并同步指定 Remote Environment。 */
  ProviderProvisioningExecute: "provider-provisioning-execute",
  /** main → host：资源管理器请求 Host 采样其后代进程（Agent / MCP / 终端）的 CPU 与内存 */
  ResourceUsageSnapshotRequest: "resource-usage-snapshot-request",
  ResourceUsageSnapshotCancel: "resource-usage-snapshot-cancel",
  /** main → host：网络抓包开关（specs/runtime-network-capture.md；host 转成 v4 命令发给 agent） */
  NetworkCaptureSetEnabledRequest: "network-capture-set-enabled-request",
} as const;

/** host process → main process 的反馈消息类型 */
export const HostResponseTypes = {
  DatabaseStartupState: "database-startup-state",
  /** window Host → main：按 requestId 上报远程连接过程日志 */
  RemoteWorkspaceConnectionLog: "remote-workspace-connection-log",
  /** window Host → main：认证前等待 Renderer 决策的 SSH 主机密钥候选 */
  RemoteSSHHostKeyChallenge: "remote-ssh-host-key-challenge",
  /** window Host → main：远程 logical session 已建立 */
  RemoteWorkspaceConnected: "remote-workspace-connected",
  /** window Host → main：远程 logical session 建立失败 */
  RemoteWorkspaceConnectFailed: "remote-workspace-connect-failed",
  /** window Host → main：已连接的远程 logical session 关闭 */
  RemoteWorkspaceClosed: "remote-workspace-closed",
  /** host 进程日志上报 */
  Log: "log",
  /** host 内拉起新的 agent 子进程 */
  AgentProcessSpawned: "agent-process-spawned",
  /** host 内 agent runtime 首次通过模型执行门禁 */
  AgentProcessReady: "agent-process-ready",
  /** host 内的 agent 子进程退出 */
  AgentProcessExited: "agent-process-exited",
  /** host 内的 agent 子进程启动失败 */
  AgentProcessError: "agent-process-error",
  AgentProcessException: "agent-process-exception",
  /** host → main：CLI 进程内自采样的 CPU / RSS */
  AgentResourceSample: "agent-resource-sample",
  /** host → main：Host 进程自身每 60 秒自采的 CPU / RSS / heap（资源遥测 host 角色的 heap 来源） */
  HostResourceSample: "host-resource-sample",
  /** host → main：CLI 内 MCP 进程生命周期与内存遥测 */
  McpResourceSamples: "mcp-resource-samples",
  ToolExecResource: "tool-exec-resource",
  /** host → main：资源管理器采样结果（按 requestId 关联） */
  ResourceUsageSnapshotResult: "resource-usage-snapshot-result",
  /** host → main：网络抓包开关结果（按 requestId 关联） */
  NetworkCaptureSetEnabledResult: "network-capture-set-enabled-result",
  /** host → main：网络观测批量推送（v4 networkCaptureRecords 通知的镜像，仅 live） */
  NetworkCaptureRecords: "network-capture-records",
  /** host 内当前正在执行 prompt 的 agent session 数量变化 */
  AgentRunningTaskCountChanged: "agent-running-task-count-changed",
  /** host 内指定 workspace 当前仍未 terminal 的 task 数量变化 */
  WorkspaceRunningTaskCountChanged: "workspace-running-task-count-changed",
  /** host → main：Windows desktop-local CUA turn 的操作提示状态 */
  CuaOperationState: "cua-operation-state",
  /** host → main：workspace generation 已可安全 attach */
  RemoteWorkspaceAcquired: "remote-workspace-acquired",
  /** 广播消息 */
  Broadcast: "broadcast",
  /** host → main：申请跨窗口原子 claim */
  BroadcastClaimRequest: "broadcast-claim-request",
  /** host → main：把临时 claim reservation 提交为永久 claim */
  BroadcastClaimCommit: "broadcast-claim-commit",
  /** host → main：按 token 释放尚未提交的 claim reservation */
  BroadcastClaimRelease: "broadcast-claim-release",
  /** host → main：发布 task realtime invalidation */
  TaskRealtimePublish: "task-realtime-publish",
  /** host → main：发布 task stream mirror op */
  TaskStreamOpPublish: "task-stream-op-publish",
  /** host → main：申请 task run lease */
  TaskRunLeaseAcquire: "task-run-lease-acquire",
  /** host → main：释放 task run lease */
  TaskRunLeaseRelease: "task-run-lease-release",
  /** host → main：observer 请求 owner 执行 task command */
  TaskOwnerCommandRequest: "task-owner-command-request",
  /** host → main：owner 返回 task command result */
  TaskOwnerCommandResult: "task-owner-command-result",
  /** host → main：Bot 请求创建远端 workspace session */
  BotRemoteWorkspaceReconnectRequest: "bot-remote-workspace-reconnect-request",
  /** host → main：Bot 查询当前窗口是否已有远端 workspace session */
  BotRemoteWorkspaceConnectionStatusRequest: "bot-remote-workspace-connection-status-request",
  /** host → main：Bot 请求远端 workspace runtime RPC 端口 */
  BotRemoteWorkspaceRuntimePortRequest: "bot-remote-workspace-runtime-port-request",
  /** host → main：Agent 请求向另一个 session 发送消息 */
  SessionMessageSendRequested: "session-message-send-requested",
  /** host → main：声明一个 ACode Agent session 当前归属该 host */
  SessionRouteAnnounce: "session-route-announce",
  /** host → main：目标 host 完成本地 session message 投递 */
  SessionMessageDeliverResult: "session-message-deliver-result",
  /** host → main：请求 main 复用导出日志逻辑创建反馈日志归档 */
  FeedbackLogArchiveRequest: "feedback-log-archive-request",
  /** host → main：定时任务派发结果（成功回填 taskId/sessionId，失败带 transient/permanent） */
  CronRunResult: "cron-run-result",
  /** host → main：闲时任务派发结果（成功回填 conversationId/sessionId，失败带 transient/permanent） */
  OffPeakRunResult: "off-peak-run-result",
  /** host → main：manual run 已落库，请立即唤醒 scheduler 认领派发 */
  CronSchedulerWakeRequest: "cron-scheduler-wake-request",
  /** host → main：闲时任务翻 schedulable，请立即唤醒 scheduler 认领派发（与 cron 消息独立） */
  OffPeakSchedulerWakeRequest: "off-peak-scheduler-wake-request",
  /** host → main：执行一条 browser-use 命令（main 用 WebContentsView+CDP 执行，按 requestId 关联） */
  BrowserExecuteRequest: "browser-execute-request",
  /** host → main：请求授权 Agent 已精确校验的本地视频路径 */
  LocalMediaPreviewPathAuthorizeRequest: "local-media-preview-path-authorize-request",
  /** host → main：本地 Provisioning Source 成功持久化。 */
  ProviderProvisioningSourceChanged: "provider-provisioning-source-changed",
  /** host → main：一次 Remote Environment 同步执行完毕。 */
  ProviderProvisioningExecutionResult: "provider-provisioning-execution-result",
  /**
   * host → main：Overnight（K3）run 终态完成信号（specs/overnight-completion-notify.md §7）。
   * agent 子进程内 supervisor 的 completed/failed/cancelled 事实经 v4 通知上报 host，
   * host 原样镜像到 main；main 侧 overnightCompletionNotify 消费（弹系统通知 + 点击直达 parentTaskId）。
   */
  OvernightCompletionNotify: "overnight-completion-notify",
  /** host → main：登记 MCP Apps 沙箱内容（上游 v4 B5-b；按 requestId 关联，main 是沙箱唯一 owner） */
  PluginSandboxRegisterRequest: "plugin-sandbox-register-request",
} as const;

// ============================================================================
// 平台频道类型映射 —— request/response 类型安全
// ============================================================================

/** 平台频道的请求/响应类型映射 */
export interface PlatformChannelMap {
  [PlatformChannels.SelectDirectory]: {
    request: void;
    response: string | null;
  };
  [PlatformChannels.SelectFile]: {
    request: void;
    response: string | null;
  };
  [PlatformChannels.SelectFiles]: {
    request: void;
    response: string[];
  };
  [PlatformChannels.CreateTempTextAttachment]: {
    request: CreateTempTextAttachmentRequest;
    response: CreateTempTextAttachmentResult;
  };
  [PlatformChannels.SaveFile]: {
    request: SaveFileRequest;
    response: SaveFileResult;
  };
  [PlatformChannels.PrintToPdf]: {
    request: void;
    response: PrintPageToPdfResult;
  };
  [PlatformChannels.CaptureBrowserGuestPage]: {
    request: CaptureBrowserGuestPageRequest;
    response: CaptureBrowserGuestPageResult;
  };
  [PlatformChannels.RemoteConnectionLog]: {
    request: {
      label: string;
      requestId?: string;
      sessionId?: string;
      level: "info" | "warn" | "error";
      source: string;
      message: string;
      timestamp: string;
    };
    response: void;
  };
  [PlatformChannels.RemoteSSHHostKeyChallenge]: {
    request: import("./platform.js").RemoteSSHHostKeyChallenge;
    response: void;
  };
  [PlatformChannels.RespondSSHHostKeyChallenge]: {
    request: import("./platform.js").RespondSSHHostKeyChallengeRequest;
    response: void;
  };
  [PlatformChannels.RemoteSessionClosed]: {
    request: RemoteSessionClosedEvent;
    response: void;
  };
  [PlatformChannels.BotRemoteWorkspaceReconnected]: {
    request: BotRemoteWorkspaceReconnectedEvent;
    response: void;
  };
  [PlatformChannels.ActivateOrSetWorkspace]: {
    request: string;
    response: { activated: boolean };
  };
  [PlatformChannels.OpenWorkspacePath]: {
    request: string;
    response: void;
  };
  [PlatformChannels.ConnectRemote]: {
    request: ConnectRemoteRequest;
    response: { success: boolean; error?: string; sessionId?: string };
  };
  [PlatformChannels.CancelPendingRemoteConnection]: {
    request: CancelPendingRemoteConnectionRequest;
    response: void;
  };
  [PlatformChannels.BindRemoteWorkspaceSessionContext]: {
    request: BindRemoteWorkspaceSessionContextRequest;
    response: void;
  };
  [PlatformChannels.DisposeRemoteSession]: {
    request: string;
    response: void;
  };
  [PlatformChannels.IsDockerAvailable]: {
    request: void;
    response: boolean;
  };
  [PlatformChannels.ListWSLDistros]: {
    request: void;
    response: WSLDistro[];
  };
  [PlatformChannels.ListDockerContainers]: {
    request: void;
    response: DockerContainerInfo[];
  };
  [PlatformChannels.ListSSHConfigAliases]: {
    request: void;
    response: SSHConfigAliasOption[];
  };
  [PlatformChannels.LoadMcpFromUserDirectory]: {
    request: LoadCliMcpFromUserDirectoryRequest;
    response: LoadCliMcpFromUserDirectoryResult;
  };
  [PlatformChannels.SaveMcpToUserDirectory]: {
    request: SaveCliMcpToUserDirectoryRequest;
    response: { success: boolean; error?: string };
  };
  [PlatformChannels.MigrateLegacyCommonMcp]: {
    request: MigrateLegacyCommonMcpRequest;
    response: MigrateLegacyCommonMcpResult;
  };
  [PlatformChannels.Log]: {
    request: { level: "info" | "warn" | "error"; args: unknown[] };
    response: void;
  };
  [PlatformChannels.SyncWindowUnreadCount]: {
    request: number;
    response: void;
  };
  [PlatformChannels.SyncAppSettings]: {
    request: Partial<AppSettings>;
    response: void;
  };
  [PlatformChannels.GetResourceUsageSnapshot]: {
    request: void;
    response: ResourceUsageSnapshot;
  };
  [PlatformChannels.SetResourceUsageSamplingActive]: {
    request: boolean;
    response: void;
  };
  [PlatformChannels.StorageStartScan]: {
    request: void;
    response: { jobId: string };
  };
  [PlatformChannels.StorageCancelScan]: {
    request: string;
    response: void;
  };
  [PlatformChannels.StorageGetSnapshot]: {
    request: void;
    response: StorageUsageSnapshot | null;
  };
  [PlatformChannels.StorageClean]: {
    request: StorageCleanRequest;
    response: StorageCleanResult;
  };
  [PlatformChannels.StorageRevealPath]: {
    request: string;
    response: void;
  };
  [PlatformChannels.OpenExternal]: {
    request: string;
    response: void;
  };
  [PlatformChannels.OpenBrowserUrl]: {
    request: EmbeddedBrowserOpenUrlRequest;
    response: void;
  };
  [PlatformChannels.BrowserViewReady]: {
    request: {
      workspaceKey: string;
      remoteSessionId?: string;
      sessionId: string;
      tabId: string;
      browserId: string;
      browserGeneration: number;
    };
    response: void;
  };
  [PlatformChannels.BrowserViewVisibility]: {
    request: {
      visible: boolean;
      workspaceKey: string;
      remoteSessionId: string | undefined;
      sessionId: string;
      tabId?: string;
      browserId: string;
      browserGeneration: number;
    };
    response: void;
  };
  [PlatformChannels.BrowserViewViewportChanged]: {
    request: BrowserViewViewportChangedPayload;
    response: void;
  };
  [PlatformChannels.BrowserViewScreenshotSurfacePrepare]: {
    request: BrowserViewScreenshotSurfacePreparePayload;
    response: void;
  };
  [PlatformChannels.BrowserViewScreenshotSurfaceReady]: {
    request: BrowserViewScreenshotSurfaceReadyPayload;
    response: void;
  };
  [PlatformChannels.BrowserViewScreenshotSurfaceRelease]: {
    request: BrowserViewScreenshotSurfaceReleasePayload;
    response: void;
  };
  [PlatformChannels.BrowserViewCloseTab]: {
    request: BrowserViewCloseTabNotification;
    response: void;
  };
  [PlatformChannels.BrowserViewSuspend]: {
    request: BrowserViewResidencyTransitionPayload;
    response: void;
  };
  [PlatformChannels.BrowserViewRestore]: {
    request: BrowserViewResidencyTransitionPayload;
    response: void;
  };
  [PlatformChannels.CanOpenCommunity]: {
    request: Locale;
    response: boolean;
  };
  [PlatformChannels.OpenInFileManager]: {
    request: string;
    response: { success: boolean; error?: string };
  };
  [PlatformChannels.OpenExternalFile]: {
    request: string;
    response: { success: boolean; error?: string };
  };
  [PlatformChannels.OpenCuaPermissionOnboarding]: {
    request: OpenCuaPermissionOnboardingOptions | undefined;
    response: CuaAccessibilitySettingsResult;
  };
  [PlatformChannels.PrepareCuaHelperPermissionDrag]: {
    request: undefined;
    response: PrepareCuaHelperPermissionDragResult;
  };
  // 单向 send（不是 invoke）：dragstart 必须同步发起，等不了 invoke 的往返。
  [PlatformChannels.StartCuaHelperPermissionDrag]: {
    request: undefined;
    response: void;
  };
  [PlatformChannels.NotifyCuaHelperPermissionDragEnded]: {
    request: undefined;
    response: void;
  };
  [PlatformChannels.CancelCuaPermissionOnboarding]: {
    request: { operationId: string };
    response: void;
  };
  [PlatformChannels.OAuthRegisterState]: {
    request: OAuthStateRegistration;
    response: void;
  };
  [PlatformChannels.OAuthCallback]: {
    request: string;
    response: void;
  };
  [PlatformChannels.PaymentCallback]: {
    request: string;
    response: void;
  };
  [PlatformChannels.OAuthCallbackHandled]: {
    request: void;
    response: void;
  };
  [PlatformChannels.RendererReady]: {
    request: void;
    response: void;
  };
  [PlatformChannels.ShowTaskNotification]: {
    request: TaskNotificationPayload;
    response: void;
  };
  [PlatformChannels.TaskNotificationSound]: {
    request: void;
    response: void;
  };
  [PlatformChannels.TaskNotificationClick]: {
    request: string;
    response: void;
  };
  [PlatformChannels.AppControlNavigation]: {
    /** renderer → main 的上行帧；main → renderer 的下行帧走同一频道但不进此映射。 */
    request: AppNavigationRendererIpc;
    response: void;
  };
  [PlatformChannels.WindowFullscreenChanged]: {
    request: boolean;
    response: void;
  };
  [PlatformChannels.GetDesktopWindowChromeState]: {
    request: void;
    response: DesktopWindowChromeState;
  };
  [PlatformChannels.DesktopWindowChromeStateChanged]: {
    request: DesktopWindowChromeState;
    response: void;
  };
  [PlatformChannels.WindowControlsOverlayChanged]: {
    request: WindowControlsOverlayMetrics;
    response: void;
  };
  [PlatformChannels.WindowControlsOverlayReady]: {
    request: WindowControlsOverlayReadyPayload;
    response: void;
  };
  [PlatformChannels.ExportLogs]: {
    request: void;
    response: { success: boolean; path?: string; error?: string };
  };
  [PlatformChannels.CaptureWindowScreenshot]: {
    request: void;
    response: {
      dataBase64: string;
      filename: string;
      contentType: string;
      size: number;
    } | null;
  };
  // CDP-on-guest pivot：renderer `<webview>` 上报 guest webContentsId → main attach。
  [PlatformChannels.BrowserViewAttachGuest]: {
    request: {
      key: string;
      webContentsId: number;
      active?: boolean;
      workspaceKey?: string;
      remoteSessionId?: string;
      sessionId?: string;
      residencyGeneration?: number;
    };
    response: void;
  };
  [PlatformChannels.BrowserViewDetachGuest]: {
    request: { key: string; webContentsId: number };
    response: boolean;
  };
  [PlatformChannels.BrowserViewCloseTabFromRenderer]: {
    request: BrowserViewCloseTabRequest;
    response: void;
  };
  [PlatformChannels.BrowserViewReportResidency]: {
    request: BrowserViewResidencyReportPayload;
    response: void;
  };
  [PlatformChannels.BrowserViewSuspendReady]: {
    request: { tabId: string; generation: number };
    response: void;
  };
  [PlatformChannels.BrowserViewEnsureResident]: {
    request: BrowserViewCloseTabRequest;
    response: void;
  };
  [PlatformChannels.BrowserViewRestoreTabs]: {
    request: BrowserViewRestoreTabsRequest;
    response: BrowserViewRestoredTabShell[];
  };
  [PlatformChannels.BrowserViewUpdateViewport]: {
    request: { tabId: string; viewport: BrowserViewportSize | null };
    response: void;
  };
  [PlatformChannels.EmbeddedBrowserJavaScriptDialog]: {
    request: {
      type: "alert" | "confirm";
      message: string;
    };
    response: {
      handled: boolean;
      value?: boolean;
    };
  };
  [PlatformChannels.UpdateReady]: {
    request: string;
    response: void;
  };
  [PlatformChannels.UpdateCheckResult]: {
    request: UpdateCheckResultPayload;
    response: void;
  };
  [PlatformChannels.UpdateStateChanged]: {
    request: UpdateStatePayload;
    response: void;
  };
  [PlatformChannels.GetUpdateState]: {
    request: void;
    response: UpdateStatePayload;
  };
  [PlatformChannels.DownloadUpdate]: {
    request: void;
    response: void;
  };
  [PlatformChannels.CancelUpdateDownload]: {
    request: void;
    response: void;
  };
  [PlatformChannels.OpenUpdateStatusWindow]: {
    request: void;
    response: void;
  };
  [PlatformChannels.GetAutoUpdatePreferences]: {
    request: void;
    response: {
      autoDownloadAndInstallUpdates: boolean;
    };
  };
  [PlatformChannels.SetAutoDownloadAndInstallUpdates]: {
    request: boolean;
    response: void;
  };
  [PlatformChannels.SettingsChanged]: {
    request: void;
    response: void;
  };
  [PlatformChannels.ApplicationLocaleChanged]: {
    request: Locale;
    response: void;
  };
  [PlatformChannels.GetSystemLocale]: {
    request: void;
    response: Locale;
  };
  [PlatformChannels.GetDesktopSessionActivity]: {
    request: void;
    response: {
      runningAgentSessionCount: number;
    };
  };
  [PlatformChannels.GetDesktopZoomLevel]: {
    request: void;
    response: DesktopZoomState;
  };
  [PlatformChannels.DesktopZoomLevelChanged]: {
    request: DesktopZoomState;
    response: void;
  };
  [PlatformChannels.PostUpdateReleaseNotes]: {
    request: PostUpdateReleaseNotesPayload;
    response: void;
  };
  [PlatformChannels.AcknowledgePostUpdateReleaseNotes]: {
    request: string;
    response: void;
  };
  [PlatformChannels.SkipUpdateVersion]: {
    request: string;
    response: void;
  };
  [PlatformChannels.QuitAndInstallUpdate]: {
    request: void;
    response: void;
  };
  [PlatformChannels.GetInstalledEditors]: {
    request: void;
    response: EditorInfo[];
  };
  [PlatformChannels.GetApplicationIcon]: {
    request: string | import("./platform.js").ApplicationIconRequest;
    response: import("./platform.js").ApplicationIconInfo | null;
  };
  [PlatformChannels.OpenInEditor]: {
    request: { editorId: string; path: string; options?: OpenInEditorOptions };
    response: { success: boolean; error?: string };
  };
  [PlatformChannels.CloseActiveContextRequest]: {
    request: void;
    response: void;
  };
  [PlatformChannels.ExecuteDesktopCommand]: {
    request: DesktopCommandId;
    // 返回值直通 main 进程 handler 的 return（GetCuaOsSupport 返回 CuaOsSupport），
    // 与 renderer 侧 IPlatformService.executeDesktopCommand 的 Promise<unknown> 对齐。
    response: unknown;
  };
  [PlatformChannels.SetApplicationLocale]: {
    request: Locale;
    response: void;
  };
  [PlatformChannels.SetTitleBarTheme]: {
    request: DesktopTitleBarTheme;
    response: void;
  };
  // ── 嵌入式浏览器站点权限 ──
  // 两条单向 send 不是 invoke：prompt 由 main 主动推、resolve 必须可达
  // （窗口关了 main 也按 deny-once 结算，不能挂等一个再也不会来的 invoke）。
  [PlatformChannels.EmbeddedBrowserPermissionPrompt]: {
    request: EmbeddedBrowserPermissionPromptPayload;
    response: void;
  };
  [PlatformChannels.EmbeddedBrowserPermissionResolve]: {
    request: EmbeddedBrowserPermissionResolvePayload;
    response: void;
  };
  [PlatformChannels.GetEmbeddedBrowserSitePermissions]: {
    request: void;
    response: {
      permissions: Record<string, Record<string, EmbeddedBrowserSitePermissionDecision>>;
    };
  };
  [PlatformChannels.ResetEmbeddedBrowserSitePermission]: {
    request: { origin: string; permission: string };
    response: { success: boolean; error?: string };
  };
  [PlatformChannels.ClearEmbeddedBrowserSitePermissions]: {
    request: void;
    response: { success: boolean; error?: string };
  };
  // ── workflow artifact 物化 ──
  [PlatformChannels.MaterializeWorkflowArtifactFile]: {
    request: MaterializeWorkflowArtifactFilePayload;
    response: { localPath: string } | { error: string };
  };
  // ── 运行时网络观测 ──
  [PlatformChannels.NetworkCaptureSetEnabled]: {
    request: { enabled: boolean };
    response: { success: boolean; error?: string };
  };
  [PlatformChannels.NetworkCaptureGetState]: {
    request: void;
    response: { enabled: boolean; captureId: string | null };
  };
  [PlatformChannels.NetworkCaptureRecords]: {
    request: import("./acode-protocol-v4/network-capture.js").V4NetworkCaptureRecordsNotification;
    response: void;
  };
  // ── 页内查找（specs/find-in-page.md）──
  [PlatformChannels.FindInPage]: {
    request: FindInPageRequest;
    /** null = 查询未过阈值/载荷非法/目标不可用；调用方按无匹配收口，不抛错。 */
    response: FindInPageResult | null;
  };
  [PlatformChannels.StopFindInPage]: {
    request: void;
    response: void;
  };
  [PlatformChannels.EndFindInPageSession]: {
    request: void;
    response: void;
  };
  [PlatformChannels.OpenFindInPage]: {
    request: void;
    response: void;
  };
  // ── 页内查找二期 provider 双路（specs/find-in-page.md R8-R14）──
  [PlatformChannels.FindInPageProviderActive]: {
    /** provider 注册表非空申报；载荷非法 main 侧丢弃（不抛错）。 */
    request: { active: boolean };
    response: void;
  };
  [PlatformChannels.FindInPageDispatch]: {
    request: FindInPageDispatchPayload;
    response: void;
  };
  [PlatformChannels.FindInPageReport]: {
    request: FindInPageReportPayload;
    response: void;
  };
  [PlatformChannels.FindInPageClear]: {
    request: void;
    response: void;
  };
  // ── 卡顿归因深化层（specs/main-stall-diagnostics.md R11/R12）──
  [PlatformChannels.ContentBreadcrumb]: {
    request: ContentBreadcrumbWirePayload;
    response: void;
  };
  [PlatformChannels.PrintCall]: {
    /** true = window.print() 即将阻塞；false = 打印对话框已关闭。非布尔载荷 main 侧丢弃。 */
    request: boolean;
    response: void;
  };
  // ── 嵌入内容可编辑焦点让路（specs/embedded-content-focus-yield.md）──
  [PlatformChannels.SyncEmbeddedEditableFocus]: {
    request: boolean;
    response: void;
  };
  // ── 支持包导出（specs/log-privacy-redaction.md）──
  [PlatformChannels.ExportSupportBundle]: {
    request: void;
    /** 保存路径；null = 失败或取消（错误详情走 main 日志，不回传敏感内容）。 */
    response: string | null;
  };
  // ── 本地诊断报告（specs/local-diagnostic-report.md，U12）──
  [PlatformChannels.CollectLocalDiagnostics]: {
    request: void;
    /** Desktop 拥有的事实 DTO；UI 合并 renderer 内存计数/provider/events 组装完整报告。 */
    response: import("./localDiagnosticReport.js").LocalDiagnosticFacts;
  };
  [PlatformChannels.SaveDiagnosticReport]: {
    request: { json: string; suggestedName: string };
    response: import("./localDiagnosticReport.js").SaveDiagnosticReportResult;
  };
}
