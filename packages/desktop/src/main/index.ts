// 启动卫生件必须最先加载（specs/desktop-startup-hardening.md §0）：一行卫生件、
// 打包态 boot env 清洗漏斗与 argv 开关拒启表随 import 副作用即执行，且必须先于
// 任何 @acode/services 导入——services 的 paths.ts 在模块加载期缓存 env，
// ACODE_DATA_BASE_DIR 等键的删除只有在该缓存发生前执行才真正生效。
import { getBootEnvironmentDecision } from "./startupSanitation.js";
import { installOfficialPlatformNetworkPolicy } from "./desktopOfficialPlatformPolicy.js";
/* eslint-disable max-lines */
import "./desktopEarlyDataBaseDirBootstrap.js";
import "./desktopEarlyChromiumHardwareAccelerationBootstrap.js";
import { powerMonitor, powerSaveBlocker } from "electron";
import {
  onLocalDatabaseStartupReady,
  configureDatabaseStartupQuit,
} from "./databaseStartupRelay.js";
import { ensureDesktopDeviceMidSync } from "./desktopDeviceMid.js";
import {
  createDesktopContextPromptRollout,
  createElectronDesktopContextPromptConfigFetcher,
} from "./desktopContextPromptRollout.js";
import { buildBrowserViewCloseTabNotification } from "./browserView/browserCloseTabNotification.js";
import { BrowserGuestManager } from "./browserView/browserGuestManager.js";
import { createElectronBrowserWebmRecorder } from "./browserView/electronBrowserWebmRecorder.js";
import { installBrowserRestoreBootstrapProtocol } from "./browserView/browserRestoreBootstrapProtocol.js";
import {
  createLocalMediaPreviewPathRegistry,
  installLocalMediaPreviewProtocol,
  registerLocalMediaPreviewScheme,
} from "./localMediaPreviewProtocol.js";
import {
  createVisualizationVendorFileServer,
  installVisualizationVendorProtocol,
  registerVisualizationVendorScheme,
} from "./visualizationVendorProtocol.js";
import { createDesktopBrowserScreenshotSurfaceCoordinator } from "./browserView/browserScreenshotSurfaceCoordinatorWiring.js";
import { EMBEDDED_BROWSER_PARTITION } from "./browserDataManager.js";
import { EmbeddedBrowserJavaScriptDialogController } from "./embeddedBrowserJavaScriptDialog.js";
import {
  browserOperationResetsResizeBaseline,
  resolveBrowserOperationTabId,
} from "./browserView/browserOperationIndicator.js";
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  nativeImage,
  protocol,
  session,
  webContents,
} from "electron";
import type { UtilityProcess as ElectronUtilityProcess } from "electron";
import { spawn } from "node:child_process";
import { join } from "node:path";
import {
  createSettingService,
  buildRuntimeProcessEnvPatch,
  captureLoginShellEnvSnapshot,
  getDataBaseDir,
  getConversationWorkspaceDir,
  normalizeRuntimeProcessEnv,
  setDataBaseDir,
} from "@acode/services/node";
import {
  desktopMenuMessageIds,
  type Locale,
  type AppSettings,
  PlatformChannels,
  ACODE_ENV,
  ACODE_PRODUCT_FLAVOR,
  DEFAULT_ACODE_ENDPOINT_ORIGIN,
  DEFAULT_LOCALE,
  ACODE_VERSION,
  resolveACodeEndpointOrigin,
  buildOfficialServiceEnvPatch,
  type UpdateStatePayload,
  HostMessageTypes,
} from "@acode/shared";
import { logger } from "./logger.js";
import { startMainStallSampler } from "./stallSampler.js";
// W1-6 卡顿归因深化层（specs/main-stall-diagnostics.md R9-R13）。
import { consumeWorstIpcSyncOffender } from "./ipcSyncTiming.js";
import { createPresenceSystemSource, createPresenceTracker } from "./presenceSnapshot.js";
import { createUnresponsiveReporter } from "./unresponsiveReport.js";
import {
  createContentBreadcrumbRegistry,
  registerContentBreadcrumbIpc,
} from "./contentBreadcrumb.js";
import { createPrintCallGuard, registerPrintCallIpc } from "./printCallGuard.js";
// W1-5 页内查找（specs/find-in-page.md）：invoke 面注册；菜单推送面在 desktopApplicationMenu。
import { registerFindInPageIpc } from "./findInPageMain.js";
// W1-8 嵌入内容可编辑焦点让路（specs/embedded-content-focus-yield.md）。
import {
  createEditableFocusLedger,
  registerEmbeddedEditableFocusIpc,
} from "./editableFocusTracker.js";
// App 会话控制窗口导航（上游 v4 B3-c）：renderer 登记 generation、main 按窗口 surface 派发。
import { registerAppControlNavigationIpc } from "./appControlNavigationWindow.js";
import { createPlatformIpcRegistry } from "./platformIpcRegistry.js";
// W1-3 启动硬化（specs/desktop-startup-hardening.md §4a/§4d）。
import { maybeRelaunchWithCappedDeepLinkArgv } from "./argvBudget.js";
import { inspectDeepLinkWorkspacePath } from "./deepLinkHardening.js";
// W1-4 关停/keep-awake/进程围堵（specs/shutdown-keepawake-containment.md）。
import { installKeepAwakeClaims } from "./keepAwakeClaims.js";
// W2-CLAIM 认领数据源（同 spec B2 节 R19-R24）：turn/loop/background_task 三类 claim。
import { installKeepAwakeClaimSources } from "./keepAwakeClaimSources.js";
import { initializeShutdownEvidence, SHUTDOWN_EVIDENCE_FILE_NAME } from "./shutdownEvidence.js";
import { createShutdownTaskRegistry, type ShutdownTaskRegistry } from "./shutdownTasks.js";
import { installProcessContainment } from "./processContainment.js";
import { markMainLaunchAppReady } from "./desktopLaunchMarks.js";
// WI-14（apps/acode-cli/specs/otel-telemetry.md）：main 进程级 OTel Resource 初始化。
import { initDesktopTelemetry } from "./desktopTelemetry.js";
import { createCuaPipFocusRouter, resolveCuaPipWindowKey } from "./cuaPipFocusRouter.js";
import {
  asWebContentsId,
  asWindowId,
  type WebContentsId,
  type WindowId,
} from "./desktopWindowIds.js";
import {
  acknowledgePostUpdateReleaseNotes,
  getAutoUpdaterState,
  hydratePendingPostUpdateReleaseNotes,
  initAutoUpdater,
  onAutoUpdaterStateChanged,
  refreshAutoUpdaterReleaseChannel,
  resolveUpdateFeedSourceFromStartupConfig,
  syncAutoUpdaterStateToWindow,
  syncPostUpdateReleaseNotesToWindow,
  syncReadyUpdateToWindow,
} from "./autoUpdater.js";
import { BroadcastHub } from "./broadcastHub.js";
import { TaskRealtimeBus } from "./taskRealtimeBus.js";
import {
  resolveAppShutdownPolicy,
  selectAppShutdownPolicy,
  type AppShutdownKind,
} from "./appShutdownPolicy.js";
import { createPrimaryWindowCoordinator } from "./primaryWindowCoordinator.js";
import { flushMainE2ECoverage } from "./e2eCoverage.js";
import { resolveStartupWindowBootstrap, type StartupWindowBootstrap } from "./startupWorkspace.js";
import {
  createStartupDeepLinkConsumptionGate,
  type ExplicitStartupWorkspaceRequest,
  resolveExplicitStartupWorkspaceBootstrap,
} from "./startupWorkspaceDeepLinkGate.js";
import { executeDesktopCommand } from "./desktopCommandHandlers.js";
import { clampDesktopZoomLevel, resolveDesktopZoomLevelFromFactor } from "./desktopZoom.js";
import {
  getDesktopMenuLabel as getDesktopMenuLabelByLocale,
  rebuildApplicationMenu,
  resolveSystemApplicationLocale,
  updateACodeStdioTapDevMenuState,
} from "./desktopApplicationMenu.js";
import { applyAppIcon } from "./desktopWindowChrome.js";
import { installDesktopSessionPermissionPolicies } from "./desktopSessionPermissionPolicy.js";
import { EmbeddedBrowserSitePermissionStore } from "./browserView/embeddedBrowserSitePermissionStore.js";
import { EmbeddedBrowserSitePermissionController } from "./browserView/embeddedBrowserSitePermissionController.js";
import { handleNetworkCaptureAgentRuntimeReady } from "./desktopNetworkCaptureIpc.js";
// main 编译单元无法为构建期 .mjs 脚本提供类型（TS7016），改用 src/main 内的类型化镜像；
// 修改 scripts/desktop-product-identity.mjs 的 appId/AUMID 时必须同步该镜像。
import { resolveWindowsAppUserModelIdForFlavor } from "./desktopWindowsAppUserModelId.js";
import type { DesktopWindowSize } from "./desktopWindowSize.js";
import { maybeWarnArchitectureMismatch } from "./desktopArchitectureGuard.js";
import { maybeBlockStartupForForceUpdate } from "./forceUpdateGuard.js";
import { createWindowsDesktopTray, updateWindowsDesktopTrayMenu } from "./desktopTray.js";
import { createWindowsCuaOperationIndicator } from "./windowsCuaOperationIndicator.js";
import { createOvernightCompletionNotifier } from "./overnightCompletionNotify.js";
import {
  configureDockMenu,
  createWindow,
  focusWorkspaceInExistingWindow,
  showCurrentWindowFromDock,
  syncApplicationUnreadBadge,
  handleDesktopWindowCloseRequest,
} from "./desktopWindowLifecycle.js";
import { resolveACodeBuiltinProviderConfigFilePath } from "./desktopProviderConfig.js";
import {
  getCredentialsDir,
  isDockerDaemonAvailable,
  listSSHConfigAliases,
  listAvailableDockerContainers,
  listAvailableWSLDistros,
  loadHostProcessEnvFromLocalFiles,
  resolveBundledGlmBinaryPath,
  resolveRemoteAssetDirs,
  resolveACodeEndpointEnvBaseOrigin,
  runtimeApplicationName,
  runtimeHomePath,
  runtimeSessionDataPath,
  runtimeUserDataPath,
  shouldUseElectronDefaultUserDataPath,
} from "./desktopRuntimeEnv.js";
import {
  disposeHostProcess,
  disposeHostProcessAndWait,
  listDisposingHostProcesses,
  loadWindow,
  spawnHostProcess,
} from "./desktopHostProcess.js";
import { spawnCronScheduler, type CronSchedulerHandle } from "./desktopCronScheduler.js";
import {
  clearOAuthRoutesForWindow,
  handleDeepLink,
  handleOpenWorkspacePath,
  registerDeepLinkProtocol,
  resolveExternalWorkspaceOpenDialogCopy,
} from "./desktopOAuthDeepLink.js";
import { handleSecondInstanceWorkspaceRequest } from "./desktopSecondInstanceDeepLink.js";
import { installFinderOpenFolderWorkflow } from "./desktopFinderOpenFolderWorkflow.js";
import { installWindowsOpenFolderContextMenu } from "./desktopWindowsOpenFolderContextMenu.js";
import {
  createDeepLinkSingleInstanceData,
  extractWorkspaceOpenPath,
  extractDeepLinkUrlFromArgs,
  extractOpenWorkspacePathFromArgs,
  isWorkspaceOpenUrl,
} from "./desktopDeepLinkUrl.js";
import { createRemoteWorkspaceSessionManager } from "./desktopRemoteSessions.js";
import { resolveCanonicalWslTarget } from "./desktopWslTargetResolver.js";
import {
  listRegisteredHostAgentProcessIds,
  setBrowserUseGuestWebContentsIdsProvider,
} from "./resourceManagerWindow.js";
import { createDesktopHelpConfigReader } from "./desktopHelpConfig.js";
import { registerPlatformIpcHandlers } from "./desktopMainIpcPlatform.js";
import { registerRemoteIpcHandlers } from "./desktopMainIpcRemote.js";
import {
  applyDesktopChromiumNetworkPolicies,
  createEgressDiagnosticsObserver,
} from "./desktopNetworkPolicy.js";
import {
  findWindowsProcessesReferencingResourceMarkers,
  probeWindowsPackagedResourceWritable,
  resolveWindowsPackagedResourceLockMarkers,
  runWindowsUpdateProcessCleanup,
  snapshotWindowsPackagedResources,
  WINDOWS_UPDATE_LOCK_RELEASE_GRACE_MS,
} from "./windowsInstallResourceLocks.js";
import { createExtensionHostSupervisor } from "./extensionHostSupervisor.js";
import { PLUGIN_SANDBOX_PRIVILEGED_SCHEME, installPluginSandboxHost } from "./pluginSandbox/index.js";
registerLocalMediaPreviewScheme(protocol);
// 可视化卡片 vendored 钉版渲染库协议：privileged scheme 必须在 app ready 前注册。
registerVisualizationVendorScheme(protocol);
// MCP Apps 沙箱协议（上游 v4 B5-b）：同样必须在 app ready 前注册 privileged scheme。
protocol.registerSchemesAsPrivileged([PLUGIN_SANDBOX_PRIVILEGED_SCHEME]);
const localMediaPreviewPathRegistry = createLocalMediaPreviewPathRegistry();

// e2e 由 Chromedriver 管理远程调试端口；如果这里继续固定到 9229，
// 会和开发态已打开的 ACode Dev 抢端口，导致 WebDriver session 创建前白屏超时。
// 仅本地开发运行默认开启远程调试端口，并允许 e2e 通过环境变量交给 Chromedriver 接管。
if (!app.isPackaged && process.env.ACODE_DISABLE_FIXED_REMOTE_DEBUGGING_PORT !== "1") {
  app.commandLine.appendSwitch("remote-debugging-port", "9229");
}

app.setName(runtimeApplicationName);
if (runtimeHomePath) {
  app.setPath("home", runtimeHomePath);
}
if (!shouldUseElectronDefaultUserDataPath) {
  if (!runtimeUserDataPath || !runtimeSessionDataPath) {
    throw new Error(
      "Desktop runtime data paths are required when Electron default userData is disabled",
    );
  }
  app.setPath("userData", runtimeUserDataPath);
  app.setPath("sessionData", runtimeSessionDataPath);
}
process.title = runtimeApplicationName;

process.on("unhandledRejection", (reason) => {
  logger.error("unhandledRejection:", reason);
});

// W1-4 Windows 孤儿进程围堵（specs/shutdown-keepawake-containment.md R14-R18）：
// 必须早于首个 node:child_process spawn 安装——diagnostics_channel 台账与首 spawn
// 效果验证层以安装点为界，晚装会被验证层点名 missed_first_spawn。非 win32 返回
// inert 控制器（POSIX 依赖既有 SIGTERM/SIGKILL 屏障与进程组语义）。
// 顺序注意：logger 首次写日志会懒构建脱敏身份（Windows 下 execFileSync reg.exe，
// logPrivacyIdentity.ts），因此围堵安装必须先于本段任何 logger 调用。
const processContainment = installProcessContainment({
  logger,
  enabled: process.env.ACODE_PROCESS_CONTAINMENT !== "0",
  requireJobObject: process.env.ACODE_PROCESS_CONTAINMENT_JOB === "1",
});
// 崩溃路径同步钩子：process exit 时对台账仍存活的直接子进程 SIGKILL（无树语义；
// 树级连坐是 native Job Object 的条件触发项）。优雅退出路径的树杀收口在
// exitPreparedApp（app-quit）与更新安装前（update-install）两点 sweep。
processContainment.installExitHook();

