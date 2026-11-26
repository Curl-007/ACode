// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；B5-b 沙箱 main 侧公开面。
export {
  PLUGIN_SANDBOX_PARTITION_PREFIX,
  PLUGIN_SANDBOX_PLUGIN_HOST_PREFIX,
  PLUGIN_SANDBOX_SCHEME,
  PLUGIN_SANDBOX_SHELL_HOST_PREFIX,
  PluginSandboxQuotaError,
  buildPluginSandboxPartition,
  buildPluginSandboxPluginOrigin,
  buildPluginSandboxShellUrl,
  type PluginSandboxRecord,
  type PluginSandboxRegistryPort,
} from "./contract.js";
export {
  PLUGIN_SANDBOX_CSP_HOST_SAFE_ID,
  PLUGIN_SANDBOX_PERMISSIONS_POLICY,
  PLUGIN_SANDBOX_SHELL_CSP,
  buildPluginSandboxCsp,
  buildPluginSandboxPermissionsPolicy,
} from "./csp.js";
export {
  PLUGIN_SANDBOX_USER_GESTURE_TTL_MS,
  createPluginSandboxRegistry,
  type CreatePluginSandboxRegistryOptions,
} from "./registry.js";
export {
  createPluginSandboxPermissionGate,
  type PluginSandboxPermissionGate,
} from "./permissionGate.js";
export {
  decidePluginSandboxPermission,
  formatPluginSandboxPermissionDialogText,
  isPluginSandboxPermissionGranted,
  readPluginSandboxIdFromPluginUrl,
  resolvePluginSandboxCheckedPermission,
  resolvePluginSandboxRequestedPermissions,
} from "./permissions.js";
export {
  PLUGIN_SANDBOX_ALIAS_SCRIPT_FILE,
  PLUGIN_SANDBOX_ALIAS_SCRIPT_PATH,
  PLUGIN_SANDBOX_PRIVILEGED_SCHEME,
  PLUGIN_SANDBOX_SHELL_HTML_FILE,
  createPluginSandboxProtocolHandler,
  injectPluginSandboxAliasScript,
  injectPluginSandboxInitialTheme,
  installPluginSandboxProtocol,
  parsePluginSandboxUrl,
  uninstallPluginSandboxProtocol,
  type PluginSandboxAssetSource,
  type PluginSandboxInitialTheme,
  type PluginSandboxProtocolHost,
  type PluginSandboxRequestTarget,
} from "./protocol.js";
export {
  attachPluginSandboxGuest,
  configurePluginSandboxGuest,
  isPluginFrameNavigation,
  isPluginSandboxSrc,
  type PluginSandboxGuestDecision,
} from "./guestPolicy.js";
export { preparePluginSandboxSession } from "./session.js";
export { sandboxCaptureSchema, scaleCaptureRect } from "./capture.js";
export {
  getPluginSandboxHost,
  installPluginSandboxHost,
  type PluginSandboxHost,
} from "./host.js";
export {
  handlePluginSandboxRegisterRequest,
  type PluginSandboxRegisterRequest,
  type PluginSandboxRegisterResult,
} from "./hostRegisterRelay.js";
export { bindPluginSandboxRegisterHost } from "./windowRegisterRelay.js";
