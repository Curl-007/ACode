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
} from "#src/extensions/capabilityGateway.js";
import {
  logManifestIssues,
  readStaticInventory,
} from "#src/extensions/windowHostStaticInventory.js";
import type { GrantsStore } from "#src/extensions/grantsStore.js";
import { createExtensionBackends } from "#src/extensions/windowHostExtensionsBackends.js";
import { subscribeContributions } from "#src/extensions/windowHostContributions.js";
import type { ExtensionsContributionsMessage, IExtensionsService } from "#src/extensions/contract.js";
import { createExtensionsService } from "#src/extensions/extensionsService.js";
import { createExtensionGrantsService } from "#src/extensions/grants/service.js";
import { createWindowHostViewsService } from "#src/extensions/windowHostViewsService.js";
import type { IExtensionGrantsService } from "#src/extensions/grants/contract.js";
import type { IExtensionViewsService } from "#src/extensions/views/contract.js";
import type { AppControlServiceHandle } from "#src/app-control/contract.js";
import type { IACodeAgentService } from "#src/acode-agent/acodeAgent.js";
import type { IModelSelectionService } from "#src/model-provider/providerFacadeServices.js";
import type { IProjectService } from "#src/project/contract.js";

export interface WindowHostExtensionsDeps {
  /** 读插件清单（静态表、settings.*）。 */
  pluginManagement: Pick<IPluginManagementService, "listPlugins" | "configurePlugin">;
  /** 数据泵的来源（上游 v4 B1-c）：context 组成与生成速率都由 CLI 产生。 */
  agent: Pick<IACodeAgentService, "getContextComposition" | "onDynamicContextCompositionChanged" | "onDynamicConversationTelemetryFact">;
  /** 会话读连接的底座（§17.5）：完整 agent 面，只在本进程内传递；缺省时读类能力 unavailable。 */
  sessionAgent?: IACodeAgentService;
  /** 能力 models.list 的来源（与输入框模型选择器同一份视图）；缺省时报 unavailable。 */
  modelSelection?: Pick<IModelSelectionService, "getView">;
  /** 读用户级插件清单用的本地目录（与 Agent 的 fallback cwd 同源）。 */
  inventoryWorkspacePath: string;
  /**
   * 会话能力的 facade（B1-d）：惰性读取——App-control 服务在本服务之后装配，
   * 每次调用现取；缺席时会话能力报 unavailable。
   */
  appControl(): AppControlServiceHandle | undefined;
  /** 扩展数据目录（audit/grants 的根）：Host 从 App 数据目录派生。 */
  extensionsDataDir: string;
  /** B1-d 剩余批：会话列表泵的来源（控制器任务投影）。 */
  taskRows?: import("#src/extensions/sessionListPump.js").ExtensionTaskRowsSource;
  /** 本机 source server id。 */
  localSourceServerId(): string | undefined;
  /** B1-d 插件项目（§17.4）：createSession 不带 project 时放进这里。
   *  thunk 惰性取：项目服务在本服务之后装配，装配期读取对象会触发 const 的 TDZ。 */
  projects?: () => Pick<IProjectService, "readProjects" | "saveProject">;
  postToMain(message: ExtensionWindowToMainMessage): void;
}

export interface WindowHostExtensions {
  readonly service: IExtensionsService;
  /** 扩展视图门面：与 service 同一份状态（同一个视图中转），另一个频道。 */
  readonly viewsService: IExtensionViewsService;
  /** 授权记录门面（B1-d）：授权对话框、启用确认与审计界面经它读写。 */
  readonly grants: GrantsStore;
  /** 授权服务门面（B1-d 剩余批）：授予/撤销/启用确认/最近操作/通知开关/grants.request 回执。 */
  readonly grantsService: IExtensionGrantsService;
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
  // 能力后端（B1-d）：静态表与连接状态经闭包现查，装配细节见 windowHostExtensionsBackends.ts。
  const backends = createExtensionBackends(
    {
      pluginManagement: deps.pluginManagement,
      agent: deps.agent,
      ...(deps.sessionAgent ? { sessionAgent: deps.sessionAgent } : {}),
      modelSelection: deps.modelSelection,
      inventoryWorkspacePath: deps.inventoryWorkspacePath,
      appControl: deps.appControl,
      extensionsDataDir: deps.extensionsDataDir,
      ...(deps.taskRows ? { taskRows: deps.taskRows } : {}),
      localSourceServerId: deps.localSourceServerId,
      currentGen: () => (connection ? connection.gen : null),
      ...(deps.projects ? { projects: deps.projects } : {}),
      logger,
    },
    {
      table: () => table,
      declarations: () => declarations,
      connection: () =>
        connection ? { gen: connection.gen, host: connection.host } : null,
    },
  );
  const { workbench, env, views, settings, grants, drafts, grantRequests, notifications, reads, handlers } =
    backends;

  const detach = (reason: string) => {
    const current = connection;
    if (!current) return;
    connection = null;
    // 视图实例属于这一代扩展进程：一并作废，标签页按新代际重建。
    views.detach();
    // 会话读连接的订阅也属于这一代：先清登记（一次性读取以 cancelled 结束）再释放作用域。
    reads.detach();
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
    // 静态表变了就按清单重算授权记录：声明变少自动收窄，变多回到待授权；
    // 生效档位变少的插件中止在途会话调用（结束时报 not-granted）。
    void grants.ready.then(() => {
      backends.sessions.abortPluginAll(grants.reconcile(table));
    });
  };

  /** 读插件清单与每个插件的 plugin.json，整份替换静态表与扩展声明。 */
  const readStaticTable = async (reason: string) => {
    const resolved = await readStaticInventory({
      pluginManagement: deps.pluginManagement,
      inventoryWorkspacePath: deps.inventoryWorkspacePath,
    });
    if (disposed) return;
    resolvedPlugins = resolved;
    logManifestIssues(resolved, logger);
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
      ProxyChannel.fromService(
        createCapabilityGateway(handlers, logger, gen, {
          // 声明来自静态表（本服务是 owner），授予来自 grants.json；两者都现查。
          extension(pluginId) {
            const extension = table.plugins.find(
              (plugin) => plugin.pluginId === pluginId,
            )?.extension;
            return extension?.state === "ok"
              ? { grants: extension.grants, protocols: extension.protocols }
              : undefined;
          },
          covers: (pluginId, grant) => grants.covers(pluginId, grant),
        }),
      ),
    );
    const client = new ChannelClient(protocol);
    const host = ProxyChannel.toService<IExtensionHostChannel>(
      client.getChannel(EXTENSION_HOST_CHANNEL),
    );
    const subscription = subscribeContributions({
      host,
      gen,
      currentGen: () => (connection ? connection.gen : null),
      snapshot: () => snapshot,
      setSnapshot: (next) => {
        snapshot = next;
      },
      fire: (message) => contributions.fire(message),
      logger,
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

  const viewsService = createWindowHostViewsService({ views, drafts, notifications });

  const grantsService = createExtensionGrantsService({
    grants,
    audit: backends.audit,
    sessions: backends.sessions,
    grantRequests,
    notifications,
    pluginManagement: deps.pluginManagement,
    inventoryWorkspacePath: deps.inventoryWorkspacePath,
    currentGen: () => (connection ? connection.gen : null),
    republishStatic: async (reason) => {
      refreshStatic(reason);
    },
    logger,
  });

  return {
    service,
    viewsService,
    grants,
    grantsService,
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
      grants.dispose();
      detach("window host disposed");
      views.dispose();
      reads.dispose();
      drafts.dispose();
      grantRequests.dispose();
      notifications.dispose();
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