// W1-3 boot 决策落日志（specs/desktop-startup-hardening.md §1/§2）：清洗漏斗已随
// 第一行 import 副作用执行，这里在 logger 就绪后把键名级决策落进生产日志——
// ignoredEnvKeys 只记键名绝不记值；deniedBootSwitches 非空 = 打包态持有效签名
// 令牌放行（拒启路径在漏斗内已 process.exit，走不到这里）。
const bootEnvironmentDecision = getBootEnvironmentDecision();
if (bootEnvironmentDecision.ignoredEnvKeys.length > 0) {
  logger.info(
    `[startup-sanitation] 打包态已忽略环境键: ${bootEnvironmentDecision.ignoredEnvKeys.join(",")}`,
  );
}
if (bootEnvironmentDecision.deniedBootSwitches.length > 0) {
  logger.warn(
    `[startup-sanitation] 调试开关经签名令牌放行: ${bootEnvironmentDecision.deniedBootSwitches.join(",")}`,
  );
}

// W1-6 presence 快照（specs/main-stall-diagnostics.md R10）：tracker 是 presence
// 状态唯一所有者；六事件 attach（powerMonitor 五件 + app focus）在 app ready 后
// 接线，快照供 stall 归因（R13）与 unresponsive 聚合（R12）消费。app ready 前
// 快照各系统字段为 null（系统源 getter 异常整体全 null，不反杀调用方）。
const presenceTracker = createPresenceTracker({
  system: createPresenceSystemSource(powerMonitor),
});

// 主进程卡顿自诊断（specs/main-stall-diagnostics.md）：模块初始化段即启动，覆盖
// app ready 之前的启动期同步重活；开发态与打包态都生效，ACODE_MAIN_STALL_SAMPLER=0
// 完全禁用。停止统一收口在 prepareAppQuit（与其余 main 侧资源同批 dispose）。
// R13 归因增强：stall_report 到达时消费同步 IPC worst-offender（消费即清零，
// 归因窗口=相邻两次报告之间）并带出 presence 快照。
const mainStallSampler = startMainStallSampler({
  logger,
  enrichStallReport: () => ({
    ipcSyncWorst: consumeWorstIpcSyncOffender(),
    presence: presenceTracker.getSnapshot(),
  }),
});

// W1-6 renderer 内容面包屑 + print() 假死守卫（specs/main-stall-diagnostics.md
// R11/R12）：两条 send-only 诊断通道在模块初始化段挂 ipcMain.on（与
// EmbeddedBrowserJavaScriptDialog 同款时机）；sender 受信帧校验（主帧 + 应用
// 自身 origin）与载荷 fail-closed 校验收敛在注册模块内。unresponsive 聚合报告器
// 组合 presence / 最近 stall 归因 / 内容桶 / print 归因四路事实。
const contentBreadcrumbRegistry = createContentBreadcrumbRegistry();
const printCallGuard = createPrintCallGuard();
const unresponsiveReporter = createUnresponsiveReporter({
  logger,
  getPresenceSnapshot: () => presenceTracker.getSnapshot(),
  contentBreadcrumbs: contentBreadcrumbRegistry,
  getLastStallAttribution: () => mainStallSampler?.getLastStallAttribution() ?? null,
  printCallGuard,
});
registerContentBreadcrumbIpc({ ipcMain, registry: contentBreadcrumbRegistry, logger });
registerPrintCallIpc({ ipcMain, guard: printCallGuard, logger });

const iconPath =
  process.platform === "win32"
    ? app.isPackaged
      ? join(process.resourcesPath, "icon_windows.png")
      : join(import.meta.dirname, "../../build/icon_windows.png")
    : app.isPackaged
      ? join(process.resourcesPath, "icon.png")
      : join(import.meta.dirname, "../../build/icon.png");
const linuxDesktopIntegrationIconPath =
  process.platform === "linux"
    ? app.isPackaged
      ? join(process.resourcesPath, "icon_512x512.png")
      : join(import.meta.dirname, "../../build/icons/512x512.png")
    : iconPath;
let currentApplicationLocale: Locale = DEFAULT_LOCALE;
let closeToTrayOnWindows = true;
// keep-awake：全局开关 keepAwakeWhileRunning 保留为总开关（设置页「常规」与
// Automations 入口镜像同一配置）。blocker 起停收敛到认领台账的唯一 reconcile 写
// 路径（specs/shutdown-keepawake-containment.md R8-R13）：策略门（总开关/电池重估/
// loop 类 2h 上限）与 away-ms 计量由台账承载。claim 数据源已接线（B2 节 R19-R24）：
// turn←host 运行计数（可观察 map）、loop←cron 派发/结算、background_task←
// offpeak-active-count 计数槽位；台账仍是唯一 claim 所有者与 blocker 写路径。
let keepAwakeWhileRunning = false;
const keepAwakeClaims = installKeepAwakeClaims({
  logger,
  powerSaveBlocker,
  powerMonitor,
  getMasterSwitch: () => keepAwakeWhileRunning,
});
// W2-CLAIM：数据源句柄（inert-until-wired 已收口，B2 节 R24）——可观察 map 工厂、
// cron/off-peak 事件入口与 dispose 都由本文件显式调用；数据源只写注入的台账，
// 不触碰 blocker，不持有 claim 状态。
const keepAwakeClaimSources = installKeepAwakeClaimSources({
  claims: keepAwakeClaims,
  logger,
});

const embeddedBrowserDialogController = new EmbeddedBrowserJavaScriptDialogController({
  iconPath,
  getLocale: () => currentApplicationLocale,
  logger,
});
// 嵌入式浏览器站点权限（specs/embedded-browser-site-permissions.md）：
// main 是持久表的唯一写者，userData 下的平台层持久化，不进 session/task 业务状态。
const embeddedBrowserSitePermissionController = new EmbeddedBrowserSitePermissionController({
  store: new EmbeddedBrowserSitePermissionStore(
    join(app.getPath("userData"), "embedded-browser-site-permissions.json"),
    {
      onWarning: (message) => logger.warn(`[embedded-browser-permissions] ${message}`),
    },
  ),
  logger,
});
ipcMain.on(PlatformChannels.EmbeddedBrowserJavaScriptDialog, (event, payload: unknown) => {
  event.returnValue = embeddedBrowserDialogController.handleDialogRequest(
    event.sender.id,
    event.senderFrame?.url ?? "",
    payload,
  );
});
// browser-use CDP-on-guest pivot：main 进程按 key 管理 `<webview>` guest 的
// webContents + CDP，为 executor 提供 ControlledView。所有 execute/attach 出口都走这里。
// BrowserGuestManager 虽是 main singleton，但 tab owner 带 window/workspace/session/generation；
// create/close 只投递到 owner window，禁止旧的全窗口广播造成跨窗口 attach。
const browserScreenshotSurfaceCoordinator = createDesktopBrowserScreenshotSurfaceCoordinator({
  fromId: (windowId) => BrowserWindow.fromId(windowId),
  fromWebContentsId: (webContentsId) => webContents.fromId(webContentsId) ?? null,
  log: (message) => logger.debug(message),
  warn: (message) => logger.warn(message),
});
const browserGuestManager = new BrowserGuestManager(
  (msg) => logger.debug(msg),
  undefined,
  (tabId, owner) => {
    const win = owner ? BrowserWindow.fromId(owner.windowId) : null;
    if (win && !win.isDestroyed()) {
      win.webContents.send(
        PlatformChannels.BrowserViewCloseTab,
        buildBrowserViewCloseTabNotification(tabId, owner),
      );
    }
  },
  (tabId, owner) => {
    const win = BrowserWindow.fromId(owner.windowId);
    if (win && !win.isDestroyed()) {
      win.webContents.send(PlatformChannels.BrowserViewReady, {
        workspaceKey: owner.workspaceKey,
        ...(owner.remoteSessionId ? { remoteSessionId: owner.remoteSessionId } : {}),
        sessionId: owner.sessionId,
        tabId,
        browserId: owner.browserId,
        browserGeneration: owner.browserGeneration,
      });
    }
  },
  (visible, owner, tabId) => {
    const win = BrowserWindow.fromId(owner.windowId);
    if (win && !win.isDestroyed()) {
      win.webContents.send(PlatformChannels.BrowserViewVisibility, {
        visible,
        workspaceKey: owner.workspaceKey,
        remoteSessionId: owner.remoteSessionId,
        sessionId: owner.sessionId,
        ...(tabId ? { tabId } : {}),
        browserId: owner.browserId,
        browserGeneration: owner.browserGeneration,
      });
    }
  },
  (viewport, owner, tabId) => {
    const win = BrowserWindow.fromId(owner.windowId);
    if (win && !win.isDestroyed()) {
      win.webContents.send(PlatformChannels.BrowserViewViewportChanged, {
        workspaceKey: owner.workspaceKey,
        ...(owner.remoteSessionId ? { remoteSessionId: owner.remoteSessionId } : {}),
        sessionId: owner.sessionId,
        tabId,
        browserId: owner.browserId,
        browserGeneration: owner.browserGeneration,
        viewport,
      });
    }
  },
  (base64Png, target) => {
    const source = nativeImage.createFromBuffer(Buffer.from(base64Png, "base64"));
    if (source.isEmpty()) return undefined;
    const resized = source.resize({
      width: target.width,
      height: target.height,
      quality: "best",
    });
    if (resized.isEmpty()) return undefined;
    return resized.toPNG().toString("base64");
  },
  browserScreenshotSurfaceCoordinator,
  {
    // Browser shell/pageState 不跨进程恢复，以保持“完整退出即清空”的语义，
    // 并避免恢复的 shell 与新 webview 重复 attach。因此不注入 recoveryStore；
    // 进程内 residency 事件仍保留给现有 IPC 兼容层。
    onSuspendTabRequested: (payload) => {
      const tabOwner = browserGuestManager.getTabOwner(payload.tabId);
      const win = tabOwner ? BrowserWindow.fromId(tabOwner.windowId) : null;
      if (win && !win.isDestroyed()) {
        win.webContents.send(PlatformChannels.BrowserViewSuspend, payload);
      }
    },
    onRestoreTabRequested: (payload) => {
      const tabOwner = browserGuestManager.getTabOwner(payload.tabId);
      const win = tabOwner ? BrowserWindow.fromId(tabOwner.windowId) : null;
      if (win && !win.isDestroyed()) {
        win.webContents.send(PlatformChannels.BrowserViewRestore, payload);
      }
    },
    onResidencyChanged: (payload) => {
      const tabOwner = browserGuestManager.getTabOwner(payload.tabId);
      const win = tabOwner ? BrowserWindow.fromId(tabOwner.windowId) : null;
      if (win && !win.isDestroyed()) {
        win.webContents.send(PlatformChannels.BrowserViewRestore, payload);
      }
    },
    onRecoveryOrphanCloseRequested: ({ tabId, reason }) => {
      const tabOwner = browserGuestManager.getTabOwner(tabId);
      const win = tabOwner ? BrowserWindow.fromId(tabOwner.windowId) : null;
      if (win && !win.isDestroyed()) {
        win.webContents.send(PlatformChannels.BrowserViewCloseTab, {
          tabId,
          reason,
        });
      }
    },
    warn: (message) => logger.warn(message),
    recording: {
      createRecorder: (input) =>
        createElectronBrowserWebmRecorder(input, (message) => logger.debug(message)),
    },
  },
  // 隐藏窗口截图的透明 presentation：capture 期间 showInactive + opacity 0 主动要帧。
  (windowId) => BrowserWindow.fromId(windowId),
);
setBrowserUseGuestWebContentsIdsProvider(() => browserGuestManager.listGuestWebContentsIds());

// browser-use：带诊断日志地执行 browser 命令（两处 spawnHostProcess wiring 共用）。
// 打入口/出口便于定位卡点（如 navigate loadURL 挂起、CDP 报错等）。
// CDP-on-guest pivot：execute 走 browserGuestManager（不再传 win —— guest 已由 attachGuest 关联）。
async function runBrowserCommandOnView(params: {
  win: BrowserWindow;
  requestId: string;
  browserId?: string;
  browserGeneration?: number;
  sessionId: string;
  turnId?: string;
  workspaceKey?: string;
  workspacePath?: string;
  workspaceIdentity?: string;
  remoteSessionId?: string;
  clientMode?: "desktop-continuous" | "web-remote-replayable";
  sessionContext?: "live" | "cached";
  command: unknown;
}): Promise<{ ok: boolean; [k: string]: unknown }> {
  const endDialogAutomation = embeddedBrowserDialogController.beginAutomation(params.win.id);
  const command = params.command as { method?: string; tabId?: unknown } | null;
  const method = command?.method ?? "?";
  const workspaceKey =
    params.workspaceIdentity?.trim() ||
    params.workspaceKey ||
    params.workspacePath ||
    params.sessionId;
  const requestedTabId = resolveBrowserOperationTabId(command);
  const resetsResizeBaseline = browserOperationResetsResizeBaseline(command);
  const sendOperation = (tabId: string) => {
    if (params.win.isDestroyed()) return;
    params.win.webContents.send(PlatformChannels.BrowserViewOperation, {
      workspaceKey,
      ...(params.remoteSessionId ? { remoteSessionId: params.remoteSessionId } : {}),
      sessionId: params.sessionId,
      tabId,
      browserId: params.browserId ?? "legacy-iab",
      browserGeneration: params.browserGeneration ?? 0,
      resetsResizeBaseline,
    });
  };
  // 交互说明：绝大多数 Tab API 都显式携带 tabId，可在命令真正执行前亮起操作图标；
  // newTab / default-tab 兼容调用要等 manager 返回真实 meta.tabId 后再补发，避免猜 tab identity。
  if (requestedTabId) sendOperation(requestedTabId);
  logger.debug(
    `[browser-use] execute start browserId=${params.browserId ?? "legacy-iab"} sessionId=${params.sessionId} method=${method}`,
  );
  try {
    const result = await browserGuestManager.execute(
      {
        requestId: params.requestId,
        browserId: params.browserId ?? "legacy-iab",
        browserGeneration: params.browserGeneration ?? 0,
        windowId: params.win.id,
        workspaceKey,
        sessionId: params.sessionId,
        ...(params.turnId ? { turnId: params.turnId } : {}),
        ...(params.remoteSessionId ? { remoteSessionId: params.remoteSessionId } : {}),
        clientMode: params.clientMode ?? "desktop-continuous",
      },
      params.command as Parameters<typeof browserGuestManager.execute>[1],
    );
    logger.debug(
      `[browser-use] execute done sessionId=${params.sessionId} method=${method} ok=${result.ok} elapsedMs=${(result as { elapsedMs?: number }).elapsedMs ?? "?"}`,
    );
    if (!requestedTabId) {
      const resolvedTabId = resolveBrowserOperationTabId(command, result);
      if (resolvedTabId) sendOperation(resolvedTabId);
    }
    return result;
  } catch (error) {
    logger.error(
      `[browser-use] execute threw sessionId=${params.sessionId} method=${method}:`,
      error,
    );
    throw error;
  } finally {
    endDialogAutomation();
  }
}
let currentDesktopZoomLevel = 0;
let currentDesktopWindowSize: DesktopWindowSize | undefined;
const preloadPath = join(import.meta.dirname, "../preload/index.cjs");
// 启动工作区解析必须读**有效数据根**下的设置：硬编码 homedir() 会穿透
// ACODE_DATA_BASE_DIR / dataBaseDir 的隔离——隔离冒烟/E2E profile 会读到真实的
// 最近工作区列表，其中已删除的目录会让 host 存储准备的 --cwd 校验硬失败、
// 整个 host 启动卡死。desktopEarlyDataBaseDirBootstrap 在模块顶部已完成
// setDataBaseDir，此处取值与 services 侧 getDataBaseDir() 语义一致。
const settingsFile = join(getDataBaseDir(), ".acode", "v2", "setting.json");
let activeAppShutdownPolicy = resolveAppShutdownPolicy("normal", process.platform);
let activeAppShutdownKind: AppShutdownKind | null = null;
// W1-4 关停证据链 + 命名任务注册表（specs/shutdown-keepawake-containment.md R1-R6）：
// app-ready bootstrap 内初始化（依赖 userData 路径）；初始化失败保持 null，
// 消费点（before-quit / initAutoUpdater）按缺席跳过——证据链是诊断面，fail-open
// 不反杀既有退出屏障。
let shutdownTasks: ShutdownTaskRegistry | null = null;
const WINDOWS_AGENT_FORCE_KILL_TIMEOUT_MS = 2_000;

