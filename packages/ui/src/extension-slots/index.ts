// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；B1-b 公开面。
export * from "./contract.js";
export { getExtensionSlotsStore, reduceContributionsMessage, reduceStaticTable } from "./app/extensionSlotsStore.js";
export { buildFileViewerTab, selectFileViewer } from "./domain/slotSelectors.js";
export type { ExtensionSlotsState } from "./app/extensionSlotsStore.js";
export * from "./adapters/extensionViewsContext.js";
export { ExtensionViewsProvider } from "./adapters/ExtensionViewsProvider.js";
export {
  useExtensionGrantsService,
  useExtensionGrantsState,
  useExtensionGrantState,
  useFormatGrants,
  useRequestExtensionGrant,
  useExtensionGrantRequests,
  useSetExtensionNotifications,
  useRevokeExtensionGrant,
  useConfirmExtensionEnable,
  useDecideExtensionActivation,
  useExtensionRecentActions,
} from "./adapters/useExtensionGrants.js";
export { useExtensionLogs } from "./adapters/useExtensionLogs.js";
export { useFileViewerRouter } from "./adapters/useFileViewerRouter.js";
export { useExtensionReporter } from "./adapters/useExtensionReporter.js";
export {
  useExtensionsService,
  useExtensionViewsService,
  useExtensionSlotsState,
  useReloadExtensions,
  useComposerStatusSlot,
  useExtensionLauncher,
  useNavPrimarySlot,
} from "./adapters/useExtensionSlots.js";
export { ComposerStatusSlot } from "./components/ComposerStatusSlot.js";
export { ExtensionLauncherSection } from "./components/ExtensionLauncherSection.js";
export { ExtensionLogsPane } from "./components/ExtensionLogsPane.js";
export { ExtensionLogsSection } from "./components/ExtensionLogsSection.js";
export { ExtensionPermissionsSection } from "./components/ExtensionPermissionsSection.js";
export { NavPrimarySlot } from "./components/NavPrimarySlot.js";
export { ExtensionViewPane } from "./components/ExtensionViewPane.js";
