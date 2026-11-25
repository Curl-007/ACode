import type {
  CollaborationMode,
  ExecutionShellSelection,
  Model,
  ModelSelection,
  ModelToolContract,
  PermissionBrokerRequest,
  ProjectId,
  SessionEvent,
  SessionEventSink,
  SessionEventStorePort,
  SessionId,
  SessionProjection,
  TraceContext,
  ToolExecutor,
  ToolRegistry,
  ContextBuilder,
} from "../deps.js";
import { isInspectablePermissionBroker, projectIdFromDirectory } from "../helpers/index.js";
import {
  deriveChildClientPorts,
  type ChildClientPortsContext,
  type ClientFacingPorts,
} from "../helpers/child-client-ports.js";
import type { ActiveTurnInfo, RuntimeConfigUpdatePatch } from "../types.js";
import type { AgentRuntimeInternal } from "../internal.js";
import { getRuntimeModelSelectionPort } from "../runtime-model-selection.js";
import { getRuntimeContextInitPort } from "../runtime-context-init.js";
import { getRuntimeToolCachePort } from "../runtime-tool-cache.js";
import { applyRuntimeExecutionState } from "../execution-state.js";
import { resolveOutputStyleSelection } from "../../context/output-styles.js";

import { orderProviderVisibleToolContracts } from "../../tool/provider-visible-order.js";
import { projectToolModelContract } from "../../tool/model-contract.js";
import { injectToolIntentParameter, isToolIntentFieldEnabled } from "../../tool/intent-field.js";
import { logToolsSchemaTokenMetric } from "./tools-schema-token-metric.js";
import { rebuildContextPrefix } from "./context-refresh.js";
import { filterEmbeddedSearchRuntimeVisibleTools } from "./embedded-search-branch.js";
import { getRuntimeLifecyclePort } from "../runtime-lifecycle.js";
import { runCwdChangedHooksDetached } from "./hooks.js";
import {
  getSessionShellSelection as readSessionShellSelection,
  initializeSessionShellEnvironmentIfNeeded as initializeSessionShellEnvironment,
  type SessionShellEnvironmentCandidate,
} from "./session-shell-environment.js";

export async function setExecutionState(
  this: AgentRuntimeInternal,
  input: { mode?: string; planEnabled?: boolean },
  traceContext?: TraceContext,
): Promise<void> {
  await applyRuntimeExecutionState(this, input, { source: "command", traceContext });
}

export function updateConfig(this: AgentRuntimeInternal, patch: RuntimeConfigUpdatePatch): void {
  if (patch.mode !== undefined || patch.planEnabled !== undefined) {
    const previous = resolveExecutionState(this.config);
    const next = resolveExecutionState(patch, previous);
    Object.assign(this.config, next);
    if (previous.planEnabled && !next.planEnabled)
      getRuntimeLifecyclePort(this).armPlanModeExitReminder();
  }
  if (patch.language !== undefined) {
    this.config.language = patch.language;
    if (!this.activeTurn) {
      rebuildContextPrefix(this);
    }
  }
  if ("outputStyle" in patch) {
    // 内建风格按名解析（specs/built-in-output-styles.md R2/R3）：未命中的字符串名
    // → warn + 不改写现有风格（拼错名字不该静默清掉用户的风格），也不触发 prefix 重建；
    // 对象与显式 undefined（清除）语义与改动前逐字一致。
    const resolvedOutputStyle = resolveOutputStyleSelection(patch.outputStyle);
    if (patch.outputStyle !== undefined && resolvedOutputStyle === undefined) {
      this.logger?.warn("Unknown built-in output style name; keeping the current style", {
        requested: String(patch.outputStyle),
      });
    } else {
      this.config.outputStyle = resolvedOutputStyle;
      if (!this.activeTurn) {
        rebuildContextPrefix(this);
      }
    }
  }
}

export function initializeSessionShellEnvironmentIfNeeded(
  this: AgentRuntimeInternal,
  selection: SessionShellEnvironmentCandidate,
): boolean {
  return initializeSessionShellEnvironment(this, selection);
}

export function getSessionShellSelection(
  this: AgentRuntimeInternal,
): ExecutionShellSelection | undefined {
  return readSessionShellSelection(this);
}

export function getMode(this: AgentRuntimeInternal): CollaborationMode {
  return this.config.mode ?? "build";
}

export function getPlanEnabled(this: AgentRuntimeInternal): boolean {
  return resolveExecutionState(this.config).planEnabled;
}

export function getSessionModelSelection(this: AgentRuntimeInternal): ModelSelection | undefined {
  return getRuntimeModelSelectionPort(this).get();
}

export function setSessionModelSelection(
  this: AgentRuntimeInternal,
  selection: ModelSelection | undefined,
): void {
  // 恢复/配置刷新可以清除失效选择；未绑定不应借用默认模型，也不影响正在执行的 Active Model。
  getRuntimeModelSelectionPort(this).set(selection);
  // context 组成（上游 v4 A2b）：换模型后按所查模型预演，直到下一次请求算好分解。
  supersedeContextComposition(this, "model");
}

