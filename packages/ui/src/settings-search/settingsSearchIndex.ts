// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: 索引按 ACode 的设置页键表重写（上游 40+ 条对应上游设置项）；`id` 即 i18n 键，
// 同时作为定位 id（`useSettingsSearchTarget`）。只登记当前 ACode 设置页里真实存在、且设置了
// `data-settings-search-id` 的行；其余分区由 SettingsSearch 运行时生成分区级入口。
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
  // general（GeneralSectionContent）
  { id: "settings.locale", section: "general", description: "settings.localeDescription", visibility: "all" },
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
  // appearance（settingsCodePreview）
  { id: "settings.interfaceMode", section: "appearance", description: "settings.interfaceMode.description", visibility: "all" },
  { id: "settings.themeMode", section: "appearance", description: "settings.themeModeDescription", visibility: "all" },
  { id: "settings.uiFontSize", section: "appearance", description: "settings.uiFontSizeDescription", visibility: "all" },
  { id: "settings.density", section: "appearance", description: "settings.densityDescription", visibility: "all" },
  { id: "settings.reduceMotion", section: "appearance", description: "settings.reduceMotionDescription", visibility: "all" },
  // browser（BrowserSettingsSection / FileTreeHtmlOpenSetting）
  { id: "settings.browser.htmlClickOpensBrowser", section: "browser", description: "settings.browser.htmlClickOpensBrowserDescription", visibility: "all" },
];

export type SettingsSearchId = (typeof SETTINGS_SEARCH_ITEMS)[number]["id"];
