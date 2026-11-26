// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；会话动作按会话身份登记，供插件 UI 发送后续消息。
import {
  buildPluginUiSessionKey,
  type PluginUiSessionActions,
  type PluginUiSessionScope,
} from "../contract.js";

const actionsBySession = new Map<string, PluginUiSessionActions>();

export function registerPluginUiSessionActions(
  target: PluginUiSessionScope,
  actions: PluginUiSessionActions,
): () => void {
  const key = buildPluginUiSessionKey(target);
  actionsBySession.set(key, actions);
  return () => {
    if (actionsBySession.get(key) === actions) actionsBySession.delete(key);
  };
}

export function getPluginUiSessionActions(
  target: PluginUiSessionScope,
): PluginUiSessionActions | null {
  return actionsBySession.get(buildPluginUiSessionKey(target)) ?? null;
}