const broadcastHub = new BroadcastHub();
const taskRealtimeBus = new TaskRealtimeBus({ logger });
// 一次写主日志。will-download 监听数用于观察关窗后 defaultSession 是否残留监听。
const hostProcessLocalEnv = loadHostProcessEnvFromLocalFiles();
interface RuntimeProcessEnvPreparation {
  patchPromise: Promise<Record<string, string>>;
  fallbackPatch: Record<string, string>;
}

/**
 * 官方服务开关的 agent env 投影：Desktop 设置是唯一事实源，输出完整键集覆盖 shell 残留的
 * ACODE_ENABLE_OFFICIAL_*。Host/agent 在启动时读取，设置页切换开关后需重启应用（或新建窗口）生效。
 * 读取失败时按全关投影（fail-closed），仍返回完整键集。
 */
async function mergeOfficialServiceEnvProjection(
  patch: Record<string, string>,
): Promise<Record<string, string>> {
  try {
    const settings = await mainSettingService.get();
    return { ...patch, ...buildOfficialServiceEnvPatch(settings.officialServices) };
  } catch (error) {
    logger.warn("[settings] official service env projection read failed", error);
    return { ...patch, ...buildOfficialServiceEnvPatch(undefined) };
  }
}

let runtimeProcessEnvPrewarmSequence = 0;
function createRuntimeProcessEnvPreparation(): RuntimeProcessEnvPreparation {
  const prewarmId = ++runtimeProcessEnvPrewarmSequence;
  const startedAt = Date.now();
  // Windows process.env 保留 Path 的原始大小写，展开到普通对象后不再大小写不敏感。
  // dotenv 先合并、真实进程环境后合并，再统一成唯一 PATH，保持旧 Host 继承的优先级语义。
  const baseEnv = normalizeRuntimeProcessEnv(
    {
      ...hostProcessLocalEnv,
      ...process.env,
    },
    process.platform,
  );
  // 降级路径读不到设置，按全关投影官方开关（fail-closed），但仍覆盖 shell 残留键。
  const fallbackPatch = {
    ...buildRuntimeProcessEnvPatch(baseEnv, null, {
      platform: process.platform,
    }),
    ...buildOfficialServiceEnvPatch(undefined),
  };
  const patchPromise = captureLoginShellEnvSnapshot({
    baseEnv,
    platform: process.platform,
  }).then(
    async (snapshot) => {
      const patch = buildRuntimeProcessEnvPatch(baseEnv, snapshot, {
        platform: process.platform,
      });
      const mergedPatch = await mergeOfficialServiceEnvProjection(patch);
      if (process.platform !== "win32" && !snapshot) {
        logger.warn(
          `[startup] login shell env unavailable id=${prewarmId}; using shell-free fallback after ${Date.now() - startedAt}ms`,
        );
        return mergedPatch;
      }
      logger.info(
        `[startup] runtime process env prepared asynchronously id=${prewarmId} in ${Date.now() - startedAt}ms`,
      );
      return mergedPatch;
    },
    async (error) => {
      logger.warn(
        `[startup] runtime process env prewarm failed id=${prewarmId}; using shell-free fallback`,
        error,
      );
      return mergeOfficialServiceEnvProjection(fallbackPatch);
    },
  );
  return { patchPromise, fallbackPatch };
}

// 首窗在 Main import 时就开始采集；后续窗口各自刷新，避免永久复用进程启动时的 shell snapshot。
let initialRuntimeProcessEnvPreparation: RuntimeProcessEnvPreparation | null =
  createRuntimeProcessEnvPreparation();
function takeRuntimeProcessEnvPreparation(): RuntimeProcessEnvPreparation {
  const initialPreparation = initialRuntimeProcessEnvPreparation;
  if (initialPreparation) {
    initialRuntimeProcessEnvPreparation = null;
    return initialPreparation;
  }
  return createRuntimeProcessEnvPreparation();
}
const forceQuitRef = { current: false };
const explicitQuitRef = { current: false };
let appQuitPreparationInFlight: Promise<void> | null = null;
let hasPreparedAppQuit = false;
const windowWorkspaceMap = new Map<WindowId, Set<string>>();
const windowTaskRealtimeHostIdMap = new Map<WindowId, string>();
const windowUnreadCountMap = new Map<WindowId, number>();
const windowHostProcessMap = new Map<WebContentsId, ElectronUtilityProcess>();
const cuaPipFocusRouter = createCuaPipFocusRouter({
  send: (windowId, event) => {
    windowHostProcessMap.get(windowId)?.postMessage({
      type: HostMessageTypes.CuaPipFocusChanged,
      event,
    });
  },
});
// W2-CLAIM R20：可观察 map（set/delete/clear 钩子同步调整 turn claim 槽位）；
// 钩子只叠加 claim 记账，写入永远透传——本 map 同时是退出屏障
// getRunningAgentSessionCount() 的计数口径，数据源不拦截、不改写。
const hostRunningTaskCountMap =
  keepAwakeClaimSources.createHostRunningTaskCountMap<ElectronUtilityProcess>();
const windowsCuaOperationIndicator = createWindowsCuaOperationIndicator({
  platform: process.platform,
  getLocale: () => currentApplicationLocale,
  logger,
});

// Overnight（K3）完成通知的 Main 侧出口（specs/overnight-completion-notify.md）。
// 单例：runId 幂等集必须跨窗口/跨 host 全局共享——一个 run 至多一条通知，即使 host 重投或
// 多窗口在场也不重复打扰（幂等裁决的唯一所有者就在这个 notifier 内，Main 别处不持有第二份）。
// resolveTargetWindow 的目标窗口由 host→main 派发点按「发送方 host 所属窗口」直接给出
// （desktopHostProcess 的 child.on("message") 闭包内即在作用域），Main 无需再按 child 反查、
// 也不落任何 child→window 映射状态。下方 pending 变量是同步传参桥：notify() 全程同步执行
// （presentTaskNotification 内无 await），set→notify→clear 落在同一调用帧，事件循环单线程下
// 不可能被另一条 host 消息插入，故非竞态；它只在该帧内短暂持有窗口引用，不累积任何任务状态。
let pendingOvernightNotifyTargetWindow: BrowserWindow | null = null;
const overnightCompletionNotifier = createOvernightCompletionNotifier({
  resolveTargetWindow: () => pendingOvernightNotifyTargetWindow,
  getLocale: () => currentApplicationLocale,
  logger,
});

// 常驻 cron scheduler 进程句柄；app ready 后拉起，退出前销毁。
let cronScheduler: CronSchedulerHandle | null = null;
// host → main 的定时任务派发结果，转交给 scheduler 结算。经模块变量转发以避免 spawn 顺序耦合。
// W2-CLAIM R21：先结算 loop claim（ok→close / 非 ok→error；迟到/重复结算幂等），
// 再转发 scheduler——即使 scheduler 句柄缺席（退出竞态），claim 也不会漏结算。
function forwardCronRunResult(
  result: Parameters<CronSchedulerHandle["handleCronRunResult"]>[0],
): void {
  keepAwakeClaimSources.handleCronRunSettled({ runId: result.runId, ok: result.ok });
  cronScheduler?.handleCronRunResult(result);
}
function forwardOffPeakRunResult(
  result: Parameters<CronSchedulerHandle["handleOffPeakRunResult"]>[0],
): void {
  cronScheduler?.handleOffPeakRunResult(result);
}
function wakeCronScheduler(automationId: string): void {
  cronScheduler?.wake(automationId);
}
function wakeOffPeakScheduler(offPeakTaskId?: string): void {
  // 复用同一条 scheduler-wake 通道（tick 同时覆盖 cron 与 off-peak 分支），仅日志标签区分。
  cronScheduler?.wake(`offpeak:${offPeakTaskId ?? "sync"}`);
}
// 选一个本地 host 执行派发：本期本地 workspace 由任一本地窗口 host 的 createTask 按 path 拉起/复用 agent。
function resolveCronDispatchHost(): ElectronUtilityProcess | null {
  const first = windowHostProcessMap.values().next();
  return first.done ? null : first.value;
}
const disposingHostProcessTimers = new WeakMap<
  ElectronUtilityProcess,
  ReturnType<typeof setTimeout>
>();
let updateStatusWindow: BrowserWindow | null = null;
const UPDATE_STATUS_WINDOW_WIDTH = 512;
const UPDATE_STATUS_WINDOW_COMPACT_HEIGHT = 205;
const UPDATE_STATUS_WINDOW_PROGRESS_HEIGHT = 224;
const UPDATE_STATUS_WINDOW_READY_HEIGHT = UPDATE_STATUS_WINDOW_PROGRESS_HEIGHT - 54;
const UPDATE_STATUS_WINDOW_TRAFFIC_LIGHT_POSITION = { x: 10, y: 10 } as const;
const mainSettingService = createSettingService();

// 扩展进程监管器（上游 v4 B1，spec: extension-host-port.md §5）：全 App 唯一扩展 utilityProcess。
// 首个 Window Host 就绪时拉起；设置页网络出口每次启动前读一次（改设置后「重新加载扩展」生效）。
const extensionHostSupervisor = createExtensionHostSupervisor({
  logger,
  readNetworkSettings: async () => {
    const settings = await mainSettingService.get();
    return {
      ...(settings.httpProxy ? { httpProxy: settings.httpProxy } : {}),
      ...(settings.httpProxyNoProxy ? { noProxy: settings.httpProxyNoProxy } : {}),
      ...(settings.httpProxyCaCertPath ? { caCertPath: settings.httpProxyCaCertPath } : {}),
    };
  },
});

// 官方服务开关：启动时读一次设置。settingService.get 会把开关投影到本进程策略（缺省全关），
// 设置页变更由同一个 settingService.update 即时投影，这里不再单独维护第二份加载逻辑。
void mainSettingService.get().catch((error) => {
  logger.warn("[settings] initial official service switches read failed", error);
});

async function resolveCurrentACodeEndpointOrigin() {
  return resolveACodeEndpointOrigin({
    env: ACODE_ENV,
    envBaseOrigin: resolveACodeEndpointEnvBaseOrigin(hostProcessLocalEnv),
    overrideOrigin: (await mainSettingService.get()).acodeEndpointOrigin,
  });
}
let desktopContextPromptRollout: ReturnType<typeof createDesktopContextPromptRollout> | undefined;
function resolveDesktopContextPromptEnabledForHost(): boolean {
  const rollout = desktopContextPromptRollout;
  if (!rollout) {
    return false;
  }
  // Host 创建时顺便触发过期刷新，但只读取当前快照；网络请求不能阻塞 Local/Remote Host。
  void rollout.refresh();
  return rollout.getSnapshot().enabled;
}

// 首个 Host 创建前的有界灰度裁决门。Host/Agent 的 presentation surface 在进程启动时
// 冻结（services/node.ts 顶层 const + CLI --surface），而灰度请求是旁路、不阻塞 Host。若首个
// Host fork 早于请求 resolve，成功结果（enabled:true）对已冻结的 Host/Agent 无可达生效路径。
// 这里给"成功结果"一条有界的生效路径：首 Host fork 前 await 一次裁决（≤2s），失败/超时仍按当前
// 快照继续（desktopContextPrompt fail-open）。first-only 永久
// latch——后续 Host fork await 已 resolve 的 promise（近乎 0ms），且各 resolve*ForHost()
// 同步读取已被刷新的 live 快照。
const DESKTOP_FIRST_HOST_SPAWN_DECISION_TIMEOUT_MS = 2_000;
let firstHostSpawnDecisionPromise: Promise<void> | null = null;
function awaitFirstHostSpawnDecision(): Promise<void> {
  if (firstHostSpawnDecisionPromise) {
    return firstHostSpawnDecisionPromise;
  }
  firstHostSpawnDecisionPromise = (async () => {
    const rollout = desktopContextPromptRollout;
    if (!rollout) {
      return;
    }
    try {
      const decision = await rollout.awaitFirstDecision(
        DESKTOP_FIRST_HOST_SPAWN_DECISION_TIMEOUT_MS,
      );
      logger.info("[desktop-context-prompt] first host spawn decision resolved", {
        enabled: decision.enabled,
        configVersion: decision.configVersion,
      });
    } catch (error) {
      // awaitFirstDecision 永不 reject（refresh 内部已 catch + timeout 回退快照），此处仅兜底。
      logger.warn("[desktop-context-prompt] first host spawn decision failed, fail-open", {
        error,
      });
    }
  })();
  return firstHostSpawnDecisionPromise;
}

app.on("browser-window-focus", (_event, win) => {
  rebuildMenu();
  // 设置/更新等无 Host 的 ACode 窗口也算前台：router 会先把旧 workspace Host 清成 null，
  // 再把无 Host 的新窗口事实静默丢弃，避免旧会话 PiP 继续显示。
  cuaPipFocusRouter.focusWindow(resolveCuaPipWindowKey(win));
});
app.on("browser-window-blur", (_event, win) => {
  cuaPipFocusRouter.blurWindow(resolveCuaPipWindowKey(win));
});
app.on("browser-window-created", (_event, win) => {
  const windowKey = resolveCuaPipWindowKey(win);
  win.once("closed", () => cuaPipFocusRouter.removeWindow(windowKey));
});

const remoteSessionManager = createRemoteWorkspaceSessionManager({
  logger,
  windowHostProcessMap,
  resolveRemoteAssetDirs: () =>
    resolveRemoteAssetDirs({ locale: currentApplicationLocale }, hostProcessLocalEnv),
  resolveWslTarget: resolveCanonicalWslTarget,
});

