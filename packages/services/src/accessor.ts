import { IOffPeakTaskService, type IACodeTaskService } from "./session/contract.js";
import type { IFileService } from "./file/file.js";
import type { IMediaPreviewService } from "./media-preview/mediaPreview.js";
import type { IGitService } from "./git/git.js";
import type { IGitCheckpointService } from "./git/gitCheckpoint.js";
import type { ISystemService } from "./system/system.js";
import type { ITerminalService } from "./terminal/terminal.js";
import type { ISettingService } from "./setting/setting.js";
import type { ICredentialService } from "./credential/credential.js";
import type { IBroadcastService } from "./broadcast/broadcast.js";
import type { IACodeAgentService } from "./acode-agent/acodeAgent.js";
import type { IACodeSessionService } from "./acode-session/acodeSession.js";
import type { ICuaPermissionService } from "./cua-permission-broker/cuaPermissionService.js";
import type { IBotsService } from "./bots/bots.js";
import type { IFileWatcherService } from "./fileWatcher/fileWatcher.js";
import type { IOAuthService } from "./oauth/oauth.js";
import type {
  IModelSelectionService,
  IProviderSettingsService,
} from "./model-provider/providerFacadeServices.js";
import type { IUsageStatsService } from "./usage-stats/usageStats.js";
import type { ICodingPlanSubscriptionService } from "./coding-plan-subscription/codingPlanSubscription.js";
import type { IClientConfigService } from "./client-config/clientConfig.js";
import type { IClientScenesService } from "./client-scenes/clientScenes.js";
import type { ISkillsService } from "./skills/skills.js";
import type { ISkillSyncService } from "./skill-sync/skillSync.js";
import type { IMcpSyncService } from "./mcp-sync/mcpSync.js";
import type { IPluginSyncService } from "./plugin-sync/pluginSync.js";
import type { IPluginsService } from "./plugins/plugins.js";
import type { IPluginManagementService } from "./plugins/pluginManagement.js";
import type { ISubagentsService } from "./subagents/subagents.js";
import type { ICommandsService } from "./commands/commands.js";
import type { IHooksService } from "./hooks/hooks.js";
import type { IMemoryService } from "./memory/memory.js";
import type { ISettingsSyncService } from "./settings-sync/settingsSync.js";
import type { IFeedbackService } from "./feedback/feedback.js";
import type { IPromptAttachmentTransferService } from "./prompt-attachment-transfer/promptAttachmentTransfer.js";
import type { IWindowControllerService } from "./window-controller/windowController.js";
import type { IOnboardingRecordService } from "./onboarding/onboardingRecord.js";
import type { IProjectService } from "./project/contract.js";
import type { IRemoteProjectService } from "./remote-projects/contract.js";
import type { IManagedWorktreeService } from "./managed-worktree-tasks/contract.js";

/** UI 层消费的统一服务接口 */
export interface IServiceAccessor {
  readonly fileService: IFileService;
  readonly mediaPreviewService?: IMediaPreviewService;
  readonly gitService: IGitService;
  readonly gitCheckpointService: IGitCheckpointService;
  readonly systemService: ISystemService;
  readonly terminalService: ITerminalService;
  readonly settingService: ISettingService;
  /** Onboarding 完成记录（本地持久化）；旧测试 double / 不支持的 host 可不提供。 */
  readonly onboardingRecordService?: IOnboardingRecordService;
  readonly credentialService: ICredentialService;
  readonly broadcastService: IBroadcastService;
  readonly acodeTaskService: IACodeTaskService;
  /** 窗口 Host 聚合面；旧 server wire 或测试 double 可暂不提供。 */
  readonly windowControllerService?: IWindowControllerService;
  readonly acodeAgentService: IACodeAgentService;
  readonly acodeSessionService: IACodeSessionService;
  // CUA 是 opt-in 内测特性：local macOS host 提供，远端 等 host 没有。可选避免连锁必填。
  readonly cuaPermissionService?: ICuaPermissionService;
  readonly botsService: IBotsService;
  readonly fileWatcherService: IFileWatcherService;
  readonly oauthService: IOAuthService;
  /** 当前 Environment 的 Provider 配置与设置视图。 */
  readonly providerSettingsService: IProviderSettingsService;
  /** 当前 Environment Registry 发布的唯一模型选择 View。 */
  readonly modelSelectionService: IModelSelectionService;
  readonly usageStatsService: IUsageStatsService;
  readonly codingPlanSubscriptionService: ICodingPlanSubscriptionService;
  readonly clientConfigService: IClientConfigService;
  readonly clientScenesService: IClientScenesService;
  /** 闲时任务管理（独立服务面）。 */
  readonly offPeakTaskService: IOffPeakTaskService;
  readonly skillsService: ISkillsService;
  readonly skillSyncService: ISkillSyncService;
  readonly mcpSyncService: IMcpSyncService;
  readonly pluginSyncService: IPluginSyncService;
  readonly pluginsService: IPluginsService;
  /** 设置页插件管理（UI 不再直触 acodeAgentService 的 plugins/* 面） */
  readonly pluginManagementService: IPluginManagementService;
  readonly subagentsService: ISubagentsService;
  readonly commandsService: ICommandsService;
  readonly hooksService: IHooksService;
  readonly memoryService: IMemoryService;
  readonly settingsSyncService: ISettingsSyncService;
  readonly feedbackService: IFeedbackService;
  readonly promptAttachmentTransferService: IPromptAttachmentTransferService;
  /** Host 项目组织态服务（上游 v4 B2）；旧 Host/远端缺省，UI 按能力检测降级。 */
  readonly projectService?: IProjectService;
  /** 远端项目入口缓存（上游 v4 B2）；旧 Host 缺省。 */
  readonly remoteProjectService?: IRemoteProjectService;
  /** 受管 worktree 生命周期管理者（上游 v4 A1）；仅本地桌面 Host，旧 Host/远端缺省。 */
  readonly managedWorktreeService?: IManagedWorktreeService;
  /** 扩展门面（上游 v4 B1）；仅本地桌面 Window Host，Web/手机远控缺省（插槽不显示）。 */
  readonly extensionsService?: import("@acode/services").IExtensionsService;
  /** 扩展视图门面（上游 v4 B1）；同上。 */
  readonly extensionViewsService?: import("@acode/services").IExtensionViewsService;
  /** 扩展授权门面（上游 v4 B1-d 剩余批）；同上。 */
  readonly extensionGrantsService?: import("@acode/services").IExtensionGrantsService;
  /** Gen UI 服务（上游 v4 B5-b）：文档读取、沙箱准备、widget 状态；仅本地桌面 Host。 */
  readonly genUiService?: import("@acode/services").IGenUiService;
  /**
   * 窗口级项目目录（上游 v4 B2）：Web 远端 attachment 的整体可选能力。整组选择，避免把窗口
   * 项目与 Source 成员目录或广播混用；无该能力时消费方回退到 base 目录。
   */
  readonly windowProjectDirectory?: WindowProjectDirectoryServices;
}

/** 窗口项目目录的整组服务；读取、修改、订阅必须来自同一组。 */
export interface WindowProjectDirectoryServices {
  projectService: import("@acode/services").IProjectService;
  remoteProjectService: import("@acode/services").IRemoteProjectService;
  changesService: { onDidChange(listener: () => void): { dispose(): void } };
}
