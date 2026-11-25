// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；B1-a 无 plugins/readUserOptions（CLI 查询随 B1-c 评估），
// settings.get 走 plugins/list 的非敏感值路径；settings.update 随 P4（spec §10）。
import type { Event, IDisposable } from "@acode/rpc";
import type { V4PluginUserConfigOption } from "@acode/shared/acode-protocol-v4";
import { ExtensionError, type ExtensionSettings } from "@acode/shared/extension-host";
import type { ServiceLogger } from "#src/logger/serviceLogger.js";
import type { IPluginManagementService } from "#src/plugins/pluginManagement.js";

// 插件设置后端（能力 settings.get / settings.onDidChange）：
// - 值来自 plugins/list（user 视图）：清单默认值（非敏感键）⊕ configuredOptions（已过滤敏感值）。
// - 只把调用方自己插件的值交出去（网关注入插件 id）。
// - 变更信号来自插件管理服务的成功返回（configure / reset_config，user scope），不监听文件。
// 日志里没有任何值，只有插件 id 与键数。

export interface SettingsBackendDeps {
  pluginManagement: Pick<IPluginManagementService, "listPlugins" | "configurePlugin">;
  /** 读用户级插件清单用的本地目录（与静态表同一个）。 */
  inventoryWorkspacePath: string;
  logger: Pick<ServiceLogger, "info" | "warn">;
}

export interface SettingsBackend {
  get(pluginId: string): Promise<ExtensionSettings>;
  /** 只推给该插件的订阅者；订阅后不推初始值。 */
  onDidChange(pluginId: string): Event<ExtensionSettings>;
  /** 该插件的 user 层设置保存或重置成功：有订阅者时读一次当前值并推送。按调用顺序串行。 */
  notifyChanged(pluginId: string): void;
  dispose(): void;
}

export function createSettingsBackend(deps: SettingsBackendDeps): SettingsBackend {
  const listeners = new Map<string, Set<(settings: ExtensionSettings) => void>>();
  let notifyChain: Promise<void> = Promise.resolve();
  let disposed = false;

  const get = async (pluginId: string): Promise<ExtensionSettings> => {
    const result = await deps.pluginManagement.listPlugins({
      workspacePath: deps.inventoryWorkspacePath,
      configScope: "user",
    });
    const plugin = result.plugins.find((candidate) => candidate.id === pluginId);
    if (!plugin) throw new ExtensionError("internal", `plugin is not installed: ${pluginId}`);
    const values: ExtensionSettings["values"] = {};
    const config: Record<string, V4PluginUserConfigOption> = plugin.userConfig ?? {};
    for (const [key, option] of Object.entries(config)) {
      if (option.sensitive !== true && option.default !== undefined) values[key] = option.default;
    }
    return { values: { ...values, ...plugin.configuredOptions } };
  };

  return {
    get,
    onDidChange: (pluginId) =>
      ((listener: (settings: ExtensionSettings) => void): IDisposable => {
        let set = listeners.get(pluginId);
        if (!set) {
          set = new Set();
          listeners.set(pluginId, set);
        }
        set.add(listener);
        return {
          dispose() {
            const current = listeners.get(pluginId);
            current?.delete(listener);
            if (current?.size === 0) listeners.delete(pluginId);
          },
        };
      }) satisfies Event<ExtensionSettings>,
    notifyChanged(pluginId) {
      if (disposed) return;
      // 串行：先读值再推，后一次排在前一次之后，订阅者最后收到的总是最新的值。
      notifyChain = notifyChain.then(async () => {
        const subscribers = listeners.get(pluginId);
        if (disposed || !subscribers?.size) {
          deps.logger.info(undefined, `settings changed plugin=${pluginId} subscribers=0`);
          return;
        }
        const settings = await get(pluginId).catch(() => null);
        if (!settings || disposed) return;
        const current = [...(listeners.get(pluginId) ?? [])];
        deps.logger.info(
          undefined,
          `settings changed plugin=${pluginId} keys=${Object.keys(settings.values).length} subscribers=${current.length}`,
        );
        for (const listener of current) listener(settings);
      });
    },
    dispose() {
      disposed = true;
      listeners.clear();
    },
  };
}
