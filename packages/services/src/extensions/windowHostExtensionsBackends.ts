// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；B1-d 把扩展宿主的能力后端装配从 windowHostExtensions.ts
// 拆出（400 行门禁），装配语义与上游一致：授权记录、审计、会话后端与能力表处理函数。
import { join } from "node:path";
import type {
  ExtensionDeclarations,
  ExtensionStaticTable,
  IExtensionHostChannel,
} from "@acode/shared/extension-host";
import type { IPluginManagementService } from "#src/plugins/pluginManagement.js";
import type { ServiceLogger } from "#src/logger/serviceLogger.js";
import type { AppControlServiceHandle } from "#src/app-control/contract.js";
import type { IACodeAgentService } from "#src/acode-agent/acodeAgent.js";
import type { IModelSelectionService } from "#src/model-provider/providerFacadeServices.js";
import {
  createCapabilityHandlers,
  type CapabilityHandlerMap,
} from "#src/extensions/capabilityGateway.js";
import { createEnvState, type EnvState } from "#src/extensions/envState.js";
import { createSettingsBackend, type SettingsBackend } from "#src/extensions/settingsBackend.js";
import { createExtensionViewRelay, type ExtensionViewRelay } from "#src/extensions/viewRelay.js";
import { createWorkbenchState, type WorkbenchState } from "#src/extensions/workbenchState.js";
import { createContextPump } from "#src/extensions/contextPump.js";
import { createGenerationPump } from "#src/extensions/generationPump.js";
import { createModelsBackend } from "#src/extensions/modelsBackend.js";
import { createSessionsBackend, type SessionsBackend } from "#src/extensions/sessionsBackend.js";
import { createSessionCapabilityHandlers } from "#src/extensions/capabilitySessions.js";
import { createAuditLog, type AuditLog } from "#src/extensions/auditLog.js";
import { createGrantsStore, type GrantsStore } from "#src/extensions/grantsStore.js";
import { createExtensionDraftRelay, type ExtensionDraftRelay } from "#src/extensions/draftRelay.js";
import { createSessionReads, type SessionReads } from "#src/extensions/sessionReads.js";
import type { ExtensionTaskRowsSource } from "#src/extensions/sessionListPump.js";
import {
  createGrantRequestRelay,
  type GrantRequestRelay,
} from "#src/extensions/grantRequestRelay.js";
import { createNotificationRelay, type NotificationRelay } from "#src/extensions/notificationRelay.js";
import { createPluginProjects, type PluginProjects } from "#src/extensions/pluginProjects.js";
import { createSessionControls, type FullAccessState } from "#src/extensions/sessionControls.js";
import type { IProjectService } from "#src/project/contract.js";
import { grantsCover } from "@acode/shared/extension-host";

export interface ExtensionBackendsDeps {
  pluginManagement: Pick<IPluginManagementService, "listPlugins" | "configurePlugin">;
  agent: Pick<
    IACodeAgentService,
    | "getContextComposition"
    | "onDynamicContextCompositionChanged"
    | "onDynamicConversationTelemetryFact"
  >;
  modelSelection?: Pick<IModelSelectionService, "getView">;
  inventoryWorkspacePath: string;
  /** 会话能力 facade：惰性读取，App-control 在本服务之后装配。 */
  appControl(): AppControlServiceHandle | undefined;
  /** 扩展数据目录（audit/grants 的根）。 */
  extensionsDataDir: string;
  /** B1-d 剩余批：会话列表泵的来源（控制器任务投影）；缺省时列表订阅 unavailable。 */
  taskRows?: ExtensionTaskRowsSource;
  /** 会话读连接的底座（§17.5）：只在本进程内传递；缺省时读类会话能力显式 unavailable。 */
  sessionAgent?: IACodeAgentService;
  /** 本机 source server id（列表行引用用）。 */
  localSourceServerId(): string | undefined;
  /** 当前连接的扩展进程代际；没有连接时为 null。 */
  currentGen(): number | null;
  /** B1-d 插件项目（§17.4）：createSession 不带 project 时放进这里；缺省时该能力 unavailable。
   *  用 thunk 惰性取——项目服务在本服务之后装配，装配期直接读取会触发 const 的 TDZ。 */
  projects?: () => Pick<IProjectService, "readProjects" | "saveProject">;
  logger: ServiceLogger;
}

export interface ExtensionBackends {
  workbench: WorkbenchState;
  env: EnvState;
  views: ExtensionViewRelay;
  settings: SettingsBackend;
  grants: GrantsStore;
  audit: AuditLog;
  drafts: ExtensionDraftRelay;
  grantRequests: GrantRequestRelay;
  notifications: NotificationRelay;
  sessions: SessionsBackend & { abortPluginAll(pluginIds: readonly string[]): void };
  /** 会话读连接（§17.5）：换代时由门面 detach。 */
  reads: SessionReads;
  /** 插件项目（§17.4）：静态表与扩展声明是插件名与数据目录的唯一来源。 */
  pluginProjects: PluginProjects;
  handlers: CapabilityHandlerMap;
}

