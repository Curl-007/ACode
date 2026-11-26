// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: 索引按 ACode 的设置页键表重写；`id` 即 i18n 键，同时作为定位 id
// （`useSettingsSearchTarget`）。只登记当前 ACode 设置页里真实存在、且设置了
// `data-settings-search-id` 的行；其余分区由 SettingsSearch 运行时生成分区级入口。
//
// 两处必须同时成立，否则搜索会「跳得到分区、高亮不到行」：
//   1. 本表有条目；2. 对应 `SettingsRow` 传了同一个 `searchId`。
// `packages/ui/test/settingsSearch.test.ts` 双向守护这两点（索引 → 分区真实存在；
// 源码 searchId → 索引有条目），新增行时两边一起改。
import type { SettingsSectionId } from "@/lib/settingsNavigation.js";

export interface SettingsSearchAvailability {
  desktop: boolean;
  windowsDesktop: boolean;
  workflow: boolean;
  computerUse: boolean;
}

export type SettingsSearchVisibility = "all" | "desktop" | "windowsDesktop";

export interface SettingsSearchItem {
  /** 翻译键，也是行定位 id。 */
  id: string;
  section: SettingsSectionId;
  description: string;
  visibility: SettingsSearchVisibility;
}

// 翻译 key 同时作为稳定定位 id；索引只描述入口，不持有任何配置值。
export const SETTINGS_SEARCH_ITEMS: readonly SettingsSearchItem[] = [
  // ── general（GeneralSectionContent）──
  { id: "settings.locale", section: "general", description: "settings.localeDescription", visibility: "all" },
  { id: "settings.interfaceMode", section: "general", description: "settings.interfaceMode.description", visibility: "all" },
  { id: "settings.nativeSearchEnhancements", section: "general", description: "settings.nativeSearchEnhancementsDescription", visibility: "all" },
  { id: "settings.terminalProfile", section: "general", description: "settings.terminalProfileDescription", visibility: "desktop" },
  { id: "settings.terminalFontFamily", section: "general", description: "settings.terminalFontFamilyDescription", visibility: "desktop" },
  { id: "settings.integratedTerminalShell", section: "general", description: "settings.integratedTerminalShellDescription", visibility: "windowsDesktop" },
  { id: "settings.httpProxy", section: "general", description: "settings.httpProxyDescription", visibility: "all" },
  { id: "settings.httpProxyNoProxy", section: "general", description: "settings.httpProxyNoProxyDescription", visibility: "all" },
  { id: "settings.httpProxyCaCertPath", section: "general", description: "settings.httpProxyCaCertPathDescription", visibility: "all" },
  { id: "settings.desktopChromiumHardwareAcceleration", section: "general", description: "settings.desktopChromiumHardwareAccelerationDescription", visibility: "desktop" },
  { id: "settings.receivePreviewUpdates", section: "general", description: "settings.receivePreviewUpdatesDescription", visibility: "desktop" },
  { id: "settings.autoDownloadAndInstallUpdates", section: "general", description: "settings.autoDownloadAndInstallUpdatesDescription", visibility: "desktop" },
  { id: "settings.notification", section: "general", description: "settings.notificationDescription", visibility: "desktop" },
  { id: "settings.notificationSound", section: "general", description: "settings.notificationSoundDescription", visibility: "desktop" },
  { id: "settings.closeToTrayOnWindows", section: "general", description: "settings.closeToTrayOnWindowsDescription", visibility: "windowsDesktop" },
  { id: "settings.keepAwakeWhileRunning", section: "general", description: "settings.keepAwakeWhileRunningDescription", visibility: "desktop" },
  { id: "settings.supportBundle.title", section: "general", description: "settings.supportBundle.description", visibility: "desktop" },
  // Agent 行为（本仓并入「常规」；上游是独立 agentBehavior 分区）
  { id: "settings.acodeInteractionBehavior", section: "general", description: "settings.acodeInteractionBehaviorDescription", visibility: "all" },
  { id: "settings.askUserQuestionAutoResolution", section: "general", description: "settings.askUserQuestionAutoResolutionDescription", visibility: "all" },
  { id: "settings.botPermissionLocalApproval", section: "general", description: "settings.botPermissionLocalApprovalDescription", visibility: "desktop" },
  { id: "settings.modelIoFullRetention", section: "general", description: "settings.modelIoFullRetentionDescription", visibility: "all" },
  { id: "settings.messageStreamShowReasoning", section: "general", description: "settings.messageStreamShowReasoningDescription", visibility: "all" },
  { id: "settings.messageStreamShowTodos", section: "general", description: "settings.messageStreamShowTodosDescription", visibility: "all" },
  { id: "settings.usageStatusbar.title", section: "general", description: "settings.usageStatusbar.description", visibility: "all" },
  { id: "settings.toolGroupingExplore", section: "general", description: "settings.toolGroupingExploreDescription", visibility: "all" },
  { id: "settings.toolGroupingTerminal", section: "general", description: "settings.toolGroupingTerminalDescription", visibility: "all" },
  { id: "settings.toolGroupingChanges", section: "general", description: "settings.toolGroupingChangesDescription", visibility: "all" },
  { id: "settings.taskAutoArchive", section: "general", description: "settings.taskAutoArchiveDescription", visibility: "all" },
  { id: "settings.taskAutoArchiveDays", section: "general", description: "settings.taskAutoArchiveDaysDescription", visibility: "all" },
  { id: "settings.dataBaseDir", section: "general", description: "settings.dataBaseDirDescription", visibility: "desktop" },
  { id: "settings.onboarding", section: "general", description: "settings.onboardingDescription", visibility: "desktop" },
  // ── appearance（AppearanceSectionContent / settingsCodePreview）──
  { id: "settings.themeMode", section: "appearance", description: "settings.themeModeDescription", visibility: "all" },
  { id: "settings.uiFontSize", section: "appearance", description: "settings.uiFontSizeDescription", visibility: "all" },
  { id: "settings.fontSmoothing", section: "appearance", description: "settings.fontSmoothingDescription", visibility: "desktop" },
  { id: "settings.density", section: "appearance", description: "settings.densityDescription", visibility: "all" },
  { id: "settings.textSize", section: "appearance", description: "settings.textSizeDescription", visibility: "all" },
  { id: "settings.reduceMotion", section: "appearance", description: "settings.reduceMotionDescription", visibility: "all" },
  { id: "settings.lightTheme", section: "appearance", description: "settings.lightThemeDescription", visibility: "all" },
  { id: "settings.darkTheme", section: "appearance", description: "settings.darkThemeDescription", visibility: "all" },
  { id: "settings.showLineNumbers", section: "appearance", description: "settings.showLineNumbersDescription", visibility: "all" },
  { id: "settings.wrapLongLines", section: "appearance", description: "settings.wrapLongLinesDescription", visibility: "all" },
  { id: "settings.fontSize", section: "appearance", description: "settings.fontSizeDescription", visibility: "all" },
  // ── browser（BrowserSettingsSection / FileTreeHtmlOpenSetting）──
  { id: "settings.browser.control.title", section: "browser", description: "settings.browser.control.description", visibility: "all" },
  { id: "settings.browser.import.title", section: "browser", description: "settings.browser.import.description", visibility: "all" },
  { id: "settings.embeddedBrowserAllowInsecureCertificates", section: "browser", description: "settings.embeddedBrowserAllowInsecureCertificatesDescription", visibility: "all" },
  { id: "settings.browser.clearCache.title", section: "browser", description: "settings.browser.clearCache.description", visibility: "all" },
  { id: "settings.browser.clearAll.title", section: "browser", description: "settings.browser.clearAll.description", visibility: "all" },
  { id: "settings.browser.htmlClickOpensBrowser", section: "browser", description: "settings.browser.htmlClickOpensBrowserDescription", visibility: "all" },
  // ── memory ──
  { id: "settings.memory.workspaceMemory", section: "memory", description: "settings.memoryDescription", visibility: "all" },
  // ── computerUse ──
  { id: "settings.computerUse.toggleLabel", section: "computerUse", description: "settings.computerUse.toggleDescription", visibility: "all" },
  { id: "settings.computerUse.composerEntry.label", section: "computerUse", description: "settings.computerUse.composerEntry.description", visibility: "all" },
  // ── taskDefaults（TaskDefaultsSection）──
  { id: "settings.taskDefaults.reasoningPick", section: "taskDefaults", description: "settings.taskDefaults.reasoningPickDescription", visibility: "all" },
  { id: "settings.taskDefaults.enabled", section: "taskDefaults", description: "settings.taskDefaults.enabledDescription", visibility: "all" },
  { id: "settings.taskDefaults.mode", section: "taskDefaults", description: "settings.taskDefaults.modeDescription", visibility: "all" },
  { id: "settings.taskDefaults.model", section: "taskDefaults", description: "settings.taskDefaults.modelDescription", visibility: "all" },
  { id: "settings.taskDefaults.reasoningLevel", section: "taskDefaults", description: "settings.taskDefaults.reasoningLevelDescription", visibility: "all" },
  { id: "settings.taskDefaults.speed", section: "taskDefaults", description: "settings.taskDefaults.speedDescription", visibility: "all" },
];

export type SettingsSearchId = (typeof SETTINGS_SEARCH_ITEMS)[number]["id"];