const deviceMid = ensureDesktopDeviceMidSync();
// 帮助配置是公开读取，不能复用下面附带账号鉴权的灰度响应缓存。
const readHelpConfig = createDesktopHelpConfigReader({
  appVersion: ACODE_VERSION || app.getVersion(),
  deviceMid,
  resolveEndpointOrigin: resolveCurrentACodeEndpointOrigin,
});
const electronClientConfigsFetcher = createElectronDesktopContextPromptConfigFetcher({
  appVersion: ACODE_VERSION || app.getVersion(),
  deviceMid,
  resolveEndpointOrigin: resolveCurrentACodeEndpointOrigin,
});
desktopContextPromptRollout = createDesktopContextPromptRollout({
  fetchConfig: electronClientConfigsFetcher,
  logger,
});

function extractOpenWorkspacePathFromDeepLinkUrl(url: string): string | null {
  try {
    const parsedUrl = new URL(url);
    return isWorkspaceOpenUrl(parsedUrl) ? extractWorkspaceOpenPath(parsedUrl) : null;
  } catch {
    return null;
  }
}

// W1-3 argv 字节预算 + 防循环 relaunch（specs/desktop-startup-hardening.md §4a）：
// 必须早于一切 process.argv 消费点与 requestSingleInstanceLock。超预算的深链参数
// 做 UTF-8 感知截断后 relaunch + exit(0)；带防循环标志的二次启动照常放行。
const deepLinkArgvCap = maybeRelaunchWithCappedDeepLinkArgv({
  argv: process.argv,
  relaunch: (options) => app.relaunch(options),
  exit: (code) => app.exit(code),
  warn: (message) => logger.warn(`[argv-budget] ${message}`),
});
if (deepLinkArgvCap.relaunched) {
  // app.exit(0) 已让进程即刻退出；throw 只是防御性阻断同步余波（后续模块级启动
  // 逻辑与单实例锁都不得在 relaunch 进程里继续执行）。
  throw new Error("relaunched after deep-link argv cap");
}

const startupOpenWorkspaceArgPath = extractOpenWorkspacePathFromArgs(process.argv);
const startupProtocolUrl = extractDeepLinkUrlFromArgs(process.argv);
const startupDeepLinkWorkspacePath = startupOpenWorkspaceArgPath
  ? null
  : extractOpenWorkspacePathFromDeepLinkUrl(startupProtocolUrl ?? "");
const startupDeepLinkConsumptionGate = createStartupDeepLinkConsumptionGate(startupProtocolUrl);
let startupOpenWorkspaceRequest: ExplicitStartupWorkspaceRequest | null =
  startupOpenWorkspaceArgPath
    ? { path: startupOpenWorkspaceArgPath, source: "open-workspace-arg" }
    : startupDeepLinkWorkspacePath
      ? { path: startupDeepLinkWorkspacePath, source: "deep-link" }
      : null;

let forceUpdateMainWindowCreationBlocked = false;

function resolveExternalWorkspaceConfirmationCopy() {
  const effectiveLocale =
    currentApplicationLocale === DEFAULT_LOCALE && app.isReady()
      ? resolveSystemApplicationLocale()
      : currentApplicationLocale;
  return resolveExternalWorkspaceOpenDialogCopy(effectiveLocale);
}

function focusForceUpdateGateWindow() {
  const gateWindow = getApplicationWindowsExcludingCuaIndicator()[0];
  if (!gateWindow) {
    return;
  }

  if (gateWindow.isMinimized()) {
    gateWindow.restore();
  }
  if (!gateWindow.isVisible()) {
    gateWindow.show();
  }
  gateWindow.focus();
}

const primaryWindowCoordinator = createPrimaryWindowCoordinator({
  listWindows: getApplicationWindowsExcludingCuaIndicator,
  resolveStartupWindowBootstrap: () => {
    if (startupOpenWorkspaceRequest) {
      const request = startupOpenWorkspaceRequest;
      startupOpenWorkspaceRequest = null;
      startupDeepLinkConsumptionGate.markStartupRequestConsumed(request);
      const explicitBootstrap = resolveExplicitStartupWorkspaceBootstrap(request, {
        confirmationCopy: resolveExternalWorkspaceConfirmationCopy(),
        logger,
      });
      if (explicitBootstrap) {
        return Promise.resolve(explicitBootstrap);
      }
    }

    return resolveStartupWindowBootstrap({
      settingsFile,
      // dataBaseDir 可能在 bootstrap 设置阶段被覆盖，必须在真正解析启动工作区时再取值。
      conversationWorkspaceDir: getConversationWorkspaceDir(),
      logger,
    });
  },
  createWindow: (startupBootstrap) => {
    createWindowInstance(startupBootstrap);
  },
  canCreateWindow: (reason) => {
    if (!forceUpdateMainWindowCreationBlocked) {
      return true;
    }

    // 强制升级命中后，Dock/托盘/activate/deep link 不能绕过 app-ready gate 创建旧版主界面。
    logger.warn(`[force-update] 已阻止主窗口创建入口：${reason}`);
    focusForceUpdateGateWindow();
    return false;
  },
  logger,
});

function markForceQuit(reason: string) {
  if (forceQuitRef.current) {
    return;
  }

  forceQuitRef.current = true;
  logger.info(`[app-quit] forceQuit enabled (${reason})`);
}

function markExplicitQuit(reason: string) {
  explicitQuitRef.current = true;
  logger.info(`[app-quit] explicit quit requested (${reason})`);
}

function syncCloseToTrayOnWindows(value: unknown) {
  if (typeof value !== "boolean") {
    return;
  }

  closeToTrayOnWindows = value;
  logger.info(`[settings] closeToTrayOnWindows=${value}`);
}

/** 通知所有应用窗口重新读取设置快照：其他窗口的 UI 与各自 Host 的进程级策略跟随更新。 */
function broadcastSettingsChangedToWindows() {
  for (const win of getApplicationWindowsExcludingCuaIndicator()) {
    if (!win.isDestroyed()) {
      win.webContents.send(PlatformChannels.SettingsChanged);
    }
  }
}

function syncImmediateAppSettings(patch: Partial<AppSettings>) {
  syncCloseToTrayOnWindows(patch.closeToTrayOnWindows);

  if (typeof patch.keepAwakeWhileRunning === "boolean") {
    keepAwakeWhileRunning = patch.keepAwakeWhileRunning;
    // W1-4：总开关是台账策略门之一，变化后经唯一 reconcile 写路径重估 blocker。
    keepAwakeClaims.reconcile("settings-sync");
  }

  if (patch.officialServices !== undefined) {
    // 官方服务开关是进程级策略：renderer 已完成落盘（useSettings.update 先 await
    // settingService.update 再走本通道）。main 重读设置并投影（get 内部统一投影），
    // 使 webRequest 拦截在本次会话内按新开关放行/拦截，不必重启；再广播让其他窗口的
    // Host 重新读取设置。不能直接采用 patch 值，部分 patch 会把其他已打开开关归一为关闭。
    void mainSettingService.get().then(
      () => broadcastSettingsChangedToWindows(),
      (error) => logger.warn("[settings] official service switches sync failed", error),
    );
  }

  if (typeof patch.receivePreviewUpdates === "boolean") {
    // receivePreviewUpdates 由 renderer host 写入 setting.json。
    // main 进程的自动更新器不会订阅 host 设置变化，必须借 syncAppSettings 这条即时通道刷新 manifest channel。
    refreshAutoUpdaterReleaseChannel(
      patch.receivePreviewUpdates,
      "settings receivePreviewUpdates changed",
    );
  }

  if (patch.shortcutBindings !== undefined) {
    // 快捷键改绑：
    // 落盘已完成（useSettings.update 先 await settingService.update 再走本通道），
    // 这里重建应用菜单 accelerator，并通知所有窗口刷新设置快照 —— 其他窗口的
    // useAppKeyboard 生效表与设置页跟随更新。先例：setAutoDownloadAndInstallUpdates 的全窗口广播。
    rebuildMenu();
    broadcastSettingsChangedToWindows();
  }
}

async function getAutoUpdatePreferences() {
  const settings = await mainSettingService.get();
  return {
    autoDownloadAndInstallUpdates: settings.autoDownloadAndInstallUpdates ?? false,
  };
}

async function setAutoDownloadAndInstallUpdates(enabled: boolean) {
  await mainSettingService.update({
    autoDownloadAndInstallUpdates: enabled,
  });
  syncImmediateAppSettings({
    autoDownloadAndInstallUpdates: enabled,
  });
  broadcastSettingsChangedToWindows();
}

async function prepareAppQuit(reason: string, kind: AppShutdownKind = "normal"): Promise<void> {
  const selection = selectAppShutdownPolicy(activeAppShutdownKind, kind, process.platform);
  activeAppShutdownKind = selection.kind;
  activeAppShutdownPolicy = selection.policy;
  if (selection.upgraded && (hasPreparedAppQuit || appQuitPreparationInFlight)) {
    // 更新请求可能晚于普通退出屏障。已创建的 4s timer 无法靠修改全局策略延长；
    // 明确保留既有预算，并允许更新继续进入 fail-open 资源扫描和安装器。
    logger.warn(
      `[app-quit] update install joined an existing normal shutdown barrier (${reason}); existing timers keep their original budget`,
    );
  }
  if (hasPreparedAppQuit) {
    return;
  }
  if (appQuitPreparationInFlight) {
    await appQuitPreparationInFlight;
    return;
  }

  markForceQuit(reason);
  // stall-sampler 先停：退出路径本身有同步重活，别再把它记成停跳告警。
  mainStallSampler?.stop();
  // W1-4：keep-awake 台账同批收口（停 blocker、清电池/away-ms 采样与上限 timer）。
  // W2-CLAIM R24：数据源先于台账收口——dispose 后事件迟到静默 no-op（退出路径事件
  // 迟到属常态，不刷 warn）；claim 台账 teardown 由 keepAwakeClaims.dispose() 单点
  // 承担，数据源不逐项释放，避免退出路径重复释放日志。
  keepAwakeClaimSources.dispose();
  keepAwakeClaims.dispose();
  windowsCuaOperationIndicator.dispose();
  browserScreenshotSurfaceCoordinator.dispose();
  const cronSchedulerToDispose = cronScheduler;
  cronScheduler = null;

  const hostProcesses = [
    ...new Set([...windowHostProcessMap.values(), ...listDisposingHostProcesses()]),
  ];
  logger.info(
    `[app-quit] waiting for host process cleanup (${reason}), kind=${activeAppShutdownKind}, hosts=${hostProcesses.length}, forceKillDelayMs=${activeAppShutdownPolicy.forceKillDelayMs}, waitTimeoutMs=${activeAppShutdownPolicy.waitTimeoutMs}`,
  );

  appQuitPreparationInFlight = Promise.all([
    // 旧流程先等待 Cron 的 1.5s deadline，再启动 Host timer，导致声明的
    // 4.5s/9s 退出总预算被串行放大。两类 owner 无关闭依赖，统一并行进入同一屏障。
    (async () => {
      try {
        await cronSchedulerToDispose?.dispose();
      } catch (error) {
        logger.warn(`[app-quit] cron scheduler dispose failed (${reason}):`, error);
      }
    })(),
    // 扩展进程（上游 v4 B1）：deactivate 共用 1 秒，1.5 秒后强杀，与 cron 同一并行屏障。
    (async () => {
      try {
        await extensionHostSupervisor.dispose();
      } catch (error) {
        logger.warn(`[app-quit] extension host dispose failed (${reason}):`, error);
      }
    })(),
    // remote session、attachment 和 transport 都由窗口 Host 持有；这里先清理
    // Main 的请求关联，再由下方每窗口唯一 Host 的 shutdown barrier 释放真实连接与 Agent。
    remoteSessionManager.disposeAllAndWaitForAppShutdown(reason),
    ...hostProcesses.map((child, index) =>
      disposeHostProcessAndWait(
        child,
        `${reason}-${index + 1}`,
        disposingHostProcessTimers,
        logger,
        {
          forceKillDelayMs: activeAppShutdownPolicy.forceKillDelayMs,
          waitTimeoutMs: activeAppShutdownPolicy.waitTimeoutMs,
        },
      ),
    ),
  ])
    .then(() => {
      logger.info(`[app-quit] host process cleanup completed (${reason})`);
    })
    .catch((error) => {
      logger.error(`[app-quit] host process cleanup failed (${reason}):`, error);
    })
    .finally(() => {
      // before-quit 是同步事件。只发 Dispose 就继续退出 main 的话，
      // host 还没等到 agent 进程树的 SIGTERM/SIGKILL 兜底完成就被带走，acode-cli 会被 init 接管成残留进程。
      // 这里先拦截第一次退出，等待 host 清理完成后再放行第二次 app.quit。
      hasPreparedAppQuit = true;
      appQuitPreparationInFlight = null;
    });

  await appQuitPreparationInFlight;
}

function exitPreparedApp(reason: string): never | void {
  logger.info(`[app-quit] exiting prepared app (${reason})`);
  // W1-4：prepareAppQuit 收口后、真正退出前按 spawn 台账树杀仍存活的 main 亲手
  // 子进程（win32 taskkill /T /F detached+unref 不阻塞退出；跳过 kill 工具自身）。
  // 与更新期资源锁实时扫描互补：那边按句柄扫，这边按台账杀（R17 优雅退出路径）。
  // 看门狗 forceExit 也收口到这里，同一 sweep 语义覆盖卡死退出。
  processContainment.sweepOrphanedChildProcesses("app-quit");
  if (process.env.ACODE_E2E_RUN_ID?.trim()) {
    flushMainE2ECoverage((error) => {
      logger.warn("[e2e-coverage] main coverage flush failed", error);
    });
    // ChromeDriver 正在执行 deleteSession 时，Electron app.exit(0)
    // 和进程内的 process.kill 都可能被 Electron 生命周期吞掉。这里只在 E2E
    // run 身份明确、且 prepareAppQuit 已完成 host/agent 回收之后，启动独立系统
    // 命令终止当前 PID；不按名称扫描，也不会影响产品退出或下一轮 session。
    const killer =
      process.platform === "win32"
        ? spawn("taskkill", ["/PID", String(process.pid), "/F"], {
            detached: true,
            stdio: "ignore",
            windowsHide: true,
          })
        : spawn("kill", ["-9", String(process.pid)], {
            detached: true,
            stdio: "ignore",
          });
    killer.unref();
    return;
  }
  app.exit(0);
}

function getRunningAgentSessionCount() {
  return [...hostRunningTaskCountMap.values()].reduce((total, count) => total + count, 0);
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, Math.max(ms, 0));
    timer.unref?.();
  });
}

async function execWithTimeout(
  file: string,
  args: string[],
  timeoutMs: number,
  spawnOptions: { windowsHide?: boolean; encoding?: BufferEncoding } = {},
): Promise<{
  timedOut: boolean;
  code?: number | null;
  signal?: NodeJS.Signals | null;
  error?: string;
}> {
  const { execFile } = await import("node:child_process");
  return new Promise((resolve) => {
    let settled = false;
    let timedOut = false;
    const child = execFile(file, args, {
      windowsHide: spawnOptions.windowsHide,
      encoding: spawnOptions.encoding,
    });
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        process.kill(child.pid!, "SIGKILL");
      } catch {
        // 进程可能已自行退出，忽略
      }
    }, timeoutMs);
    child.on("close", (code, signal) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      resolve({ timedOut, code, signal });
    });
    child.on("error", (error) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      resolve({ timedOut, error: error.message });
    });
  });
}

