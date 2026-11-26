// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；沙箱传输/承载面与会话动作绑定的共用入口。
export { createPluginUiMessagePortTransport } from "./adapters/messagePortTransport.js";
export { createPluginUiPagePlane } from "./adapters/pluginUiPagePlane.js";
export { readPluginUiStyleVariables } from "./adapters/readPluginUiStyleVariables.js";
export {
  sandboxPages,
  onSandboxPageRemoved,
  type SandboxPageOwner,
} from "./adapters/sandboxPageOwners.js";
export {
  getPluginUiSessionActions,
  registerPluginUiSessionActions,
} from "./adapters/pluginUiSessionActions.js";
/** 页面层的纯构造：Gen UI 与扩展视图共用同一份 hostContext 与能力声明。 */
export { buildPluginUiHostContext } from "./domain/buildPluginUiHostContext.js";
export { buildPluginUiHostCapabilities } from "./domain/buildPluginUiHostCapabilities.js";
