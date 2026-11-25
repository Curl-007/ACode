// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；B1-d 把静态表清单读取从 windowHostExtensions.ts 拆出
// （400 行门禁），读取语义不变：只认用户级启用，逐个读 plugin.json。
import {
  resolvePluginManifest,
  type ExtensionDeclaration,
  type ExtensionStaticTable,
} from "@acode/shared/extension-host";
import type { IPluginManagementService } from "#src/plugins/pluginManagement.js";
import type { ServiceLogger } from "#src/logger/serviceLogger.js";
import { readPluginManifest } from "#src/extensions/manifestReader.js";

export interface ResolvedPluginEntry {
  entry: ExtensionStaticTable["plugins"][number];
  declaration: ExtensionDeclaration | null;
}

/** 读用户级启用的插件清单，并逐个解析 plugin.json。 */
export async function readStaticInventory(deps: {
  pluginManagement: Pick<IPluginManagementService, "listPlugins">;
  inventoryWorkspacePath: string;
}): Promise<ResolvedPluginEntry[]> {
  const result = await deps.pluginManagement.listPlugins({
    workspacePath: deps.inventoryWorkspacePath,
    configScope: "user",
  });
  // 扩展只认用户级启用：工作区级启用不激活扩展代码；未物化的插件包没有可读的清单。
  const plugins = result.plugins.filter(
    (plugin) =>
      plugin.enabled && plugin.enabledSource !== "workspace" && plugin.packageStatus !== "missing",
  );
  return Promise.all(
    plugins.map(async (plugin) =>
      resolvePluginManifest(
        {
          pluginId: plugin.id,
          name: plugin.name,
          ...(plugin.version ? { version: plugin.version } : {}),
          rootPath: plugin.rootPath,
        },
        await readPluginManifest(plugin.rootPath),
      ),
    ),
  );
}

/** 清单问题按插件记一次（重读只在插件清单变化与重新加载时发生，频率低）。 */
export function logManifestIssues(
  resolved: readonly ResolvedPluginEntry[],
  logger: Pick<ServiceLogger, "info" | "warn">,
): void {
  for (const { entry } of resolved) {
    const extension = entry.extension;
    if (extension && extension.state !== "ok") {
      logger.warn(
        undefined,
        `extension ${extension.state} ${entry.pluginId}: ${extension.reason}${extension.state === "invalid" ? ` (${extension.path})` : ""}`,
      );
    }
    for (const problem of entry.problems) {
      logger.warn(
        undefined,
        `manifest item unusable ${entry.pluginId} ${problem.path}: ${problem.reason}`,
      );
    }
    for (const ignored of entry.ignored) {
      logger.info(undefined, `manifest ignored ${entry.pluginId} ${ignored.path}: ${ignored.reason}`);
    }
  }
}