/** 装配全部能力后端；静态表与连接状态由调用方经闭包提供。 */
export function createExtensionBackends(
  deps: ExtensionBackendsDeps,
  statics: {
    table(): ExtensionStaticTable;
    /** 最近一次读到的扩展声明（含 CLI 报告的 dataPath）；还没读完时为 null。 */
    declarations(): ExtensionDeclarations | null;
    connection(): { gen: number; host: IExtensionHostChannel } | null;
  },
): ExtensionBackends {
  const workbench = createWorkbenchState();
  const env = createEnvState();
  const views = createExtensionViewRelay({
    connection: () => statics.connection(),
    staticTable: statics.table,
    workbench,
    logger: deps.logger,
  });
  const settings = createSettingsBackend({
    pluginManagement: deps.pluginManagement,
    inventoryWorkspacePath: deps.inventoryWorkspacePath,
    logger: deps.logger,
  });
  const contextPump = createContextPump({ agent: deps.agent, workbench, logger: deps.logger });
  const generationPump = createGenerationPump({
    agent: deps.agent,
    workbench,
    logger: deps.logger,
  });
  const models = createModelsBackend({ modelSelection: deps.modelSelection, logger: deps.logger });
  // 写动作每次一行审计；审计只写本机 jsonl，不含正文与路径。
  const audit = createAuditLog({
    dir: join(deps.extensionsDataDir, "audit"),
    logger: deps.logger,
  });
  // 授权记录：唯一 owner 是 grantsStore（grants.json ⊕ 静态表现算）。
  const grants = createGrantsStore({
    filePath: join(deps.extensionsDataDir, "grants.json"),
    logger: deps.logger,
  });
  const sessions = createSessionsBackend({
    get appControl() {
      return deps.appControl();
    },
    currentGen: deps.currentGen,
    covers: (pluginId, grant) => grants.covers(pluginId, grant),
    audit,
    logger: deps.logger,
  });
  const withAbortAll = Object.assign(sessions, {
    abortPluginAll(pluginIds: readonly string[]) {
      for (const pluginId of pluginIds) sessions.abortPlugin(pluginId);
    },
  });
  // 插件项目（§17.4）：项目库是唯一事实源，按目录找；没有项目服务时该能力 unavailable。
  const pluginProjects = createPluginProjects({
    projects: () =>
      deps.projects?.() ?? {
        readProjects: async () => [],
        saveProject: async () => {
          throw new Error("project storage is unavailable");
        },
      },
    plugin(pluginId) {
      const entry = statics.table().plugins.find((plugin) => plugin.pluginId === pluginId);
      if (!entry) return null;
      const dataPath = statics
        .declarations()
        ?.plugins.find((plugin) => plugin.pluginId === pluginId)?.dataPath;
      return { name: entry.name, ...(dataPath ? { dataPath } : {}) };
    },
    sourceServerId: deps.localSourceServerId,
    logger: deps.logger,
  });
  // 会话读连接（§17.5）：列表泵、按会话共享的镜像与 readRows；连接作用域跟扩展进程代际走。
  const reads = createSessionReads({
    agent: deps.sessionAgent,
    sessions,
    taskRows: deps.taskRows,
    localSourceServerId: deps.localSourceServerId,
    currentGen: deps.currentGen,
    // 交互与权限模式只对插件项目里的会话开放（§17.12）：与 controls.assertScope 同一条规则。
    controlScope: async (pluginId, session) => {
      const projectId = session.project?.projectId;
      const allowed = await pluginProjects.projectIds(pluginId);
      if (!projectId || !allowed.has(projectId))
        throw new Error("session is not in the plugin's project");
    },
    logger: deps.logger,
  });
  // 回答审批、提问与切换权限模式（§17.12）：完全访问 = 清单声明了 sessions.fullAccess 且用户授予了。
  const controls = createSessionControls({
    agent: deps.sessionAgent,
    reads,
    sessions,
    pluginProjects,
    fullAccess(pluginId): FullAccessState {
      const extension = statics
        .table()
        .plugins.find((plugin) => plugin.pluginId === pluginId)?.extension;
      if (!extension || extension.state !== "ok" || !grantsCover(extension.grants, "sessions.fullAccess"))
        return "not-declared";
      return grants.covers(pluginId, "sessions.fullAccess") ? "granted" : "not-granted";
    },
    logger: deps.logger,
  });
  // workbench.startDraft 的 Renderer 中继（B1-d 剩余批）：没有窗口在听时直接 host-unavailable。
  const drafts = createExtensionDraftRelay({ logger: deps.logger });
  // grants.request 与 notifications.show 的 Renderer 中继（B1-d 剩余批）：
  // 授权状态与静态表都现查，中继不缓存第二份。
  const grantRequests = createGrantRequestRelay({
    state: (pluginId) => grants.state(pluginId),
    logger: deps.logger,
  });
  const notifications = createNotificationRelay({
    staticTable: statics.table,
    grantState: (pluginId) => grants.state(pluginId),
    logger: deps.logger,
  });
  const handlers = createCapabilityHandlers({
    workbench,
    env,
    settings,
    views,
    context: contextPump,
    generation: generationPump,
    models,
    sessions: createSessionCapabilityHandlers({ sessions, reads, controls, pluginProjects }),
    drafts,
    grantRequests,
    notifications,
  });
  return {
    workbench,
    env,
    views,
    settings,
    grants,
    audit,
    drafts,
    grantRequests,
    notifications,
    sessions: withAbortAll,
    reads,
    pluginProjects,
    handlers,
  };
}