export function getProjectId(this: AgentRuntimeInternal): ProjectId {
  // Bash cd 会改变执行 cwd，但 project identity 不能随工具内 cwd 漂移。
  return projectIdFromDirectory(this.config.projectDirectory ?? this.workspaceRoot);
}

export function setWorkingDirectory(this: AgentRuntimeInternal, cwd: string): void {
  // Bash cwd 持久化只应影响当前 runtime 会话，不能改变工作区身份。
  const previousCwd = this.workingDirectory;
  this.workingDirectory = cwd;
  if (previousCwd !== cwd) {
    // CwdChanged 通知类、异步旁路（specs/hook-event-surface.md）：本方法是同步接口
    // 且 bash 已实际 cd（事实不可回滚），hook 不得阻塞工具链路；失败只 warn。
    runCwdChangedHooksDetached(this, previousCwd, cwd);
  }
}

export async function ensureSessionPersistedForExternalActivity(
  this: AgentRuntimeInternal,
  input: string,
  options?: { traceContext?: TraceContext },
): Promise<void> {
  await this.ensureSessionPersisted(input, options?.traceContext ?? this.rootTraceContext);
}

export function getActiveTurnInfo(this: AgentRuntimeInternal): ActiveTurnInfo | undefined {
  const activeTurn = this.activeTurn;
  if (!activeTurn) return undefined;
  return {
    kind: activeTurn.kind,
    ...(activeTurn.inputId === undefined ? {} : { inputId: activeTurn.inputId }),
    queueLength: activeTurn.pendingInputs.length,
    steerable: activeTurn.steerable,
    turnId: activeTurn.turnId,
  };
}

export function getTools(this: AgentRuntimeInternal, model?: Model): ModelToolContract[] {
  // R1-01 B4：cachedTools 归 RuntimeToolCacheOwner，写面经端口；readonly getter 没有
  // 赋值窄化，非空事实由双分支赋值承载（else 分支的属性窄化给出非 null；
  // === null 判定与度量调用形态不变——tools-schema-token-metrics 套件以源码字符串钉住本分支）。
  let tools: ModelToolContract[];
  if (this.cachedTools === null) {
    tools = filterRuntimeVisibleTools.call(this, this.registry.toContracts());
    getRuntimeToolCachePort(this).commitCachedTools(tools);
    // P5 度量点一（specs/tools-schema-token-metrics.md R1）：缓存重建时点 = 工具面变化时点，
    // 记一条 debug 级本地度量（工具数量 / MCP 占比 / schema 估算 token）。只写本地日志，
    // 不外发、不进遥测通道；度量纯读契约数组，不影响这里的返回值与后续过滤。
    logToolsSchemaTokenMetric(this, this.cachedTools);
  } else {
    tools = this.cachedTools;
  }
  // intent 字段注入（specs/tool-intent-field.md R2）：provider 可见契约的唯一出口，
  // 注册表/执行器/度量面看到的都是未注入的原始 entry。缺省关闭（R1 灰度）。
  const intentFieldEnabled = isToolIntentFieldEnabled();
  return tools
    .filter((tool) => tool.name !== "WebSearch" || shouldExposeWebSearch.call(this, model))
    .map((tool) => {
      const projected = projectToolModelContract(tool, this.registry.get(tool.name), {
        model,
      });
      return intentFieldEnabled
        ? { ...projected, inputSchema: injectToolIntentParameter(projected.inputSchema) }
        : projected;
    });
}

export function invalidateToolCache(this: AgentRuntimeInternal): void {
  // R1-01 B4：cachedTools 归 RuntimeToolCacheOwner，写面经端口。
  getRuntimeToolCachePort(this).invalidateCachedTools();
  // context 组成（上游 v4 A2b）：工具面变化后最近请求组成作废并通知。
  supersedeContextComposition(this, "tools");
}

export function getToolRegistry(this: AgentRuntimeInternal): ToolRegistry {
  return this.registry;
}

export function getToolExecutor(this: AgentRuntimeInternal): ToolExecutor {
  return this.executor;
}

export function subscribeEvents(this: AgentRuntimeInternal, sink: SessionEventSink): () => void {
  this.eventSinks.add(sink);
  return () => {
    this.eventSinks.delete(sink);
  };
}

/**
 * 外部子 runtime 的接缝（一）：交出本 runtime 的会话事件 store。
 *
 * 在 class 外构造的子 runtime（bootstrap 的 dwf actor / legacy script workflow）必须与父
 * runtime 共享同一个 store，否则子会话事件只落在一个谁都读不到的私有 store 里，v4 的
 * `loadPersistedEvents(childSessionId)` 恒为空——transcript 永久空白。子事件仍按子自己的
 * sessionId 落库，两条会话在同一个 store 里互不覆盖（`subagent.ts:280` 的
 * `eventStore: this.eventStore` 是同一条约定）。
 */
export function getSessionEventStore(this: AgentRuntimeInternal): SessionEventStorePort {
  return this.eventStore;
}

