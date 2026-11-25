// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；B1-a 面（grants/sessions/pumps/mention/notifications/drafts
// 随后批，spec: apps/acode-cli/specs/extension-host-port.md §10）。
// Window Host 的扩展门面实现：
// - 静态表的唯一 owner：插件清单的 owner 是 CLI，读出用户级启用的插件后逐个读 plugin.json 校验，
//   整份推给 Renderer；只把合法、兼容的扩展声明推给扩展进程。启动、插件管理成功、重新加载时重读。
// - 按代际连接扩展进程（Main 牵线的 L1 端口），只持最近一份贡献表快照并转给 Renderer。
// - 扩展进程状态的 owner 是 Main：经 parentPort 收到后转给 Renderer。
// - 日志缓冲的 owner 也是 Main：追加的批次与快照回包都只转发，不留副本。
// - 能力网关：extension-window 频道的唯一服务端；后端是 env 报告、settings 与视图中转。
import {
  ChannelClient,
  ChannelServer,
  Emitter,
  MessagePortProtocol,
  ProxyChannel,
  type IDisposable,
  type MessagePortLike,
} from "@acode/rpc";
import {
  EXTENSION_HOST_CHANNEL,
  EXTENSION_WINDOW_CHANNEL,
  applyContributionMessage,
  contributionMessageSchema,
  resolvePluginManifest,
  resolvedScopeSchema,
  viewRequestInputSchema,
  type ContributionSnapshot,
  type ExtensionDeclaration,
  type ExtensionDeclarations,
  type ExtensionHostStatus,
  type ExtensionLogEntry,
  type ExtensionLogsSnapshot,
  type ExtensionWindowToMainMessage,
  type ExtensionStaticTable,
  type IExtensionHostChannel,
  type MainToExtensionWindowMessage,
} from "@acode/shared/extension-host";
import type { IPluginManagementService } from "#src/plugins/pluginManagement.js";
import type { PluginMutationSucceededEvent } from "#src/plugins/pluginManagementService.js";
import { createServiceLogger } from "#src/logger/serviceLogger.js";
import {
  createCapabilityGateway,
  createCapabilityHandlers,
} from "#src/extensions/capabilityGateway.js";
import { createEnvState } from "#src/extensions/envState.js";
import { readPluginManifest } from "#src/extensions/manifestReader.js";
import { createSettingsBackend } from "#src/extensions/settingsBackend.js";
import { createExtensionViewRelay } from "#src/extensions/viewRelay.js";
import { createWorkbenchState } from "#src/extensions/workbenchState.js";
import type { ExtensionsContributionsMessage, IExtensionsService } from "#src/extensions/contract.js";
import { createExtensionsService } from "#src/extensions/extensionsService.js";
import type { IExtensionViewsService } from "#src/extensions/views/contract.js";
import { createContextPump } from "#src/extensions/contextPump.js";
import { createGenerationPump } from "#src/extensions/generationPump.js";
import { createModelsBackend } from "#src/extensions/modelsBackend.js";
import type { IACodeAgentService } from "#src/acode-agent/acodeAgent.js";
import type { IModelSelectionService } from "#src/model-provider/providerFacadeServices.js";

export interface WindowHostExtensionsDeps {
  /** 读插件清单（静态表、settings.*）。 */
  pluginManagement: Pick<IPluginManagementService, "listPlugins" | "configurePlugin">;
  /** 数据泵的来源（上游 v4 B1-c）：context 组成与生成速率都由 CLI 产生。 */
  agent: Pick<IACodeAgentService, "getContextComposition" | "onDynamicContextCompositionChanged" | "onDynamicConversationTelemetryFact">;
  /** 能力 models.list 的来源（与输入框模型选择器同一份视图）；缺省时报 unavailable。 */
  modelSelection?: Pick<IModelSelectionService, "getView">;
  /** 读用户级插件清单用的本地目录（与 Agent 的 fallback cwd 同源）。 */
  inventoryWorkspacePath: string;
  postToMain(message: ExtensionWindowToMainMessage): void;
}

export interface WindowHostExtensions {
  readonly service: IExtensionsService;
  /** 扩展视图门面：与 service 同一份状态（同一个视图中转），另一个频道。 */
  readonly viewsService: IExtensionViewsService;
  /** Window Host 服务已就绪：读静态表，并请 Main 牵线。 */
  announceReady(): void;
  /** Main 的 L0 消息：pair 带一个已包装的端口。 */
  receiveControl(
    message: MainToExtensionWindowMessage,
    port?: { port: MessagePortLike; onClose(listener: () => void): void },
  ): void;
  /**
   * 插件管理操作成功（安装、卸载、启停、配置）：重读静态表并重推扩展声明；user 层的配置或重置
   * 另通知该插件的 settings.onDidChange。
   */
  refreshInventory(change?: PluginMutationSucceededEvent): void;
  dispose(): void;
}

interface Connection {
  gen: number;
  protocol: MessagePortProtocol;
  server: ChannelServer;
  client: ChannelClient;
  host: IExtensionHostChannel;
  subscription: IDisposable;
}