async function forceTerminateWindowsAgentProcesses(pids: number[]): Promise<
  Array<{
    pid: number;
    timedOut: boolean;
    code?: number | null;
    signal?: NodeJS.Signals | null;
    error?: string;
  }>
> {
  const uniquePids = [...new Set(pids.filter((pid) => Number.isInteger(pid) && pid > 0))];
  return Promise.all(
    uniquePids.map((pid) =>
      execWithTimeout(
        "taskkill",
        ["/PID", String(pid), "/T", "/F"],
        WINDOWS_AGENT_FORCE_KILL_TIMEOUT_MS,
        {
          windowsHide: true,
        },
      ).then((result) => ({ pid, ...result })),
    ),
  );
}

function logWindowsPackagedResourceSnapshot(stage: string) {
  logger.info(
    `[auto-update] Windows packaged resources snapshot (${stage}): ${JSON.stringify(
      snapshotWindowsPackagedResources(process.resourcesPath),
    )}`,
  );
}

function logWindowsPackagedResourceWritableProbe(stage: string) {
  const probes = probeWindowsPackagedResourceWritable(process.resourcesPath);
  const failed = probes.filter((probe) => probe.exists && !probe.writable);
  logger.info(
    `[auto-update] Windows packaged resources writable probe (${stage}): ${JSON.stringify(probes)}`,
  );
  if (failed.length > 0) {
    logger.warn(
      `[auto-update] Windows packaged resource dirs are not writable (${stage}): ${JSON.stringify(
        failed,
      )}`,
    );
  }
}

function logWindowsBundledRuntimeIntegrityDiagnostic() {
  if (process.platform !== "win32" || !app.isPackaged) {
    return;
  }

  const binaryPaths = {
    glm: resolveBundledGlmBinaryPath(),
  };
  const missingProviders = Object.entries(binaryPaths)
    .filter(([, binaryPath]) => !binaryPath)
    .map(([provider]) => provider);
  if (missingProviders.length === 0) {
    return;
  }

  // bundled runtime 缺失不一定影响用户当前 provider，启动阶段只静默落日志。
  // 这样既能在下次用户日志里确认安装资源是否已损坏，也不会因为未使用的 provider 缺失打断启动。
  logger.warn(
    `[startup] Windows bundled runtime missing providers: ${missingProviders.join(", ")} resources=${JSON.stringify(
      snapshotWindowsPackagedResources(process.resourcesPath),
    )}`,
  );
}

async function prepareWindowsProcessesForUpdateInstall() {
  const trackedAgentCount = listRegisteredHostAgentProcessIds().length;

  logger.info(`[auto-update] preparing Windows update install: trackedAgent=${trackedAgentCount}`);
  logWindowsPackagedResourceSnapshot("before-dispose");

  const resourceLockMarkers = resolveWindowsPackagedResourceLockMarkers(process.resourcesPath);
  // prepareAppQuit 已经用同一屏障回收每窗口唯一 Host，并在 7.5 秒强杀、
  // 9 秒收口；Windows 专项阶段不能再追加一轮等待，也不能用退出前记录的 Host/Agent PID
  // 强杀，因为 PID 可能已经复用。这里只清理实时扫描仍引用随包资源的 runtime 进程，
  // 当前 main/renderer 的最终退出交给 updater 与 NSIS。
  const cleanup = await runWindowsUpdateProcessCleanup({
    resourceLockMarkers,
    lockReleaseGraceMs: WINDOWS_UPDATE_LOCK_RELEASE_GRACE_MS,
    scan: findWindowsProcessesReferencingResourceMarkers,
    terminate: forceTerminateWindowsAgentProcesses,
    delay,
  });

  logger.info(
    `[auto-update] Windows resource lock scan: matches=${cleanup.initialLockProcesses.length} trackedAgent=${trackedAgentCount} details=${JSON.stringify(
      cleanup.initialLockProcesses,
    )}`,
  );
  for (const error of cleanup.errors) {
    logger.warn(`[auto-update] Windows process cleanup degraded: ${error}`);
  }

  if (cleanup.terminationPids.length === 0) {
    logWindowsPackagedResourceWritableProbe("no-lock-processes");
    return;
  }

  // 少量 Windows 用户更新后安装目录里的 bundled agent 文件会缺失。
  // 根因通常是 NSIS 覆盖 resources/glm 等目录时，旧 agent/helper 进程或杀软触发的残留进程仍持有句柄；
  // 只杀 host 上报过的 agent pid 会漏掉未登记或已经脱离登记的后代。这里在更新前按命令行再扫描一次安装资源路径，
  // 对仍引用随包资源的进程树做强制清理，降低半更新导致环境损坏的概率。
  logger.info(
    `[auto-update] Windows taskkill results: ${JSON.stringify(cleanup.terminationResults)}`,
  );
  logger.info(
    `[auto-update] Windows resource lock release grace elapsed: ${WINDOWS_UPDATE_LOCK_RELEASE_GRACE_MS}ms`,
  );

  if (cleanup.remainingLockProcesses.length > 0) {
    logger.warn(
      `[auto-update] Windows resource lock processes still alive after taskkill: ${JSON.stringify(
        cleanup.remainingLockProcesses,
      )}`,
    );
  }
  logWindowsPackagedResourceWritableProbe("after-taskkill");
}

function shouldConfirmAppQuit() {
  // 开发环境里的普通会话经常需要重启 Electron，只在 production 下拦截，避免打断调试。
  return ACODE_ENV === "production" && getRunningAgentSessionCount() > 0;
}

function confirmAppQuit(originWindow?: BrowserWindow | null) {
  if (!shouldConfirmAppQuit()) {
    logger.info(`[app-quit] quit confirmation skipped in ${ACODE_ENV}`);
    return true;
  }

  const isZh = currentApplicationLocale === "zh-CN";
  const runningAgentSessionCount = getRunningAgentSessionCount();
  const detailLines = [
    runningAgentSessionCount > 0
      ? isZh
        ? `正在进行的会话：${runningAgentSessionCount} 个，退出后会被中断。`
        : `In-progress sessions: ${runningAgentSessionCount}. They will be interrupted after quitting.`
      : null,
  ].filter((line): line is string => line !== null);
  const targetWindow =
    originWindow && !originWindow.isDestroyed()
      ? originWindow
      : (BrowserWindow.getFocusedWindow() ??
        getApplicationWindowsExcludingCuaIndicator()[0] ??
        null);
  const dialogOptions = {
    type: "question" as const,
    buttons: isZh ? ["退出", "取消"] : ["Quit", "Cancel"],
    defaultId: 1,
    cancelId: 1,
    title: isZh ? "退出确认" : "Confirm Quit",
    message: isZh ? "确认退出 Z Code?" : "Quit Z Code?",
    detail: detailLines.join("\n"),
    icon: nativeImage.createFromPath(iconPath),
  };

  const result = targetWindow
    ? dialog.showMessageBoxSync(targetWindow, dialogOptions)
    : dialog.showMessageBoxSync(dialogOptions);
  return result === 0;
}

async function executeDesktopCommandForApp(
  command: Parameters<typeof executeDesktopCommand>[0]["command"],
  senderWindow?: BrowserWindow | null,
) {
  return executeDesktopCommand({
    fetchHelpConfig: readHelpConfig,
    command,
    senderWindow,
    logger,
    updateACodeStdioTapDevMenuState,
    onDesktopZoomChanged: (zoomLevel) => {
      currentDesktopZoomLevel = clampDesktopZoomLevel(zoomLevel);
      rebuildMenu();
    },
    settingService: mainSettingService,
    onACodeEndpointChanged: handleACodeEndpointChanged,
    acodeEndpointEnvBaseOrigin: resolveACodeEndpointEnvBaseOrigin(hostProcessLocalEnv),
    onRelaunchApp: async () => {
      await prepareAppQuit("desktop-command-relaunch");
      app.relaunch();
      app.quit();
    },
    credentialsDir: getCredentialsDir(),
    currentApplicationLocale,
  });
}

async function resolveACodeEndpointSelection(): Promise<"production" | "test" | "custom"> {
  if (ACODE_ENV === "production") {
    return "production";
  }
  const origin = await resolveCurrentACodeEndpointOrigin();
  if (origin === DEFAULT_ACODE_ENDPOINT_ORIGIN) {
    return "production";
  }
  return "custom";
}

async function handleACodeEndpointChanged() {
  rebuildMenu();
}

/** 快捷键设置页录制态（renderer 经 SetShortcutRecordingActive 同步）；true 时菜单摘除可配置 accelerator。 */
let shortcutRecordingActive = false;
/** 发起录制的 webContents id；窗口关闭/崩溃时 renderer 不会发复位 IPC，main 侧据此收口。 */
let shortcutRecordingOwnerWebContentsId: number | null = null;

// W1-8 嵌入内容可编辑焦点台账（specs/embedded-content-focus-yield.md）：renderer 上报
// 嵌入第三方内容面（可视化卡片 iframe / 内嵌浏览器 pane）的可编辑焦点，台账是
// 「有可编辑焦点的 webContents 集合」唯一所有者（导航/崩溃/销毁收口在台账内部，
// 不依赖 renderer 合作）。菜单让路方案是动态摘挂（案 A）：聚合翻转（空↔非空）
// 才 rebuildMenu。若未来在 main 用 before-input-event 派发宿主级快捷键，必须先查
// hasEditableFocus(event.sender.id) 命中即放行（现状唯一 before-input-event 在
// desktopWindowChrome 的 guest 修饰键跟踪，不派发宿主命令，无落点）。
const editableFocusLedger = createEditableFocusLedger({ logger });
registerEmbeddedEditableFocusIpc({ ipcMain, ledger: editableFocusLedger, logger });
// App 会话控制导航（上游 v4 B3-c）：过 platformIpcRegistry 工厂注册（sender = 受信顶层帧 +
// 窗口身份解析），窗口 surface 由 main 持有，host 只能经 parentPort 请求、不能自报窗口。
registerAppControlNavigationIpc(createPlatformIpcRegistry({ logger }));
editableFocusLedger.onAggregateChange(() => rebuildMenu());

function setShortcutRecordingActive(active: boolean, ownerWebContentsId: number | null = null) {
  if (active) {
    shortcutRecordingOwnerWebContentsId = ownerWebContentsId;
  }
  if (shortcutRecordingActive === active) {
    return;
  }
  shortcutRecordingActive = active;
  if (!active) {
    shortcutRecordingOwnerWebContentsId = null;
  }
  rebuildMenu();
}

/**
 * 录制态是跨进程的临时全局状态，收口不能依赖 renderer 合作——录制中关窗
 * 或渲染进程崩溃时 React cleanup 与复位 IPC 都不会执行，标志会永久为 true，之后所有
 * rebuildMenu（切语言/zoom/设置同步）都建出无 accelerator 的菜单且波及全部窗口。
 * 在既有窗口销毁清理里按发起 webContents 复位。
 */
function resetShortcutRecordingForWebContents(webContentsId: number) {
  if (!shortcutRecordingActive || shortcutRecordingOwnerWebContentsId !== webContentsId) {
    return;
  }
  shortcutRecordingOwnerWebContentsId = null;
  shortcutRecordingActive = false;
  rebuildMenu();
}

function rebuildMenu() {
  void Promise.all([resolveACodeEndpointSelection(), mainSettingService.get()]).then(
    ([acodeEndpointSelection, settings]) => {
      rebuildApplicationMenu({
        currentApplicationLocale,
        acodeEndpointSelection,
        executeDesktopCommand: executeDesktopCommandForApp,
        currentZoomLevel: resolveFocusedDesktopZoomLevel(),
        // 菜单 accelerator 跟随用户快捷键设置（shortcutBindings 用户覆盖）
        shortcutBindings: settings.shortcutBindings,
        // 摘除可配置 accelerator 的两个触发源（specs/embedded-content-focus-yield.md 案 A）：
        // ① 快捷键录制态——防止录制 menu 通道命令时按键直接触发原命令；
        // ② 嵌入第三方内容面有可编辑焦点——菜单 accelerator 在窗口级先于页面吃键
        // （macOS 系统菜单更先于 renderer keydown），让路只能靠动态摘除，
        // 焦点离开后由聚合翻转事件重挂。
        disableShortcutAccelerators:
          shortcutRecordingActive || editableFocusLedger.hasAnyEditableFocus(),
      });
    },
  );
  updateWindowsDesktopTrayMenu();
}

function resolveFocusedDesktopZoomLevel(): number {
  const focusedWindow = BrowserWindow.getFocusedWindow();
  if (!focusedWindow || focusedWindow.isDestroyed()) {
    return 0;
  }
  return resolveDesktopZoomLevelFromFactor(focusedWindow.webContents.getZoomFactor());
}

function getApplicationWindowsExcludingCuaIndicator(): BrowserWindow[] {
  return BrowserWindow.getAllWindows().filter(
    (win) => !win.isDestroyed() && !windowsCuaOperationIndicator.ownsWindow(win),
  );
}

function getMainApplicationWindows(): BrowserWindow[] {
  return getApplicationWindowsExcludingCuaIndicator().filter((win) => win !== updateStatusWindow);
}

function isUpdateStatusWindowCloseLocked(state: UpdateStatePayload) {
  return (
    state.kind === "download-progress" ||
    state.kind === "update-downloaded" ||
    // install-recovery+retryAvailable 是同级的行动召唤（specs/update-recovery-notice.md R3）。
    (state.kind === "install-recovery" && state.retryAvailable)
  );
}

function syncUpdateStatusWindowClosePolicy(win: BrowserWindow) {
  if (win.isDestroyed()) {
    return;
  }
  const closeLocked = isUpdateStatusWindowCloseLocked(getAutoUpdaterState());
  win.setClosable(!closeLocked || forceQuitRef.current);
  win.setMinimizable(true);
}

function syncUpdateStatusWindowChrome(win: BrowserWindow) {
  if (win.isDestroyed() || process.platform !== "darwin") {
    return;
  }
  // 独立更新窗口的红绿灯位置不能只依赖 BrowserWindow 构造参数。
  // macOS 在窗口 show / resize 后可能继续沿用 hidden titlebar 的默认坐标，
  // 因此每次同步布局时都显式写入更靠上的按钮位置。
  win.setWindowButtonPosition(UPDATE_STATUS_WINDOW_TRAFFIC_LIGHT_POSITION);
}

function resolveUpdateStatusWindowHeight(state: UpdateStatePayload) {
  if (state.kind === "download-progress") {
    return UPDATE_STATUS_WINDOW_PROGRESS_HEIGHT;
  }
  if (state.kind === "update-downloaded" || state.kind === "install-recovery") {
    // install-recovery 用 READY 高度（解释横幅+按钮，update-recovery-notice.md R3）。
    return UPDATE_STATUS_WINDOW_READY_HEIGHT;
  }
  return UPDATE_STATUS_WINDOW_COMPACT_HEIGHT;
}

function shouldUseUpdateStatusWindowContentSize(): boolean {
  return process.platform === "linux";
}