/**
 * 外部子 runtime 的接缝（二）：把子会话的原始事件扇出给本 runtime 的外部 sink 集。
 *
 * 语义与 `subagent.ts:338` 的 `notifyEventSinks(event, {...trace, sessionId: childSessionId})`
 * 完全一致：保留子 sessionId（协议层按它路由到 detached live session），只通知、不 append。
 *
 * 子 runtime 必须在**构造期**把这个调用装成自己的 `deps.eventSink`：
 * `ensureSessionPersistedForExternalActivity` 把 SessionTitleUpdated 写成 sequenceNumber 1，
 * 而 v4 网关只排水连续 seq——构造之后才挂的订阅从 seq 2 起，会永远等一个再也不会来的 seq 1。
 */
export async function notifyExternalChildSessionEvent(
  this: AgentRuntimeInternal,
  input: { childSessionId: SessionId; event: SessionEvent; traceContext?: TraceContext },
): Promise<void> {
  // 只通知、绝不 append：子 runtime 已经按自己的 sessionId 把这条事件落库了，
  // 再走父 runtime 的 append 链路会造成同一事件在共享 store 里出现两份。
  await this.notifyEventSinks(input.event, {
    ...(input.traceContext ?? this.rootTraceContext),
    sessionId: input.childSessionId,
  });
}

/**
 * 外部子 runtime 的接缝（三）：铸造子 runtime 的**对外交互**端口。
 *
 * 子 runtime 的账本身份（子 sessionId）不是协议客户端能应答的身份。dwf actor 与 legacy
 * workflow child 过去直接从 `appOptions` 取 `providerRuntimeHeadersPort` / `permissionBroker`，
 * 于是带着 `sess_dwf-…`去问桌面；桌面回包路径上的 `requireSession` 抛错、response 永不发出，
 * 子代理在首个模型请求前永久挂起（8 个子代理、80 分钟无任何事件）。core 内建 subagent 当时靠
 * 两个私有 wrapper 绕开，三处装配两错一对——说明规则散落在调用点就一定会漂。
 *
 * 修法：派生收敛到 `deriveChildClientPorts`，且只能由**父 runtime** 调用——`parentSessionId`
 * 由父自己填，调用方给不了错的值。任何在 class 外构造子 runtime 的装配（dwf actor、legacy
 * workflow child）必须经这里取端口。
 */
export function createChildClientPorts(
  this: AgentRuntimeInternal,
  context: ChildClientPortsContext,
): ClientFacingPorts {
  return deriveChildClientPorts(
    {
      ...(this.permissionBroker === undefined ? {} : { permissionBroker: this.permissionBroker }),
      ...(this.providerRuntimeHeadersPort === undefined
        ? {}
        : { providerRuntimeHeadersPort: this.providerRuntimeHeadersPort }),
    },
    { ...context, parentSessionId: this.sessionId },
  );
}

export function getContextBuilder(this: AgentRuntimeInternal): ContextBuilder {
  if (!this.contextBuilder) {
    // R1-01 B4：contextBuilder 归 RuntimeContextInitOwner，写面经端口；readonly getter
    // 没有赋值窄化，提交与返回都由局部变量 builder 承载（与迁移前同值同序）。
    const builder = this.createContextBuilderFromSnapshot(
      this.createConfigOnlyContextSnapshot(this.workingDirectory),
      undefined,
      { persistEnvInfo: false },
    );
    getRuntimeContextInitPort(this).commitContextBuilder(builder);
    // 这个 getter 只能提供同步预览 builder，不能初始化 messageHistory。
    // 否则首轮 executeTurn 会跳过异步 context source 解析，导致真实 workspace context 丢失。
    return builder;
  }
  return this.contextBuilder;
}

export function getPendingPermissionRequests(
  this: AgentRuntimeInternal,
): PermissionBrokerRequest[] {
  if (!isInspectablePermissionBroker(this.permissionBroker)) return [];
  return this.permissionBroker.listPendingRequests();
}

export async function getProjection(this: AgentRuntimeInternal): Promise<SessionProjection> {
  return this.rebuildProjection();
}

export function getSessionId(this: AgentRuntimeInternal): SessionId {
  return this.sessionId;
}

function filterRuntimeVisibleTools(
  this: AgentRuntimeInternal,
  tools: ModelToolContract[],
): ModelToolContract[] {
  const visibleTools = filterEmbeddedSearchRuntimeVisibleTools(this, tools);
  // provider-visible 工具顺序属于最终输出边界；toolset 只决定可见工具集合。
  return orderProviderVisibleToolContracts(visibleTools);
}

function shouldExposeWebSearch(this: AgentRuntimeInternal, model?: Model): boolean {
  // 无 Model 的调用只枚举完整注册表，供持久化和 UI 元数据使用；真实执行始终传入
  // 当前 Active Model，并只读取其冻结的完整能力事实。
  if (!model) return true;
  return model.properties.supportsNativeWebSearch;
}
import { resolveExecutionState } from "@acode/shared";
import { supersedeContextComposition } from "../context-composition/state.js";
