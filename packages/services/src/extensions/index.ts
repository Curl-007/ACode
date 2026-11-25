// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；B1-a 公开面（spec: extension-host-port.md §10）。
// 浏览器安全不变量：本 barrel 只放 descriptor 与类型（renderer 经 services 根 barrel 可达）；
// Host 侧实现（windowHostExtensions/viewRelay/settingsBackend 等含 node: 导入）
// 只经各自文件深引，不进本 barrel（spec: session-module-boundary.md）。
export * from "./contract.js";
export * from "./views/contract.js";
export * from "./grants/contract.js";
export type {
  WindowHostExtensions,
  WindowHostExtensionsDeps,
} from "./windowHostExtensions.js";
export type { EnvState } from "./envState.js";
export type { WorkbenchState } from "./workbenchState.js";
export type { SettingsBackend, SettingsBackendDeps } from "./settingsBackend.js";
export type { ExtensionViewRelay } from "./viewRelay.js";