function syncUpdateStatusWindowLayout(win: BrowserWindow) {
  if (win.isDestroyed()) {
    return;
  }
  const state = getAutoUpdaterState();
  const height = resolveUpdateStatusWindowHeight(state);
  const bounds = shouldUseUpdateStatusWindowContentSize()
    ? win.getContentBounds()
    : win.getBounds();
  if (!shouldUseUpdateStatusWindowContentSize()) {
    win.setMinimumSize(UPDATE_STATUS_WINDOW_WIDTH, height);
    win.setMaximumSize(UPDATE_STATUS_WINDOW_WIDTH, height);
  }
  if (bounds.width !== UPDATE_STATUS_WINDOW_WIDTH || bounds.height !== height) {
    // 独立更新窗口复用页内 Dialog 的 240px 高度后，普通状态只有两行内容，
    // footer 会吃掉剩余网格行形成大块空白；按状态收紧窗口高度，让内容贴合实际密度。
    // 取消下载会从 download-progress 回到 update-available；这里同步 min/max 再 setSize，
    // 避免 macOS 在非 resizable BrowserWindow 上沿用下载态高度，导致弹窗没有收回。
    if (shouldUseUpdateStatusWindowContentSize()) {
      // Linux 的系统标题栏会占用 BrowserWindow 外框高度。
      // 如果继续用 setSize 锁外框，WebContents 实际高度会少一截，底部按钮被裁掉。
      win.setContentSize(UPDATE_STATUS_WINDOW_WIDTH, height);
    } else {
      win.setSize(UPDATE_STATUS_WINDOW_WIDTH, height);
    }
  }
  syncUpdateStatusWindowChrome(win);
}

function openUpdateStatusWindow() {
  if (updateStatusWindow && !updateStatusWindow.isDestroyed()) {
    if (updateStatusWindow.isMinimized()) {
      updateStatusWindow.restore();
    }
    updateStatusWindow.show();
    updateStatusWindow.focus();
    syncAutoUpdaterStateToWindow(updateStatusWindow);
    syncReadyUpdateToWindow(updateStatusWindow);
    syncPostUpdateReleaseNotesToWindow(updateStatusWindow);
    syncUpdateStatusWindowClosePolicy(updateStatusWindow);
    syncUpdateStatusWindowLayout(updateStatusWindow);
    return;
  }

  const parentWindow =
    getMainApplicationWindows().find((candidate) => candidate.isFocused()) ??
    getMainApplicationWindows()[0] ??
    undefined;
  const win = new BrowserWindow({
    width: UPDATE_STATUS_WINDOW_WIDTH,
    height: resolveUpdateStatusWindowHeight(getAutoUpdaterState()),
    useContentSize: shouldUseUpdateStatusWindowContentSize(),
    ...(shouldUseUpdateStatusWindowContentSize()
      ? {}
      : {
          minWidth: UPDATE_STATUS_WINDOW_WIDTH,
          minHeight: UPDATE_STATUS_WINDOW_READY_HEIGHT,
          maxWidth: UPDATE_STATUS_WINDOW_WIDTH,
          maxHeight: UPDATE_STATUS_WINDOW_PROGRESS_HEIGHT,
        }),
    resizable: false,
    minimizable: true,
    maximizable: false,
    fullscreenable: false,
    show: false,
    // 更新状态已经从页内 Dialog 改成独立 BrowserWindow。
    // 独立窗口应保留系统窗口控件，不能沿用页内弹窗时期的无边框透明窗口配置。
    frame: true,
    ...(process.platform === "darwin"
      ? {
          titleBarStyle: "hidden" as const,
          trafficLightPosition: UPDATE_STATUS_WINDOW_TRAFFIC_LIGHT_POSITION,
        }
      : process.platform === "win32"
        ? {
            titleBarStyle: "hidden" as const,
            titleBarOverlay: true,
          }
        : {}),
    transparent: false,
    backgroundColor: "#ffffff",
    title: "",
    icon: iconPath,
    parent: parentWindow,
    modal: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: false,
      additionalArguments: [`--device-id=${deviceMid}`],
    },
  });
  // 更新窗口要保留系统窗口控件，但不能允许缩放或全屏。
  // 构造参数之外再显式锁定一次，避免不同平台对标题栏控件能力的默认处理不一致。
  win.setResizable(false);
  win.setMinimizable(true);
  win.setMaximizable(false);
  win.setFullScreenable(false);
  if (process.platform === "darwin") {
    syncUpdateStatusWindowChrome(win);
  }
  syncUpdateStatusWindowClosePolicy(win);
  syncUpdateStatusWindowLayout(win);

  updateStatusWindow = win;
  const disposeAutoUpdaterStateListener = onAutoUpdaterStateChanged(() => {
    syncUpdateStatusWindowClosePolicy(win);
    syncUpdateStatusWindowLayout(win);
  });
  const showUpdateStatusWindow = () => {
    if (win.isDestroyed()) {
      return;
    }
    if (!win.isVisible()) {
      win.center();
      syncUpdateStatusWindowChrome(win);
      win.show();
      syncUpdateStatusWindowChrome(win);
    }
    win.moveTop();
    win.focus();
    win.setAlwaysOnTop(true, "floating");
    setTimeout(() => {
      if (!win.isDestroyed()) {
        win.setAlwaysOnTop(false);
      }
    }, 250);
    logger.info(
      `[auto-update] update status window shown visible=${win.isVisible()} focused=${win.isFocused()} bounds=${JSON.stringify(win.getBounds())}`,
    );
  };
  win.webContents.on("dom-ready", () => {
    logger.info("[auto-update] update status window dom-ready");
    syncAutoUpdaterStateToWindow(win);
    syncReadyUpdateToWindow(win);
    syncPostUpdateReleaseNotesToWindow(win);
    // 更新窗口在开发态或部分 macOS 渲染路径下不一定稳定触发 ready-to-show。
    // 加载完成后也尝试显示，避免窗口已加载却保持隐藏，让更新入口看起来无响应。
    setTimeout(showUpdateStatusWindow, 0);
  });
  win.once("ready-to-show", () => {
    showUpdateStatusWindow();
  });
  win.on("close", (event) => {
    if (forceQuitRef.current || !isUpdateStatusWindowCloseLocked(getAutoUpdaterState())) {
      return;
    }
    // 下载开始后更新窗口承担安装状态反馈，用户仍可最小化，但不能误关闭窗口。
    // close 事件兜底拦截 native close / 快捷键路径，setClosable(false) 只负责系统控件状态。
    event.preventDefault();
    if (win.isMinimized()) {
      win.restore();
    }
    win.show();
    win.focus();
  });
  win.on("closed", () => {
    disposeAutoUpdaterStateListener();
    if (updateStatusWindow === win) {
      updateStatusWindow = null;
    }
  });

  loadWindow(win, "index", {
    restoreSession: false,
    supportsSettings: false,
    windowKind: "update-status",
    locale: currentApplicationLocale,
  });
}

function createWindowInstance(startupBootstrap: StartupWindowBootstrap = {}) {
  const runtimeProcessEnvPreparation = takeRuntimeProcessEnvPreparation();
  const win = createWindow({
    iconPath,
    preloadPath,
    logger,
    forceQuitRef,
    handleBeforeClose: (win, label) =>
      handleDesktopWindowCloseRequest({
        platform: process.platform,
        forceQuit: forceQuitRef.current,
        explicitQuitRequested: explicitQuitRef.current,
        closeToTrayOnWindows,
        isLastWindow: getMainApplicationWindows().length === 1,
        label,
        logger,
        shouldConfirmQuit: shouldConfirmAppQuit(),
        confirmQuit: () => confirmAppQuit(win),
        requestQuit: () => {
          markForceQuit(`last-window-close:${label}`);
          app.quit();
        },
        hideWindow: () => win.hide(),
      }),
    windowHostProcessMap,
    onHostProcessReady: (windowKey) => cuaPipFocusRouter.refreshWindow(windowKey),
    awaitFirstHostSpawnDecision,
    spawnHostProcess: (win, label, initMessage) =>
      spawnHostProcess(
        win,
        label,
        {
          ...initMessage,
          acodeBuiltinProviderConfigFilePath: resolveACodeBuiltinProviderConfigFilePath({
            env: { ...hostProcessLocalEnv, ...process.env },
          }),
        },
        {
          hostProcessLocalEnv,
          desktopContextPromptEnabled: resolveDesktopContextPromptEnabledForHost,
          logger,
          extensionHostSupervisor,
          broadcastHub,
          taskRealtimeBus,
          windowHostProcessMap,
          hostRunningTaskCountMap,
          // specs/runtime-network-capture.md：agent 进程换代/新会话 ready 后，
          // 由 main 按记忆重发 networkCaptureSetEnabled（开关保持语义）。
          onAgentProcessReady: () => handleNetworkCaptureAgentRuntimeReady(logger),
          onCuaOperationStateChanged: (source, event) =>
            windowsCuaOperationIndicator.handleState(source, event),
          onCuaOperationStateSourceExited: (source) =>
            windowsCuaOperationIndicator.clearSource(source),
          // Overnight（K3）完成信号（specs/overnight-completion-notify.md §7）：派发点已把发送方
          // host 所属窗口作为 targetWindow 交来，这里只经同步桥传给单例 notifier 裁决弹出/点击。
          onOvernightCompletionNotify: (targetWindow, signal) => {
            pendingOvernightNotifyTargetWindow = targetWindow;
            try {
              overnightCompletionNotifier.notify(signal);
            } finally {
              pendingOvernightNotifyTargetWindow = null;
            }
          },
          onCronRunResult: forwardCronRunResult,
          onOffPeakRunResult: forwardOffPeakRunResult,
          onCronSchedulerWakeRequested: wakeCronScheduler,
          onOffPeakSchedulerWakeRequested: wakeOffPeakScheduler,
          authorizeLocalMediaPreviewPath: localMediaPreviewPathRegistry.authorize,
          // Bugfix: bot service 运行在本地窗口 host 内，/reconnect 必须能从本地 host 请求 main 创建远端 session。
          handleBotRemoteWorkspaceReconnectRequest: async ({
            win,
            requestId,
            workspacePath,
            workspaceIdentity,
            target,
          }) => {
            try {
              const sessionId = await remoteSessionManager.reconnectBotRemoteWorkspaceSession(win, {
                target,
                workspacePath,
                workspaceIdentity,
                requestId,
              });
              if (!win.isDestroyed() && !win.webContents.isDestroyed()) {
                win.webContents.send(PlatformChannels.BotRemoteWorkspaceReconnected, {
                  sessionId,
                  workspacePath,
                  workspaceIdentity,
                  target,
                });
              }
              return { ok: true, sessionId };
            } catch (error) {
              return {
                ok: false,
                error: error instanceof Error ? error.message : String(error),
              };
            }
          },
          handleBotRemoteWorkspaceConnectionStatusRequest: async ({
            win,
            target,
            workspacePath,
            workspaceIdentity,
          }) => ({
            ok: true,
            // Bugfix: Bot 远端连接状态必须按 workspaceIdentity/workspacePath 精确隔离。
            // 只按 SSH target 判断会把同一台机器上的其他目录误判为当前 workspace 已连接。
            connected: remoteSessionManager.hasRemoteWorkspaceSessionForTarget(win, target, {
              workspacePath,
              workspaceIdentity,
            }),
          }),
          handleBotRemoteWorkspaceRuntimePortRequest: async ({
            win,
            requestId,
            workspacePath,
            workspaceIdentity,
            target,
          }) => {
            try {
              const port = await remoteSessionManager.createBotRemoteWorkspaceRuntimePort(
                win,
                {
                  target,
                  workspacePath,
                  workspaceIdentity,
                },
                requestId,
              );
              return { ok: true, port };
            } catch (error) {
              return {
                ok: false,
                error: error instanceof Error ? error.message : String(error),
              };
            }
          },
          // browser-use：main 用 WebContentsView+CDP 执行命令。
          handleBrowserExecuteRequest: ({ win: browserWin, ...request }) =>
            runBrowserCommandOnView({ win: browserWin, ...request }),
        },
        {
          taskRealtime: {
            workspaceKeys: windowWorkspaceMap.get(asWindowId(win.id)) ?? [],
            onHostId: (hostId) => {
              windowTaskRealtimeHostIdMap.set(asWindowId(win.id), hostId);
            },
          },
        },
      ),
    disposeHostProcess: (child, label, forceKillDelayMs) =>
      disposeHostProcess(
        child,
        label,
        disposingHostProcessTimers,
        logger,
        label.includes("window-closed")
          ? activeAppShutdownPolicy.forceKillDelayMs
          : forceKillDelayMs,
      ),
    syncAutoUpdaterStateToWindow,
    syncReadyUpdateToWindow,
    syncPostUpdateReleaseNotesToWindow,
    disposeRemoteWorkspaceSessionsForWindow:
      remoteSessionManager.disposeRemoteWorkspaceSessionsForWindow,
    reattachRemoteWorkspaceSessionsForWindow:
      remoteSessionManager.reattachRemoteWorkspaceSessionsForWindow,
    bootstrap: {
      restoreSession: startupBootstrap.restoreSession,
      initialWorkspacePath: startupBootstrap.initialWorkspacePath,
      initialWorkspacePurpose: startupBootstrap.initialWorkspacePurpose,
      unavailableWorkspacePath: startupBootstrap.unavailableWorkspacePath,
    },
    agentWarmupTargets: startupBootstrap.agentWarmupTargets,
    // startupBootstrap 只标记 active workspace 是否不可用，但 local Host 会为所有
    // 已恢复 workspace 建立后台索引。始终注入 canonical fallback，才能覆盖非 active 历史目录已删除的情况。
    agentSpawnFallbackCwd: getConversationWorkspaceDir(),
    deviceMid,
    runtimeProcessEnvPatchPromise: runtimeProcessEnvPreparation.patchPromise,
    runtimeProcessEnvFallbackPatch: runtimeProcessEnvPreparation.fallbackPatch,
    initialDesktopZoomLevel: currentDesktopZoomLevel,
    initialWindowSize: currentDesktopWindowSize,
    currentApplicationLocale: () => currentApplicationLocale,
    // 消费方只做 truthy 判断（desktopWindowChrome），null 与 undefined 等价；
    // 接口契约是 owner | undefined，这里把 null 显式归一为 undefined。
    resolveBrowserViewOwner: (webContentsId) =>
      browserGuestManager.getTabOwnerByWebContentsId(webContentsId) ?? undefined,
    persistWindowSize: async (state) => {
      currentDesktopWindowSize = state;
      await mainSettingService.update({ desktopWindowSize: state });
    },
  });
  return win;
}

