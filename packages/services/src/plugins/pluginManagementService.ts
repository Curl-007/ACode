// 设置页插件管理薄服务实现——plugins/* 旧协议词的唯一 host 侧消费点。
// 插件安装/市场/启停的事实源在 acode-cli 进程（读写 ~/.acode 插件目录并热更新
// 运行态），host 无副本，故实现保持 agent 协议往返；收敛价值在 UI 层不再直触
// IACodeAgentService，词表消费面从 UI 散点收拢到本文件一处。
import { ACODE_OFFICIAL_PLUGIN_MARKETPLACE_ID, isOfficialServiceEnabled } from "@acode/shared";
import type { IACodeAgentService } from "../acode-agent/acodeAgent.js";
import type { IPluginManagementService } from "./pluginManagement.js";

/** 插件管理变更成功的信号（Window Host 侧，上游 v4 B1 extensions 重读静态表的触发源）。 */
export interface PluginMutationSucceededEvent {
  /** install、uninstall、update、restore、configure、reset_config、enable、disable、source_* 等。 */
  action: string;
  pluginId?: string;
  scope?: "user" | "workspace";
}

interface PluginManagementServiceDependencies {
  /**
   * 插件清单「变了」的 Window Host 侧信号：安装、卸载、启停、配置等变更成功返回后调用。
   * 扩展进程据此重读插件清单（spec: extension-host-port.md §6）；配置与重置还通知该插件的
   * settings.onDidChange。dryRun 不触发。
   */
  onMutationSucceeded?: (event: PluginMutationSucceededEvent) => void;
  acodeAgentService: Pick<
    IACodeAgentService,
    | "listPlugins"
    | "getPluginReferenceCatalog"
    | "resolveSuggestedPluginReference"
    | "onDynamicPluginOperationProgress"
    | "getPluginsOverview"
    | "addPluginMarketplace"
    | "removePluginMarketplace"
    | "updatePluginMarketplace"
    | "installPlugin"
    | "cancelPluginOperation"
    | "uninstallPlugin"
    | "updatePlugin"
    | "restoreBuiltinPlugin"
    | "configurePlugin"
    | "resetPluginConfig"
    | "validatePlugin"
    | "describePlugin"
    | "setPluginEnabled"
  >;
}

export function createPluginManagementService(
  dependencies: PluginManagementServiceDependencies,
): IPluginManagementService {
  const agent = dependencies.acodeAgentService;
  // 变更成功信号（上游 v4 B1）：扩展静态表重读与 settings.onDidChange 的唯一触发源。
  // dryRun 不触发；pluginId 取参数里的 pluginId ?? pluginName（uninstall 两者都可能有）。
  const notify = (
    action: string,
    params: { pluginId?: string; pluginName?: string; scope?: "user" | "workspace" },
  ) => {
    const pluginId = params.pluginId ?? params.pluginName;
    dependencies.onMutationSucceeded?.({
      action,
      ...(pluginId ? { pluginId } : {}),
      ...(params.scope ? { scope: params.scope } : {}),
    });
  };
  const mutated = <P extends { dryRun?: boolean; pluginId?: string; pluginName?: string; scope?: "user" | "workspace" }, R>(
    action: string,
    run: (params: P) => Promise<R>,
  ) =>
    async (params: P): Promise<R> => {
      const result = await run(params);
      if (!params.dryRun) notify(action, params);
      return result;
    };
  return {
    listPlugins: (params) => agent.listPlugins(params),
    getPluginReferenceCatalog: (params) => agent.getPluginReferenceCatalog(params),
    resolveSuggestedPluginReference: (params) => agent.resolveSuggestedPluginReference(params),
    onDynamicPluginOperationProgress: (operationId) =>
      agent.onDynamicPluginOperationProgress(operationId),
    async getPluginsOverview(params) {
      const result = await agent.getPluginsOverview(params);
      // 官方市场开关关闭时，公开市场投影必须为空并显式标记：UI 的“公开”分段据此不展示
      // 缓存过的官方市场/插件（它们仍保留在本地，重新打开开关后可见），同时引导用户去设置打开。
      // 已安装插件列表不受过滤，用户仍可管理本地已安装的插件。
      if (isOfficialServiceEnabled("marketplace")) {
        return { ...result, officialMarketplaceEnabled: true };
      }
      return {
        ...result,
        officialMarketplaceEnabled: false,
        marketplaces: result.marketplaces.filter(
          (marketplace) => marketplace.id !== ACODE_OFFICIAL_PLUGIN_MARKETPLACE_ID,
        ),
        availablePlugins: result.availablePlugins.filter(
          (plugin) => plugin.marketplace !== ACODE_OFFICIAL_PLUGIN_MARKETPLACE_ID,
        ),
      };
    },
    addPluginMarketplace: (params) => agent.addPluginMarketplace(params),
    removePluginMarketplace: (params) => agent.removePluginMarketplace(params),
    updatePluginMarketplace: (params) => agent.updatePluginMarketplace(params),
    installPlugin: mutated("install", (params) => agent.installPlugin(params)),
    cancelPluginOperation: (params) => agent.cancelPluginOperation(params),
    uninstallPlugin: mutated("uninstall", (params) => agent.uninstallPlugin(params)),
    updatePlugin: mutated("update", (params) => agent.updatePlugin(params)),
    restoreBuiltinPlugin: mutated("restore", (params) => agent.restoreBuiltinPlugin(params)),
    configurePlugin: mutated("configure", (params) => agent.configurePlugin(params)),
    resetPluginConfig: mutated("reset_config", (params) => agent.resetPluginConfig(params)),
    validatePlugin: (params) => agent.validatePlugin(params),
    describePlugin: (params) => agent.describePlugin(params),
    setPluginEnabled: async (params) => {
      const result = await agent.setPluginEnabled(params);
      notify(params.enabled ? "enable" : "disable", {
        pluginId: params.pluginId,
        scope: params.scope,
      });
      return result;
    },
  };
}