export function createWindowHostExtensions(deps: WindowHostExtensionsDeps): WindowHostExtensions {
  // 只在 Window Host（Node）里创建：Renderer 可达的模块顶层不能调用 createServiceLogger。
  const logger = createServiceLogger("extensions");
  const contributions = new Emitter<ExtensionsContributionsMessage>();
  const hostStatus = new Emitter<ExtensionHostStatus>();
  const logs = new Emitter<ExtensionLogEntry[]>();
  /** 在途的日志快照请求：Main 收到即回，按 requestId 配对；本服务销毁时一起失败，不设超时。 */
  const logRequests = new Map<
    string,
    { resolve(snapshot: ExtensionLogsSnapshot): void; reject(error: Error): void }
  >();
  let status: ExtensionHostStatus = { state: "starting", gen: 0 };
  let snapshot: ContributionSnapshot | null = null;
  let table: ExtensionStaticTable = { rev: 0, plugins: [] };
  /** 由同一次读取生成；还没读完清单时为 null，不向扩展进程推空声明。 */
  let declarations: ExtensionDeclarations | null = null;
  let connection: Connection | null = null;
  /** 重读与推送串行：牵线时的推送排在在途的重读之后，扩展进程总是收到最新一份声明。 */
  let staticChain: Promise<void> = Promise.resolve();
  let disposed = false;
  const workbench = createWorkbenchState();
  const env = createEnvState();
  const views = createExtensionViewRelay({
    connection: () => (connection ? { gen: connection.gen, host: connection.host } : null),
    staticTable: () => table,
    workbench,
    logger,
  });
  const settings = createSettingsBackend({
    pluginManagement: deps.pluginManagement,
    inventoryWorkspacePath: deps.inventoryWorkspacePath,
    logger,
  });
  const contextPump = createContextPump({ agent: deps.agent, workbench, logger });
  const generationPump = createGenerationPump({ agent: deps.agent, workbench, logger });
  const models = createModelsBackend({ modelSelection: deps.modelSelection, logger });
  const handlers = createCapabilityHandlers({
    env,
    settings,
    views,
    context: contextPump,
    generation: generationPump,
    models,
  });

  const detach = (reason: string) => {
    const current = connection;
    if (!current) return;
    connection = null;
    // 视图实例属于这一代扩展进程：一并作废，标签页按新代际重建。
    views.detach();
    current.subscription.dispose();
    current.server.dispose();
    current.client.dispose();
    current.protocol.disconnect();
    logger.info(undefined, `extension host detached gen=${current.gen} (${reason})`);
    if (snapshot) {
      snapshot = null;
      contributions.fire({ kind: "detached" });
    }
  };

  /** 排进串行链；返回这一步的结果（失败照常记一条 warn，链不中断）。 */
  const enqueueStatic = (label: string, task: () => Promise<void>): Promise<void> => {
    const run = staticChain.then(task);
    staticChain = run.catch((error: unknown) => {
      logger.warn(undefined, `${label} failed`, {
        message: error instanceof Error ? error.message : String(error),
      });
    });
    return run;
  };

  /** 最近一次读到的清单：整份替换静态表与扩展声明。 */
  let resolvedPlugins: Array<{ entry: ExtensionStaticTable["plugins"][number]; declaration: ExtensionDeclaration | null }> =
    [];

  const publishStatic = (reason: string) => {
    table = { rev: table.rev + 1, plugins: resolvedPlugins.map(({ entry }) => entry) };
    declarations = {
      plugins: resolvedPlugins.flatMap(({ declaration }) => (declaration ? [declaration] : [])),
    };
    logger.info(
      undefined,
      `static table rev=${table.rev} plugins=${table.plugins.length} extensions=${declarations.plugins.length} items=${table.plugins.reduce((count, plugin) => count + plugin.slotItems.length, 0)} (${reason})`,
    );
    contributions.fire({ kind: "static", table });
  };

  /** 读插件清单与每个插件的 plugin.json，整份替换静态表与扩展声明。 */
  const readStaticTable = async (reason: string) => {
    const result = await deps.pluginManagement.listPlugins({
      workspacePath: deps.inventoryWorkspacePath,
      configScope: "user",
    });
    // 扩展只认用户级启用：工作区级启用不激活扩展代码；未物化的插件包没有可读的清单。
    const plugins = result.plugins.filter(
      (plugin) =>
        plugin.enabled &&
        plugin.enabledSource !== "workspace" &&
        plugin.packageStatus !== "missing",
    );
    const resolved = await Promise.all(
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
    if (disposed) return;
    resolvedPlugins = resolved;
    // 清单问题按插件记一次（重读只在插件清单变化与重新加载时发生，频率低）。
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
        logger.info(
          undefined,
          `manifest ignored ${entry.pluginId} ${ignored.path}: ${ignored.reason}`,
        );
      }
    }
    publishStatic(reason);
  };

  const pushDeclarations = async () => {
    const target = connection;
    const current = declarations;
    if (!target || !current) return;
    await target.host.setDeclarations(current);
    logger.info(
      undefined,
      `declarations pushed gen=${target.gen} extensions=${current.plugins.length}`,
    );
  };

  const refreshStatic = (reason: string) =>
    enqueueStatic("refresh extension static table", async () => {
      await readStaticTable(reason);
      await pushDeclarations();
    });

  const attach = (gen: number, port: MessagePortLike, onClose: (listener: () => void) => void) => {
    detach(`replaced by gen=${gen}`);
    const protocol = new MessagePortProtocol(port);
    const server = new ChannelServer(protocol, "extension-window");
    server.registerChannel(
      EXTENSION_WINDOW_CHANNEL,
      ProxyChannel.fromService(createCapabilityGateway(handlers, logger, gen)),
    );
    const client = new ChannelClient(protocol);
    const host = ProxyChannel.toService<IExtensionHostChannel>(
      client.getChannel(EXTENSION_HOST_CHANNEL),
    );
    const subscription = host.onDynamicContributions(undefined)((raw) => {
      if (connection?.gen !== gen) return;
      const parsed = contributionMessageSchema.safeParse(raw);
      if (!parsed.success) {
        logger.warn(undefined, `dropped an invalid contribution message gen=${gen}`);
        return;
      }
      const next = applyContributionMessage(snapshot, parsed.data);
      if (!next) {
        logger.debug(undefined, `dropped a stale contribution message gen=${gen}`);
        return;
      }
      snapshot = next;
      if (parsed.data.kind === "snapshot") {
        logger.info(
          undefined,
          `contributions snapshot gen=${next.gen} rev=${next.rev} extensions=${next.extensions.length}`,
        );
      }
      contributions.fire(parsed.data);
    });
    connection = { gen, protocol, server, client, host, subscription };
    views.attach(gen, host);
    onClose(() => {
      if (connection?.protocol === protocol) detach(`port closed gen=${gen}`);
    });
    logger.info(undefined, `extension host paired gen=${gen}`);
    // 新代际收一份声明：排在在途的重读之后，推的总是最新一份；还没读完清单时由重读完成后推。
    void enqueueStatic("push extension declarations", pushDeclarations);
  };

  const service = createExtensionsService({
    contributions,
    hostStatus,
    logs,
    logRequests,
    status: () => status,
    snapshot: () => snapshot,
    table: () => table,
    connection: () => (connection ? { gen: connection.gen, host: connection.host } : null),
    disposed: () => disposed,
    workbench,
    env,
    refreshStatic,
    postToMain: (message) => deps.postToMain(message),
    logger,
  });

  const viewsService: IExtensionViewsService = {
    prepareView: (input) =>
      views.prepareView({ ...input, scope: resolvedScopeSchema.parse(input.scope) }),
    viewRequest: (input) => views.viewRequest(viewRequestInputSchema.parse(input)),
    closeView: (input) => views.closeView(input.instanceId),
    onDynamicViewNotifications: (input) => views.onViewNotifications(input.instanceId),
    onDynamicViewOpenRequests: () => views.onOpenRequests,
    async ackViewOpen(ack) {
      views.ackOpen(ack);
    },
  };

  return {
    service,
    viewsService,
    announceReady() {
      refreshStatic("startup");
      deps.postToMain({ type: "extension-host/window-ready" });
    },
    receiveControl(message, port) {
      if (disposed) return;
      if (message.type === "extension-host/logs") {
        logs.fire(message.entries);
        return;
      }
      if (message.type === "extension-host/logs-snapshot") {
        const request = logRequests.get(message.requestId);
        if (!request) return;
        logRequests.delete(message.requestId);
        request.resolve({ entries: message.entries, lastSeq: message.lastSeq });
        return;
      }
      if (message.type === "extension-host/status") {
        status = message.status;
        // 扩展进程不在运行：旧代际的连接与快照作废。
        if (message.status.state !== "running") detach(`status ${message.status.state}`);
        hostStatus.fire(status);
        return;
      }
      if (!port) {
        logger.warn(undefined, `extension host pair message without a port gen=${message.gen}`);
        return;
      }
      attach(message.gen, port.port, port.onClose);
    },
    refreshInventory(change) {
      refreshStatic("plugins changed");
      // 扩展只认 user 层：workspace scope 的配置不改变 settings.get 的值。
      if (
        change?.pluginId &&
        (change.action === "configure" || change.action === "reset_config") &&
        change.scope !== "workspace"
      ) {
        settings.notifyChanged(change.pluginId);
      }
    },
    dispose() {
      disposed = true;
      detach("window host disposed");
      views.dispose();
      contextPump.dispose();
      generationPump.dispose();
      workbench.dispose();
      env.dispose();
      settings.dispose();
      contributions.dispose();
      hostStatus.dispose();
      for (const request of logRequests.values()) {
        request.reject(new Error("extensions service disposed"));
      }
      logRequests.clear();
      logs.dispose();
    },
  };
}