registerDeepLinkProtocol(logger, { iconPath: linuxDesktopIntegrationIconPath });
app.on("open-url", (event, url) => {
  event.preventDefault();
  const workspacePath = extractOpenWorkspacePathFromDeepLinkUrl(url);
  // W1-3 UNC hop 断言（specs/desktop-startup-hardening.md §4d）：对路径做任何 stat
  // 之前拒绝 UNC/设备命名空间/盘符相对形状与指向 UNC 的符号链接 hop（对
  // \\remote\share 的任何 stat 都会触发 SMB 认证外泄 NTLM hash）；lstat/readlink
  // 无法验证按 unverifiable fail-closed。与 second-instance（desktopSecondInstanceDeepLink）
  // 及冷启动 gate（startupWorkspaceDeepLinkGate）同一条断言。
  if (workspacePath) {
    const inspection = inspectDeepLinkWorkspacePath(workspacePath);
    if (!inspection.ok) {
      logger.warn(`[deep-link] open-url 路径安检拒绝: ${inspection.reason}`);
      return;
    }
  }
  if (workspacePath && forceUpdateMainWindowCreationBlocked) {
    logger.warn("[force-update] 已忽略强制升级期间的 open-url workspace 请求");
    focusForceUpdateGateWindow();
    return;
  }
  if (workspacePath && getApplicationWindowsExcludingCuaIndicator().length === 0) {
    // macOS 冷启动 Finder Service 会先触发 open-url，再创建首窗。
    // 把目标目录按 deep link 来源记录，首窗 bootstrap 前仍要走确认 gate。
    startupOpenWorkspaceRequest = { path: workspacePath, source: "deep-link" };
    if (app.isReady()) {
      void primaryWindowCoordinator.ensurePrimaryWindow("open-url-workspace");
    }
    return;
  }
  handleDeepLink(url, logger, {
    confirmationCopy: resolveExternalWorkspaceConfirmationCopy(),
    resolveApplicationWindow: () => getApplicationWindowsExcludingCuaIndicator()[0] ?? null,
    resolveLocale: () => currentApplicationLocale,
  });
});
const gotTheLock = app.requestSingleInstanceLock(createDeepLinkSingleInstanceData(process.argv));
if (!gotTheLock) {
  app.quit();
}
app.on("second-instance", (_event, argv, workingDirectory, additionalData) => {
  if (
    handleSecondInstanceWorkspaceRequest({
      additionalData,
      argv,
      // W1-3：去重键 = argv + cwd（specs/desktop-startup-hardening.md §4b）——桌面
      // 环境/协议处理器可能对同一次深链点击连发多次 second-instance，500ms 内
      // 同键整体抑制（含窗口聚焦）。
      workingDirectory,
      focusForceUpdateGateWindow,
      forceUpdateBlocked: forceUpdateMainWindowCreationBlocked,
      handleDeepLink: (url, options) =>
        handleDeepLink(url, logger, {
          ...options,
          resolveLocale: () => currentApplicationLocale,
        }),
      handleOpenWorkspacePath: (path, options) =>
        handleOpenWorkspacePath(path, logger, {
          allowWithoutReadyWindow: true,
          ...options,
          resolveApplicationWindow:
            options?.resolveApplicationWindow ??
            (() => getApplicationWindowsExcludingCuaIndicator()[0] ?? null),
          resolveLocale: () => currentApplicationLocale,
        }),
      resolveApplicationWindow: () => getApplicationWindowsExcludingCuaIndicator()[0] ?? null,
      logger,
      workspaceConfirmationCopy: resolveExternalWorkspaceConfirmationCopy(),
    })
  ) {
    return;
  }

  const win = getApplicationWindowsExcludingCuaIndicator()[0];
  if (win) {
    if (win.isMinimized()) {
      win.restore();
    }
    if (!win.isVisible()) {
      win.show();
    }
    win.focus();
  }
});

// W1-11：唯一 onBeforeRequest 所有者内组合未登记出站面诊断观察者（warn-only 不阻断；
// 只组合 defaultSession，embedded-browser partition 是用户自有浏览面不诊断，
// specs/update-gates-endpoint-registry.md 接线需求）。工厂经 index.ts 注入，
// desktopOfficialPlatformPolicy 保持依赖叶子。
installOfficialPlatformNetworkPolicy({
  logger,
  createEgressObserver: createEgressDiagnosticsObserver,
});

app.whenReady().then(async () => {
  markMainLaunchAppReady();
  // WI-14（apps/acode-cli/specs/otel-telemetry.md）：desktop main 最小遥测面——
  // 无 OTEL_EXPORTER_OTLP_* 端点即完全 no-op（OTel 模块图不加载，默认启动路径
  // 零开销）；启用时只注册进程级 Resource 身份（app 版本/平台/进程会话 UUID），
  // 本波不产 desktop 业务 span。fire-and-forget，失败自降级，不阻塞 ready 链。
  void initDesktopTelemetry({
    appVersion: ACODE_VERSION,
    logger,
    registerQuitHandler: (handler) => {
      app.on("will-quit", () => {
        handler();
      });
    },
  });
  // W1-6：presence 六事件总线接线（powerMonitor suspend/lock/unlock/resume/session
  // + app browser-window-focus）；应用生命周期内常驻，不摘除。
  presenceTracker.attach({ powerMonitor, app });
  installLocalMediaPreviewProtocol(session.defaultSession.protocol, {
    isPathAuthorized: localMediaPreviewPathRegistry.isAuthorized,
  });
  // 可视化卡片 vendored 渲染库（mermaid/chart.js 钉版）：资产由 ui 的
  // visualizationVendorPlugin 随 renderer 构建 emit 到 out/renderer/visualization-vendor/
  // （electron-builder files 含 out/**/*，生产包随之携带）。dev 态 renderer 跑在
  // vite origin，片段走相对路径 + vite 中间件，不经本协议；目录缺席时 load 一律
  // fail-closed 返回 404。
  installVisualizationVendorProtocol(
    session.defaultSession.protocol,
    createVisualizationVendorFileServer({
      resolveVendorDir: () => join(import.meta.dirname, "../renderer/visualization-vendor"),
    }),
  );
  // 安全加固 P2 #2b（specs/electron-hardening.md §2）：此前全仓没有 setPermissionRequestHandler，
  // Electron 默认放行全部权限请求，内嵌浏览器加载的任意页面可无确认拿摄像头/麦克风/屏幕捕获。
  // 这里在 defaultSession 与两个 webview partition 上统一挂「默认拒绝 + 最小放行」策略，
  // 必须先于任何窗口创建执行；recorder 临时 partition 刻意不覆盖（见 spec）。
  // 站点权限控制器只作用于 embedded-browser partition（specs/embedded-browser-site-permissions.md）。
  installDesktopSessionPermissionPolicies(
    session,
    logger,
    embeddedBrowserSitePermissionController,
    // B1 pointer-lock 准入（specs/embedded-browser-pane-governance.md 件 5）：
    // embedded-browser guest 的 pointerLock 请求 consult main 侧准入台账——agent
    // 合成输入窗/近期合成派发期间或 pane 不可见时拒绝页面拿锁（掐断「借合成输入
    // 自触发权限升级」），放行即标记 admitted 供退出链在合成派发前强制退锁。
    {
      canAdmitGuestPointerLock: (webContentsId) =>
        browserGuestManager.canAdmitGuestPointerLock(webContentsId),
      markGuestPointerLockAdmitted: (webContentsId) =>
        browserGuestManager.markGuestPointerLockAdmitted(webContentsId),
    },
  );
  // Electron 的 net.request 只能在 app ready 后使用；灰度请求仍是旁路预热，不阻塞首个 Host。
  void desktopContextPromptRollout?.refresh();
  installBrowserRestoreBootstrapProtocol(
    session.fromPartition(EMBEDDED_BROWSER_PARTITION).protocol,
  );
  // MCP Apps 沙箱（上游 v4 B5-b）：注册表、protocol handler、权限闸门与五条 renderer IPC。
  // 必须在任何窗口创建前安装；sandbox 的资源目录随 renderer 构建产物。
  installPluginSandboxHost({
    preloadPath: join(import.meta.dirname, "../preload/pluginSandbox.cjs"),
    rendererDir: join(import.meta.dirname, "../renderer"),
    aliasDir: join(import.meta.dirname, "../plugin-sandbox"),
    logger,
  });
  // W1-4 关停证据链（specs/shutdown-keepawake-containment.md R4/R5）：读回并消费
  // 上次退出记录（读后即删）→ 为本次运行打 boot 点——进程被强杀/崩溃时该记录留存，
  // 下次启动即可归因「上次退出非干净」，消除读到更早一次干净记录的误归因。
  // await：证据 store 与命名任务注册表必须在 before-quit / initAutoUpdater 消费点
  // 之前就绪；读写均 <1KB（退出路径同步 IO 是 spec 登记例外）。
  try {
    const { store } = await initializeShutdownEvidence({
      filePath: join(app.getPath("userData"), SHUTDOWN_EVIDENCE_FILE_NAME),
      logger,
      appVersion: app.getVersion(),
    });
    shutdownTasks = createShutdownTaskRegistry({
      evidence: store,
      logger,
      // 与 prepareAppQuit 共用同一分档策略来源（含 update-install 只升不降语义）。
      resolvePolicy: (kind) =>
        selectAppShutdownPolicy(activeAppShutdownKind, kind, process.platform).policy,
      appVersion: () => app.getVersion(),
      forceExit: (reason) => exitPreparedApp(reason),
    });
  } catch (error) {
    // 证据链是诊断面：初始化失败只 warn，退出路径回退既有 prepareAppQuit 屏障。
    logger.warn("[shutdown-evidence] initialize failed; shutdown task registry disabled", error);
  }
  // Bootstrap: 从设置文件读取自定义数据目录，在所有 host 进程启动前生效
  let loadedBootstrapLocale = false;
  let bootstrapSettings: AppSettings | undefined;
  try {
    bootstrapSettings = await mainSettingService.get();
    if (bootstrapSettings.dataBaseDir) {
      setDataBaseDir(bootstrapSettings.dataBaseDir);
    }
    if (bootstrapSettings.locale) {
      loadedBootstrapLocale = true;
      currentApplicationLocale = bootstrapSettings.locale;
    }
    closeToTrayOnWindows = bootstrapSettings.closeToTrayOnWindows ?? true;
    keepAwakeWhileRunning = bootstrapSettings.keepAwakeWhileRunning ?? false;
    currentDesktopZoomLevel = clampDesktopZoomLevel(bootstrapSettings.desktopZoomLevel ?? 0);
    currentDesktopWindowSize = bootstrapSettings.desktopWindowSize;
    // 全局 keep-awake：启动时若设置已开，立刻经台账 reconcile 重估（唯一 blocker
    // 写路径），不必等设置变更事件。
    keepAwakeClaims.reconcile("bootstrap");
  } catch {
    // 读取失败不影响启动，使用默认 homedir
  }

  // scheduler 也会打开 tasks-index；等 Host 完成统一准备，避免在启动页出现前抢先迁移。
  configureDatabaseStartupQuit(() => {
    markExplicitQuit("database-startup-exit");
    app.quit();
  });
  onLocalDatabaseStartupReady(() => {
    try {
      cronScheduler = spawnCronScheduler({
        hostProcessLocalEnv,
        logger,
        resolveDispatchHost: resolveCronDispatchHost,
        // W2-CLAIM R21/R22：keep-awake 认领数据源——off-peak 活动计数驱动
        // background_task 槽位 claim；cron 派发成功上报驱动 loop claim
        // （结算在 forwardCronRunResult，失败转发路径 scheduler 侧不上报）。
        onOffPeakActiveCountChanged: (count) =>
          keepAwakeClaimSources.handleOffPeakActiveCountChanged(count),
        onCronRunDispatched: (info) => keepAwakeClaimSources.handleCronRunDispatched(info),
      });
    } catch (error) {
      logger.error("[cron-scheduler] failed to spawn scheduler process:", error);
    }
  });

  if (process.platform === "win32") {
    // 打包态必须与 NSIS 快捷方式使用同一 AUMID，否则 Shell 把它们当成不同应用。
    // 使用构建期产品身份，不依赖用户机器环境；开发态继续保持独立身份。
    app.setAppUserModelId(
      resolveWindowsAppUserModelIdForFlavor(ACODE_PRODUCT_FLAVOR, { isPackaged: app.isPackaged }),
    );
  }

  applyAppIcon(iconPath);
  if (!loadedBootstrapLocale) {
    currentApplicationLocale = resolveSystemApplicationLocale();
  }
  installFinderOpenFolderWorkflow({
    platform: process.platform,
    locale: currentApplicationLocale,
    homeDir: app.getPath("home"),
    logger,
  });
  await installWindowsOpenFolderContextMenu({
    platform: process.platform,
    executablePath: process.execPath,
    argv: process.argv,
    isDefaultApp: Boolean(process.defaultApp),
    locale: currentApplicationLocale,
    logger,
  });
  try {
    await applyDesktopChromiumNetworkPolicies(session, bootstrapSettings ?? {}, logger);
  } catch (error) {
    logger.warn("[desktop-network] Chromium network policy bootstrap failed:", error);
  }

  await hydratePendingPostUpdateReleaseNotes(mainSettingService);
  logWindowsBundledRuntimeIntegrityDiagnostic();

  // 启动自动更新检查（后台执行，不阻塞主界面）
  // Preview 身份无论连接哪个后端都不自动更新：stable feed 上只分发正式 ACode 安装包，
  // 不向 Preview 渠道提供更新。
  void initAutoUpdater({
    enabled: ACODE_PRODUCT_FLAVOR === "production",
    onBeforeQuitAndInstall: async () => {
      await prepareAppQuit("auto-update quitAndInstall", "update-install");
      if (process.platform === "win32") {
        await prepareWindowsProcessesForUpdateInstall();
      }
      // W1-4：资源锁扫描收口后再按 spawn 台账树杀仍存活的 main 亲手子进程
      // （update-install 收敛面；与实时资源锁扫描互补，那边按句柄扫这边按台账杀）。
      processContainment.sweepOrphanedChildProcesses("update-install");
      // 安装器接管豁免（specs/shutdown-keepawake-containment.md R19）：quitAndInstall 随后
      // spawn 的 NSIS 安装器会进入 spawn 台账；exit 钩子若按崩溃语义 SIGKILL 台账活子进程，
      // 安装器会在拉起后百余毫秒被自己人打死，表现成「点更新重启没反应、版本不变」
      // （2026-10-18 v1.0.0 实机日志实证：Executing pending 安装器 → exit hook killed
      // live children）。孤儿收敛已由上一行 sweep 完成，退出钩子在此让位给安装器。
      processContainment.disableExitSweep("update-install-handoff");
    },
    // W1-4/W1-11：关停注册表 update-install 段（beforeInstall∪stopsChildProcesses
    // 名单，best-effort——失败 warn 不阻断安装，与 onBeforeQuitAndInstall 的文件锁
    // 硬前置不同级）；注册表初始化失败时缺席即跳过（opt-in 安全方向）。
    ...(shutdownTasks ? { shutdownRunner: shutdownTasks } : {}),
    // W1-11 宿主忙碌信号：活跃 agent 会话数（忙碌门控显式 opt-in；聚焦/空闲缺省
    // 信号由 autoUpdater 用 electron API 补齐，specs/update-gates-endpoint-registry.md）。
    hostBusySignals: { getRunningAgentSessionCount },
    settingService: mainSettingService,
    locale: currentApplicationLocale,
    updateFeedSource: resolveUpdateFeedSourceFromStartupConfig({
      argv: process.argv,
      env: process.env,
      // 打包发行版忽略 env/argv 的更新源覆盖（P1-7），仅供开发构建使用。
      isPackaged: app.isPackaged,
    }),
  });

  if (process.platform === "darwin" || process.platform === "win32") {
    app.clearRecentDocuments();
  }

  rebuildMenu();
  configureDockMenu(
    () =>
      getDesktopMenuLabelByLocale(
        currentApplicationLocale,
        desktopMenuMessageIds.dockShowCurrentWindow,
      ),
    () => showCurrentWindowFromDock(primaryWindowCoordinator),
  );
  createWindowsDesktopTray({
    getLocale: () => currentApplicationLocale,
    showCurrentWindow: () =>
      primaryWindowCoordinator.ensurePrimaryWindow("tray-show-current-window"),
    executeDesktopCommand: executeDesktopCommandForApp,
    quitApp: () => {
      markExplicitQuit("tray-quit");
      app.quit();
    },
    logger,
  });

  // W1-5 页内查找（specs/find-in-page.md）：三条 invoke handler（find/stop/end-session）
  // 与平台 IPC 同区域注册；OpenFindInPage 推送面由菜单 F3 项触发
  // （desktopApplicationMenu → requestFindInPageOpen）。
  registerFindInPageIpc({ logger });
  registerPlatformIpcHandlers({
    fetchHelpConfig: readHelpConfig,
    logger,
    // CDP-on-guest pivot：renderer `<webview>` dom-ready 上报 guest webContentsId → attach。
    attachBrowserGuest: (key, webContentsId, options) => {
      const result = browserGuestManager.attachGuest(key, webContentsId, options);
      if (result.ok && options?.windowId !== undefined) {
        embeddedBrowserDialogController.bindGuest(key, webContentsId, options.windowId);
      }
      return result;
    },
    updateBrowserGuestViewport: (tabId, viewport, windowId, desktopZoomFactor) =>
      browserGuestManager.updateViewportFromRenderer(tabId, viewport, windowId, desktopZoomFactor),
    reportBrowserScreenshotSurfaceReady: (windowId, senderWebContentsId, payload) => {
      logger.debug("[browser-screenshot-surface] renderer ready", {
        windowId,
        senderWebContentsId,
        requestId: payload.requestId,
        tabId: payload.tabId,
        webContentsId: payload.webContentsId,
        viewport: payload.viewport,
        surfaceScale: payload.surfaceScale,
      });
      browserScreenshotSurfaceCoordinator.handleReady({
        windowId,
        senderWebContentsId,
        payload,
      });
    },
    browserViewResidencyHandlers: {
      detachBrowserGuest: (key, webContentsId, windowId) =>
        browserGuestManager.detachGuestBeforeReplacement(key, webContentsId, windowId),
      closeBrowserTab: (payload) => browserGuestManager.closeTabFromRenderer(payload),
      reportBrowserTabResidency: (payload) => browserGuestManager.reportResidency(payload),
      acknowledgeBrowserTabSuspend: (payload) => browserGuestManager.acknowledgeSuspend(payload),
      ensureBrowserTabResident: (payload) =>
        browserGuestManager.ensureResidentFromRenderer(payload),
      restoreBrowserTabs: (payload) => browserGuestManager.restoreTabs(payload),
    },
    applyApplicationLocale: async (locale) => {
      currentApplicationLocale = locale;
      windowsCuaOperationIndicator.refreshContent();
      rebuildMenu();
      for (const win of getApplicationWindowsExcludingCuaIndicator()) {
        if (!win.isDestroyed()) {
          win.webContents.send(PlatformChannels.ApplicationLocaleChanged, currentApplicationLocale);
        }
      }
      installFinderOpenFolderWorkflow({
        platform: process.platform,
        locale: currentApplicationLocale,
        homeDir: app.getPath("home"),
        logger,
      });
      // Windows Explorer 右键菜单是注册表持久项，renderer 切换语言不会自动刷新。
      // 这里跟 macOS Finder Service 一样在 locale 变化时重写菜单文案，避免继续显示旧语言。
      await installWindowsOpenFolderContextMenu({
        platform: process.platform,
        executablePath: process.execPath,
        argv: process.argv,
        isDefaultApp: Boolean(process.defaultApp),
        locale: currentApplicationLocale,
        logger,
      });
      configureDockMenu(
        () =>
          getDesktopMenuLabelByLocale(
            currentApplicationLocale,
            desktopMenuMessageIds.dockShowCurrentWindow,
          ),
        () => showCurrentWindowFromDock(primaryWindowCoordinator),
      );
    },
    focusWorkspaceInExistingWindow: (path, extra) =>
      focusWorkspaceInExistingWindow(path, windowWorkspaceMap, extra),
    windowWorkspaceMap,
    windowUnreadCountMap,
    resolveSystemLocale: resolveSystemApplicationLocale,
    currentApplicationLocale: () => currentApplicationLocale,
    executeDesktopCommand: executeDesktopCommandForApp,
    acknowledgePostUpdateReleaseNotes: (version) =>
      acknowledgePostUpdateReleaseNotes(version, mainSettingService),
    syncActiveTaskSession: (windowId, sessionId) =>
      cuaPipFocusRouter.updateActiveSession(windowId, sessionId),
    syncTaskRealtimeWorkspaceKeys: (windowId, workspaceKeys) => {
      const hostId = windowTaskRealtimeHostIdMap.get(windowId);
      if (hostId) {
        taskRealtimeBus.updateHostWorkspaceKeys(hostId, workspaceKeys);
      }
    },
    getUpdateState: getAutoUpdaterState,
    openUpdateStatusWindow,
    getAutoUpdatePreferences,
    setAutoDownloadAndInstallUpdates,
    getDesktopSessionActivity: () => ({
      runningAgentSessionCount: getRunningAgentSessionCount(),
    }),
    syncAppSettings: syncImmediateAppSettings,
    setShortcutRecordingActive,
    deviceMid,
    sitePermissionController: embeddedBrowserSitePermissionController,
  });
  registerRemoteIpcHandlers({
    logger,
    createRemoteWorkspaceSession: remoteSessionManager.createRemoteWorkspaceSession,
    disposeRemoteWorkspaceSession: remoteSessionManager.disposeRemoteWorkspaceSession,
    cancelPendingRemoteWorkspaceSessionsForWindow:
      remoteSessionManager.cancelPendingRemoteWorkspaceSessionsForWindow,
    bindRemoteWorkspaceSessionContext: remoteSessionManager.bindRemoteWorkspaceSessionContext,
    confirmRendererAttachmentReady: remoteSessionManager.confirmRendererAttachmentReady,
    respondSSHHostKeyChallenge: remoteSessionManager.respondSSHHostKeyChallenge,
    isDockerDaemonAvailable,
    listAvailableWSLDistros,
    listAvailableDockerContainers,
    listSSHConfigAliases,
  });

  // 本地未打包 dev 构建（app.isPackaged === false）必须跳过远端强制升级 gate。
  // 原因：force-update gate 只看 ACODE_ENV === "production"，但 dev 构建（如 dev:desktop:cua
  // 连真实后端测 computer use）虽指向 production 后端，版本号却滞后于线上 release（feature
  // 分支不 bump 版本），会被 release minimalVersion 误判为"需强制升级"而启动秒退。force-update
  // 是面向打包发布客户端的安全门，对未打包 dev 运行时无意义。打包版 app.isPackaged === true，
  // gate 照常生效，对真实用户零影响。
  const skipForceUpdateForLocalDevRuntime = !app.isPackaged;
  const forceUpdateGuardResult =
    ACODE_PRODUCT_FLAVOR === "production" && !skipForceUpdateForLocalDevRuntime
      ? await maybeBlockStartupForForceUpdate({
          locale: currentApplicationLocale,
          logger,
          endpointOrigin: await resolveCurrentACodeEndpointOrigin(),
          onBlocked: () => {
            forceUpdateMainWindowCreationBlocked = true;
          },
        })
      : { blocked: false };
  if (ACODE_PRODUCT_FLAVOR !== "production") {
    logger.info("[force-update] Preview 跳过远端强制升级检查");
  } else if (skipForceUpdateForLocalDevRuntime) {
    logger.info("[force-update] 本地 dev 构建（未打包）跳过远端强制升级检查");
  }
  if (forceUpdateGuardResult.blocked) {
    return;
  }

  logger.info("[startup] 创建主窗口");
  await primaryWindowCoordinator.ensurePrimaryWindow("app-ready");

  const primaryWindow = getApplicationWindowsExcludingCuaIndicator()[0];
  if (primaryWindow) {
  }

  // 启动后检测 CPU 架构是否匹配（如 Apple 芯片误装 x64 版本经 Rosetta 转译运行），
  // 命中后异步弹框提示安装原生架构版本，不阻塞主界面。
  void maybeWarnArchitectureMismatch({
    locale: currentApplicationLocale,
    logger,
    parentWindow: getApplicationWindowsExcludingCuaIndicator()[0] ?? null,
    icon: nativeImage.createFromPath(iconPath),
  }).catch((error) => {
    logger.warn("[architecture] 架构检测弹框失败:", error);
  });

  const protocolUrl = extractDeepLinkUrlFromArgs(process.argv);
  if (startupDeepLinkConsumptionGate.shouldHandleReadyProtocolUrl(protocolUrl)) {
    handleDeepLink(protocolUrl, logger, {
      confirmationCopy: resolveExternalWorkspaceConfirmationCopy(),
      resolveApplicationWindow: () => getApplicationWindowsExcludingCuaIndicator()[0] ?? null,
    });
  }
});

app.on("browser-window-created", (_, win) => {
  const windowWebContentsId = asWebContentsId(win.webContents.id);
  // W1-6 unresponsive 聚合报告（specs/main-stall-diagnostics.md R12）：一次
  // unresponsive → 恰一条结构化日志（surface 分类 + main RSS + 窗口可见性 +
  // presence 快照 + 60s 内最近 stall 归因 + 内容桶 + print() 假死归因）。
  // 不外发遥测（no-telemetry 边界），不自动 kill/reload（杀 renderer 是产品行为）。
  // 窗口类型 hint 由 main 按窗口身份给出（update-status/cua-indicator/main）。
  win.webContents.on("unresponsive", () => {
    const winDestroyed = win.isDestroyed();
    const wcDestroyed = winDestroyed || win.webContents.isDestroyed();
    unresponsiveReporter.handleUnresponsive({
      webContentsId: windowWebContentsId,
      surfaceHint: {
        windowKind: winDestroyed
          ? null
          : win === updateStatusWindow
            ? "update-status"
            : windowsCuaOperationIndicator.ownsWindow(win)
              ? "cua-indicator"
              : "main",
        // URL 只用于 main 窗的 login 细分；wc 已销毁时取不到传 null（不猜测）。
        url: wcDestroyed ? null : win.webContents.getURL(),
      },
      window: winDestroyed
        ? null
        : {
            visible: win.isVisible(),
            minimized: win.isMinimized(),
            focused: win.isFocused(),
          },
    });
  });
  // print() 原生对话框不可能跨导航存活：主帧导航即清该 wc 的守卫账本。
  win.webContents.on("did-start-navigation", () => {
    printCallGuard.clearForWebContents(windowWebContentsId);
  });
  win.webContents.on("did-navigate", () => {
    printCallGuard.clearForWebContents(windowWebContentsId);
  });
  // webContents 销毁清内容面包屑缓存（归因事实随文档失效）。
  win.webContents.on("destroyed", () => {
    contentBreadcrumbRegistry.clear(windowWebContentsId);
  });
  win.on("closed", () => {
    browserScreenshotSurfaceCoordinator.handleWindowDestroyed(win.id);
    browserGuestManager.closeWindow(win.id);
    windowWorkspaceMap.delete(asWindowId(win.id));
    windowTaskRealtimeHostIdMap.delete(asWindowId(win.id));
    if (windowUnreadCountMap.delete(asWindowId(win.id))) {
      syncApplicationUnreadBadge(windowUnreadCountMap);
    }
    // Electron 进入 closed 回调时，win.webContents 可能已经被销毁。
    // 之前这里现取 win.webContents.id，会在关窗收尾阶段抛出 "Object has been destroyed"。
    // 改为在窗口创建时缓存 webContents id，确保清理 OAuth 路由时不再访问已销毁对象。
    clearOAuthRoutesForWindow(windowWebContentsId);
    // 录制中关窗/崩溃时 renderer 不会发复位 IPC，这里按发起 webContents 复位录制态，
    // 防止菜单 accelerator 被永久摘除。
    resetShortcutRecordingForWebContents(windowWebContentsId);
  });
  // 渲染进程崩溃但窗口存活时 closed 不会触发，崩溃路径同样按 owner 复位
  // （owner 不匹配时天然幂等）。
  win.webContents.on("render-process-gone", () => {
    resetShortcutRecordingForWebContents(windowWebContentsId);
  });
});
app.on("window-all-closed", () => {
  if (process.platform === "darwin") {
    // macOS: keep app running when all windows are closed
    return;
  }

  app.quit();
});
app.on("before-quit", (event) => {
  // Windows 最后窗口关闭会在 close 阶段提前确认并标记 forceQuit；
  // macOS 的 Cmd+Q / 菜单退出不会走该窗口关闭确认，必须在 before-quit 保留应用级确认兜底。
  if (!forceQuitRef.current && shouldConfirmAppQuit() && !confirmAppQuit()) {
    event.preventDefault();
    // 托盘退出等显式退出如果被确认框取消，不能继续保留 explicitQuit。
    // 否则用户下一次点 Windows 关闭按钮会绕过“隐藏到托盘”设置，误触发完整退出路径。
    explicitQuitRef.current = false;
    return;
  }

  if (!hasPreparedAppQuit) {
    localMediaPreviewPathRegistry.clear();
    event.preventDefault();
    // W1-4：命名任务注册表（逐 handler 计时 + 证据落盘 + 看门狗 arm）与既有 Host
    // 清理屏障并行——两者无关闭依赖；runShutdown 自带 in-flight 去重与超时 abort
    // （abort 只停止等待不取消 handler），注册表缺席（初始化失败）时跳过。
    void Promise.all([
      prepareAppQuit("app-before-quit"),
      shutdownTasks?.runShutdown("normal", { reason: "app-before-quit" }),
    ]).finally(() => {
      const remainingWindows = getApplicationWindowsExcludingCuaIndicator();
      logger.info(
        `[app-quit] preparation finished, resuming quit with windows=${remainingWindows.length}`,
      );
      // ChromeDriver 关闭最后一个 renderer 后才触发 app.quit 时，
      // 第一次 before-quit 会被异步 host 清理拦截；清理完成时窗口可能仍处于
      // closing 状态，此时重入 app.quit 会被 Electron 忽略，ChromeDriver 会等待
      // 约 70 秒。这里把最后一次退出绑定到真实 closed 事件，不依赖超时猜测。
      if (remainingWindows.length === 0) {
        exitPreparedApp("no-windows-after-preparation");
        return;
      }

      let exitRequested = false;
      const exitAfterLastWindowClosed = () => {
        if (exitRequested || getApplicationWindowsExcludingCuaIndicator().length > 0) {
          return;
        }
        exitRequested = true;
        logger.info("[app-quit] all windows closed after preparation, exiting app");
        exitPreparedApp("all-windows-closed-after-preparation");
      };
      for (const win of remainingWindows) {
        win.once("closed", exitAfterLastWindowClosed);
      }
      app.quit();
    });
  }
});
app.on("activate", () => {
  void primaryWindowCoordinator.ensurePrimaryWindow("app-activate");
});
