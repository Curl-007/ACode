import type { RuntimeInputPresentation, CustomCommandInvocationMeta, ProjectId } from "@acode/contracts";
import type { SessionControlBinding } from "../tool/session-control/contract.js";
/* eslint-disable max-lines -- Runtime 类型集中承载 core/runtime 对外结构，拆分需要单独迁移。 */
import { PermissionService, ToolScheduler } from "./deps.js";
import type {
  JsonSchema,
  AgentExecutionTelemetryPort,
  AgentTelemetryCausation,
  BackgroundResultOriginMeta,
  ContextUsageBreakdownItem,
  CoordinatorResponsePort,
  ForkCommitBundle,
  ForkChildSessionMetadata,
  ModelRequestAuth,
  ModelRequestDependencies,
  ModelSelection,
  PluginReferenceCatalog,
  ResolvedUserInstructions,
  StableForkGoalBoundaryMetadata,
  StableForkTargetMetadata,
  WorkspaceHookBundleSnapshot,
  WorkspaceId,
} from "@acode/contracts";
import type {
  ACodeProviderAccountAccess,
  BuiltInSubagentModelSelectionOverrides,
} from "@acode/shared";
import type { EffectiveModelSelectionResult } from "@acode/shared/model-selection";
import type { RuntimeMessageEntry } from "../agent/message-history.js";
import type { SwarmPlanPort } from "../swarm/port.js";
import type {
  CompactPhase,
  CompactReason,
  CompactTrigger,
  CollaborationMode,
  EmbeddedSearchBackend,
  Logger,
  AttachmentStorageMetadata,
  MessageId,
  MessageVisibility,
  FilePartSource,
  ModelRequestAdmission,
  Model,
  ModelNetworkStatusEvent,
  ModelMessageContentBlock,
  ModelReasoningContentBlock,
  ModelStreamRecoveryStatus,
  ModelToolCall,
  ModelToolContract,
  ModelUsage,
  ModelUsageSummary,
  ModelInputMessage,
  MessageWithParts,
  PendingTurnInput,
  TurnInputIntentMetadata,
  TurnSteerResult,
  PartId,
  PermissionBrokerPort,
  PermissionUpdate,
  QueryId,
  RewindScope,
  RewindStrategy,
  SessionEvent,
  SessionEventSink,
  SessionEventStorePort,
  SessionId,
  SessionTaskType,
  SessionMailboxPort,
  SessionProjection,
  SessionStorePort,
  ContextSourcePort,
  DynamicWorkflowRunPort,
  DynamicWorkflowSnippetPort,
  ModelCatalogPort,
  ExecutionPort,
  BrowserControlPort,
  ExecutionShellSelection,
  AutomationPort,
  OffPeakPort,
  FileSystemPort,
  HttpClientPort,
  ImageProcessorPort,
  PdfDocumentPort,
  HooksRuntimeConfig,
  SkillPort,
  McpPort,
  McpServerConfig,
  SubagentPort,
  ToolArtifactStorePort,
  TopicResourcePort,
  ToolCallId,
  VisualizationFragmentStorePort,
  WorkflowPort,
  WorkflowEscalatePort,
  WorkflowSubmitPort,
  TraceContext,
  TraceId,
  TurnId,
  CheckpointCreatedPayload,
  RewindTargetEvaluation,
  SessionHistoryHydrationResult,
  SyntheticUserMessageSource,
  HookRunner,
  ToolExecutionResult,
  ToolExecutor,
  ToolRegistry,
  ContextBuilder,
  EnvInfo,
  ProjectContext,
  UserInstructionsOptions,
  AutoCompactPolicyConfig,
  AutoResumeConfig,
  AgentTeamsHostWakeConfig,
  ModelAnomalyGuardConfig,
  OutputStylePromptConfig,
} from "./deps.js";
import type { AgentProfile } from "../subagent/profile.js";
import type { LoadCurrentSubagentProfiles } from "../subagent/runner.js";
import type { RuntimeTaskRegistry } from "../runtime-task/contract.js";
import type { AmbientScheduleQueue, ScheduledItem } from "../ambient/queue.js";
import type { BashTimeoutPolicy } from "../tool/bash-timeout-policy.js";
import type { OpenPlatformPort } from "../tool/handlers/open.js";
import type { PresentationSurface } from "../context/types.js";
import type { WorkspaceHookRuntimeAdmissionPort } from "../hooks/workspace-hook-runtime-admission.js";

// -----------------------------------------------
// Agent Runtime
// -----------------------------------------------

export interface AgentRuntimeConfig {
  /** shared-host CUA request routing metadata; desktop is the safe default. */
  clientMode?: "desktop-continuous" | "web-remote-replayable";
  deliveryKind?: "desktop-continuous" | "web-remote-replayable";
  remoteSessionId?: string;
  bashTimeoutPolicy?: BashTimeoutPolicy;
  presentationSurface?: PresentationSurface;
  mode?: CollaborationMode;
  planEnabled?: boolean;
  modelStreaming?: "off" | "on";
  streamingToolExecution?: "off" | "readOnly";
  /** Session 创建时固定；缺省使用共享的模型上下文预算默认策略。 */
  modelContextBudgetStrategy?: "legacy" | "preflight-v1";
  /**
   * 应用配置默认模型（模型设置持久化的 configuredDefaultModelSelection，经 registry
   * 解析；freshness = app runtime 快照）。子代理空选择（「继承默认」）继承链第二环
   * （specs/agent-teams-derived-config.md R4.1）；缺席 = 该环跳过。
   */
  appDefaultModelSelection?: ModelSelection;
  permissionTimeoutMs?: number;
  compact?: AutoCompactPolicyConfig;
  targetCompletionVerification?: { enabled?: boolean };
  midConversationSystem?: {
    mode?: "auto" | "force";
  };
  subagents?: {
    enabled?: boolean;
    // foreground subagent 没有任何 child 事件的最大静默时间；默认对齐模型流 idle timeout。
    inactivityTimeoutMs?: number;
    autoBackgroundMs?: number;
    backgroundBashMaxMs?: number;
    outputRootDir?: string;
    profiles?: readonly AgentProfile[];
    // 键集单一事实源 = shared 的 BuiltInSubagentName 联合（builtin-subagent-catalog.md R5）。
    // 原内联二名 Record 与契约漂移：bootstrap 实际穿透的是五键对象（含 bundled 预置三名），
    // 类型面却只声明二键，收敛到 shared 类型避免第二份硬编码键集。
    builtInModelSelectionOverrides?: BuiltInSubagentModelSelectionOverrides;
    /**
     * 每次新派生子 Agent 前读取最新已提交配置（Markdown + agents-state.json）。
     * 由 bootstrap 注入；core 只消费结果，不缓存跨派生的可变 profile 快照。
     * 缺席时沿用启动快照（旧宿主）；恢复既有 child 始终使用启动快照
     * （specs/agent-teams-derived-config.md R7）。
     */
    loadCurrentProfiles?: LoadCurrentSubagentProfiles;
    // 一次性会话（-p）装配期声明 "foreground"：port 层单点把全部派发重写为前台
    // （runInBackground→false）并压制 autoBackgroundMs——一次性进程在最终消息后退出，
    // 任何后台化都等于丢结果（subagent-background-tristate.md R3）。
    // 缺省 "honor"：尊重调用三态与 profile.background 默认，交互式会话零变化。
    backgroundPolicy?: "honor" | "foreground";
    // 编排方案 Phase 3（specs/agent-peer-messaging.md R0）：同父兄弟点对点通信。
    // 装配期定值、默认关闭——不 flag 化就等于默认削弱现有 depth-1 安全故事；运行中不翻转。
    peerMessaging?: { enabled?: boolean };
    // 编排方案 Phase 4（specs/subagent-nesting-budget.md R3）：子代理链的最大深度
    // （策略值，装配期定值；缺省 1 = 现状硬深度 1）。生效值经
    // resolveEffectiveSubagentMaxDepth——树级预算闸落地前硬封 1（fail-closed）。
    maxDepth?: number;
  };
  toolAllowlist?: readonly string[];
  toolDisallowlist?: readonly string[];
  /**
   * Defaults to main. Explore child runtimes use the explore toolset to opt into
   * 只读探索工具白名单；是否包含 direct Glob/Grep 由 embedded search branch 决定。
   * 主模式下 allowlist 仅做直接交集过滤，explore 子运行时还会补齐默认只读白名单。
   */
  toolset?: "main" | "explore";
  toolConcurrency?: { maxConcurrency?: number };
  runtimeFeatures?: {
    /**
     * 是否注册 node_repl 工具（js）。
     * 由 bootstrap 根据 ACode 官方插件启停推导，不由普通插件 manifest 自声明。
     */
    nodeRepl?: boolean;
    /**
     * 是否允许 node_repl 注入 agent.browsers。还需要宿主提供 browserControlPort。
     */
    browserUse?: boolean;
    /** 是否把 CUA broker 凭据注入共享 node_repl；不代表注册独立 CUA MCP。 */
    computerUse?: boolean;
    /**
     * 官方 browser-use plugin 的 docs 资产目录。由 bootstrap 从 plugin metadata.rootPath 推导，
     * 不属于 plugin manifest schema。
     */
    browserDocumentationRoot?: string;
  };
  modelAnomalyGuard?: Partial<ModelAnomalyGuardConfig>;
  /**
   * 跨回合 auto-resume 参数与长期开关（specs/turn-auto-resume.md「配置面」，
   * modelAnomalyGuard 同构）：bootstrap 从 config 链物化；运行态计数/定时器/暂停
   * overlay 只住 core runtime/auto-resume coordinator 的进程内内存。
   */
  autoResume?: Partial<AutoResumeConfig>;
  /**
   * 宿主团队唤醒参数与逃生阀（specs/host-team-wake.md R7）：bootstrap 从 config 链物化；
   * 运行态计数/世代/ack 只住 core runtime/team-wake owner 的进程内 per-runtime 内存。
   */
  agentTeams?: { hostWake?: Partial<AgentTeamsHostWakeConfig> };
  mcp?: {
    enabled?: boolean;
    servers?: Record<string, McpServerConfig>;
    /**
     * Process-local provenance supplied by bootstrap after resolving bundled
     * official plugins. Never derive this list from serialized MCP config.
     */
    trustedOfficialCuaServerNames?: readonly string[];
  };
  /**
   * Session 冻结的 Plugin 身份 catalog。
   * 由 bootstrap 在 App 创建时从 plugin loader 结果构建；runtime 只读，
   * 用于 turn start 解析 `plugin://` 引用并与 live inventory 取交集。
   */
  pluginReferenceCatalog?: PluginReferenceCatalog;
  hooks?: HooksRuntimeConfig;
  bashShellSelection?: ExecutionShellSelection | undefined;
  embeddedSearchBackend?: EmbeddedSearchBackend;
  /** 根 Session runtime 创建时固定；false 只关闭 Bash 的 bfs/ugrep prelude。 */
  nativeSearchEnhancementsEnabled?: boolean;
  memory?: MemoryRuntimeConfig;
  /**
   * K6 Ambient 预算感知调度（specs/ambient-budget-scheduler.md R5）：默认**关闭**——
   * 开启是显式用户决策。控制两处门：Schedule 工具注册（runtime-tools）与
   * AmbientRunner 启动（bootstrap ambient 装配）。形态对齐 runtimeFeatures 的
   * 「装配期推导注入」：CLI/协议 call-level runtimeConfig 是唯一入口，runtime 只读消费。
   */
  ambient?: { enabled?: boolean };
  /** 历史恢复允许未绑定；只有完整选择才能创建本轮执行 Model。 */
  modelSelection?: ModelSelection;
  titleGeneration?: {
    enabled?: boolean;
    modelSelection?: ModelSelection;
    timeoutMs?: number;
  };
  parentSessionId?: SessionId;
  taskType?: SessionTaskType;
  // 编排方案 Phase 4（specs/subagent-nesting-budget.md R1/R3）：depth 谱系事实。
  // 三者都由父在 child config 构造点自填（机械保证，调用方给不了错值）：
  /** 本 runtime 在子代理链中的深度；根会话缺席（≡0），depth-1 child 为 1。 */
  subagentDepth?: number;
  /** 链根的会话 id（树级预算的键与 origin 归属用；根会话缺席 ≡ 自身 sessionId）。 */
  rootSessionId?: SessionId;
  /** 链根建链时刻的模式快照——权限天花板锚根（R1）；根会话缺席 ≡ 自身当前模式。 */
  rootMode?: CollaborationMode;
  /**
   * 闲时轮执行事实（specs/subagent-nesting-budget.md R5-1 / 审计 §6.1）：本 runtime 的
   * 模型执行携带 off-peak 闲时轮 override 语义时置位。显式 override 只作用当层，但
   * override 模型经工厂链传到任意深度、孙层的 launchOptions 看不到显式参数——事实随
   * config 透传后，background 派发拒绝按「有效 override」判定，不再逐层失效。
   */
  offPeakSubagentExecution?: boolean;
  /**
   * 动态工作流开关：Host 判定后经
   * ACode Protocol 下发，runtime 只消费。**缺席即开启**，保留 TUI 默认值；
   * headless 按 --enable-workflow 显式传 true/false（默认 false），workflow_child 继承父配置。
   * false 会关闭十个工作流工具，不改变其他工具的注册策略。
   */
  dynamicWorkflowEnabled?: boolean;
  /**
   * 脚本工作流（RunWorkflow / /ultracode）产品开关：Host 折叠出口
   * （resolveScriptWorkflowModeWithLocalOverride）判定后经 v4 createSession 下发，runtime
   * 只消费。**缺席即开启**（与 dynamicWorkflowEnabled 同极性）：缺席代表调用方不参与本机
   * 门控（TUI、headless、workflow_child、legacy 会话），必须保留工具面；显式 false 才下架
   * RunWorkflow。这是与 dwf 总闸合取的第二道门（任一 false 即不注册），见
   * tool-allowlist.ts 与 workflow-tool-names.ts。不改变其他工具的注册策略。
   */
  scriptWorkflowEnabled?: boolean;
  /**
   * 工具按需检索模式（specs/tool-search.md R1/R3）：Runtime 创建/冷恢复时固定的
   * 单一所有者；热恢复不变，fork/子 Agent 沿现有 config 继承链透传。缺席 = off
   *（旧 Host/旧配置缺省），off 时请求投影与注册面零行为变化。
   */
  toolSearchMode?: import("@acode/contracts").ToolSearchMode;
  /**
   * 派生项目身份（权限 project_id、项目记忆目录）使用的目录（上游 v4 A1）。受管 worktree
   * 会话映射回源仓库中对应路径，与 Hook Trust 继承同一规则（§6.6.3）；缺省 = 工作区根。
   */
  projectDirectory?: string;

  // Context Builder config
  systemPrompt?: string;
  /**
   * 动态工作流子代理的身份输入：在场即让
   * context builder 走「基座 + 工作流子代理契约 + persona 叠加」路径，而不是把 persona 当
   * `systemPrompt` 整段替换。与 `systemPrompt` 互斥（builder 抛错）。
   */
  workflowActor?: { name?: string; persona?: string };
  /**
   * Selects the subagent-specific context builder for child runtimes. The
   * builder still receives env/date/model data through the normal runtime
   * context snapshot, but assembles provider-visible system sections with the
   * subagent prompt shape instead of the main ContextBuilder stack.
   */
  subagentContext?: {
    agentPrompt: string;
    userInstructions?: ResolvedUserInstructions;
  };
  language?: string;
  outputStyle?: OutputStylePromptConfig;
  agentName?: string; // Default: "acode-agent"
  workingDirectory?: string; // Required for context builder
  /**
   * 工作区身份根（权限熔断锚点、projectId 推导）：构造期锁定、runtime 生命周期内不变。
   * 缺省 = workingDirectory（主会话等既有构造点）。子代理派生必须显式传父 runtime 的
   * 锁定根——否则父 Bash cd 漂移后，child 会把漂移后的 cwd 当工作区根，
   * breaker.pathEscapeWrite 对工作区内文件误报（specs/subagent-parent-inheritance.md R1）。
   */
  workspaceRoot?: string;
  /**
   * 调用方传入的实际工作区路径表示，用于 session 持久化与本地身份恢复。
   * 文件和命令执行仍只使用规范化后的 workingDirectory。
   */
  workspacePath?: string;
  /** 仅用于持久化隔离；文件与命令执行仍使用 workingDirectory。 */
  workspaceIdentity?: WorkspaceId;
  envInfo?: EnvInfo; // Optional, will be auto-detected if not provided
  currentDate?: string; // YYYY-MM-DD, resolved by adapter when omitted
  userInstructions?: UserInstructionsOptions; // AGENTS.md
  projectContext?: ProjectContext; // auto-detected if not provided
  skillMetadataBudget?: number;
}

/**
 * updateConfig 的 patch 类型（specs/built-in-output-styles.md R3）：三处声明
 * （runtime/methods/config.ts、runtime/internal-methods.ts、runtime/agent-runtime.ts）
 * 共用本命名类型，消除三份内联 Pick 的漂移面。与既有 Pick 的唯一差异是 outputStyle
 * 额外接受**内建风格名**（字符串），由 config.ts 入口经 resolveOutputStyleSelection
 * 单点解析；AgentRuntimeConfig.outputStyle 的存储类型不变（解析后的对象）。
 */
export type RuntimeConfigUpdatePatch = Omit<
  Pick<AgentRuntimeConfig, "mode" | "planEnabled" | "language" | "outputStyle">,
  "outputStyle"
> & {
  /** 内建风格可按名选择（大小写不敏感）；对象透传为自定义风格；显式 undefined = 清除。 */
  outputStyle?: OutputStylePromptConfig | string;
};

export interface ResumeSessionOptions {
  /** 中止 cold-resume admission wait；不会伪造 Workspace Hook review decision。 */
  abortSignal?: AbortSignal;
  traceContext?: TraceContext;
  /** 兼容已有调用方；数组未绑定代际/修订，恢复使用锁内权威读取并要求上层重新读取。 */
  persistedMessages?: MessageWithParts[];
  /**
   * 本次 invocation 已解析出的 mode。显式 --mode 与 headless 默认 yolo 都属于调用级覆盖，
   * 必须高于历史 session mode；交互式 resume 未指定时保持 undefined，让历史 mode 生效。
   */
  modeOverride?: CollaborationMode;
}

export interface MainTurnCacheHitAggregate {
  requestCount: number;
  totalInputTokens: number;
  totalCacheReadTokens: number;
  totalCacheWriteTokens: number;
}

export type BackgroundTaskNotificationSealReason = "subagent_terminal" | "subagent_cancelled";

export interface SealBackgroundTaskNotificationsInput {
  reason: BackgroundTaskNotificationSealReason;
  traceContext?: TraceContext;
}

export interface PendingModelChangeTimeline {
  createdAt: number;
  fromModel?: ModelSelection;
  fromModelLabel?: string;
  requestId: string;
  toModel: ModelSelection;
  toModelLabel: string;
}

export interface EnqueueSubagentMessageInput {
  responseId: string;
  agentId: string;
  agentType: string;
  childSessionId: SessionId;
  childToolCallId: string;
  parentToolCallId?: string;
  summary: string;
  message: string;
  traceContext: TraceContext;
}

export interface MemoryRuntimeConfig {
  cliStorageRoot?: string;
  enabled?: boolean;
  /** 是否调度成功 Main turn 后的自动 Extraction；缺省按 true 处理。 */
  extractionEnabled?: boolean;
  storageRoot?: string;
  use?: boolean;
  workspaceIdentity?: string;
}

export interface AgentRuntimeDeps {
  agentTelemetry?: AgentExecutionTelemetryPort;
  agentTelemetryCausation?: AgentTelemetryCausation;
  agentTelemetryCausationMode?: "child" | "linked_root";
  appVersion?: string;
  /**
   * GUIDE 宿主接线②（specs/guide-live-build-section.md「宿主接线登记」）：内置 slash
   * 命令表只读投影（cli command-center 注册表 → createACodeApp options → 本 deps →
   * executor liveBuildSnapshotPort）。缺席 = 快照命令子节保持磁盘 best-effort 面。
   */
  builtInSlashCommandNames?: readonly string[];
  /**
   * GUIDE 宿主接线④：plugin/bundled agents 名单只读投影（"名 (来源类别)" 行，
   * bootstrap create-app 计算）。缺席 = 快照 agents 子节保持「not visible」注记。
   */
  hostAgentNames?: readonly string[];
  eventStore: SessionEventStorePort;
  sessionStore?: SessionStorePort;
  sessionMailboxPort?: SessionMailboxPort;
  modelFactory: RuntimeModelFactory;
  /** 可选宿主能力：解析未来执行的显式意图；不用于修改已冻结 Model。 */
  resolveEffectiveModelSelection?: (selection: ModelSelection) => EffectiveModelSelectionResult;
  modelIoDir?: string;
  providerRuntimeHeadersPort?: ProviderRuntimeHeadersPort;
  permissionService?: PermissionService;
  permissionBroker?: PermissionBrokerPort;
  toolScheduler?: ToolScheduler;
  toolRegistry?: ToolRegistry;
  toolExecutor?: ToolExecutor;
  hookRunner?: HookRunner;
  workspaceHookAdmission?: WorkspaceHookRuntimeAdmissionPort;
  workspaceHookSnapshot?: WorkspaceHookBundleSnapshot;
  executionPort?: ExecutionPort;
  /** browser-use 控制端口；透传到 ToolExecutionContext.browserControlPort 供 node_repl 使用。 */
  browserControlPort?: BrowserControlPort;
  fileSystemPort?: FileSystemPort;
  httpClientPort?: HttpClientPort;
  imageProcessorPort?: ImageProcessorPort;
  pdfDocumentPort?: PdfDocumentPort;
  skillPort?: SkillPort;
  mcpPort?: McpPort;
  subagentPort?: SubagentPort;
  /** child runtime 的 peer 窄面（specs/agent-peer-messaging.md R1）；flag 开启时由 runner 铸造、subagent.ts 注入。 */
  peerMessagingPort?: import("../subagent/peer-messaging.js").PeerMessagingPort;
  coordinatorResponsePort?: CoordinatorResponsePort;
  /** 工作流 actor 提交终态结果的端口；存在即作为 submit_result 工具的注册门。 */
  workflowSubmitPort?: WorkflowSubmitPort;
  /**
   * mono 子代理的 typed `submit_result`：在场时注册的工具声明是 `{ result: <这份 schema> }` 而非
   * 任意 JSON。只改
   * provider 可见的声明与 strict 资格；handler、权限、终止语义与 workflowSubmitPort 单独在场时相同。
   * 没有端口时忽略（端口才是注册门）。
   */
  workflowSubmitSchema?: JsonSchema;
  /**
   * 工作流 actor 升级阻塞问题的端口；存在即作为 escalate 工具的注册门。与 workflowSubmitPort 同一注入方式与同一条门。
   */
  workflowEscalatePort?: WorkflowEscalatePort;
  /**
   * 模型请求的进程级准入端口：在场时
   * 每次模型请求尝试先经它拿票据；沿调用上下文到 adapter。dwf actor runtime 拿 driver 的 per-actor
   * 包装（受闸门约束），主 runtime 拿治理器的 observer（只喂信号）；缺席即不设闸门。
   */
  modelRequestAdmission?: ModelRequestAdmission;
  workflowPort?: WorkflowPort;
  /**
   * K2 对话内 Swarm 任务图（specs/swarm-task-graph.md R5）：plan 工具族的注册门与
   * turn 间隙调度面（store + runner 的 runtime 级绑定面）。与 workflowPort 同款装配：
   * 端口在场即注册 plan 工具（workflow 子会话只见只读 PlanStatus，推导在 runtime-tools.ts）；
   * 缺席 = 本会话不参与 swarm（纯内存无工具面），bootstrap 装配 swarm-plan-runtime.ts。
   */
  swarmPlanPort?: SwarmPlanPort;
  /** workflow run 的提交/观察/取消端口；存在即 CreateWorkflow 真启动，缺席则回占位诊断。 */
  dynamicWorkflowRunPort?: DynamicWorkflowRunPort;
  dynamicWorkflowSnippetPort?: DynamicWorkflowSnippetPort;
  /** 模型目录端口；缺席则 ListModels 报能力缺席，CreateWorkflow 的 subagent_model 被拒。 */
  modelCatalogPort?: ModelCatalogPort;
  runtimeTaskRegistry?: RuntimeTaskRegistry;
  artifactStore?: ToolArtifactStorePort;
  /**
   * 话题历史附件与频道回复的 Host 端口（B4）：只在 App 托管会话注入。
   * 缺席 = ReadTopicResource / ReplyToChannel 整族不注册（与 Open/swarm 同款端口门）。
   */
  topicResourcePort?: TopicResourcePort;
  /**
   * 会话控制绑定（上游 v4 CLI session-control）：由 bootstrap 的可信启动装配注入
   *（CLI binding / App binding），runtime 只经 sessionControlForRuntime 收口注册与执行。
   * 缺席 = 本会话没有会话工具（子代理、workflow child 等）。
   */
  sessionControl?: SessionControlBinding;
  /** 对话内可视化片段存储（specs/gen-ui-visualize.md）；缺席时写入工具报不可用、投影不核对。 */
  visualizationFragmentStore?: VisualizationFragmentStorePort;
  automationPort?: AutomationPort;
  offPeakPort?: OffPeakPort;
  /**
   * K6 Ambient 预算感知调度（specs/ambient-budget-scheduler.md 接线批）：Schedule 工具的
   * 依赖闭包面——queue 是 ambient 域自持有的磁盘队列实例（bootstrap 装配经显式数据根
   * 构造，与 runner 共享同一份），onScheduleCreated 是 handler 创建成功后的 runner
   * nudge/重启缝（R3「新 schedule 创建可重启 idle 循环」）。端口缺席（CLI 未装配 ambient
   * 或 flag 关）则 Schedule 工具不注册；注册门另需 config.ambient.enabled 显式 true
   * （runtime-tools.ts 推导，automationPort 同款流向）。
   */
  ambientSchedulePort?: {
    queue: AmbientScheduleQueue;
    onScheduleCreated?(item: ScheduledItem): void;
  };
  /** 开箱（Open 工具）平台端口；宿主提供（CLI native opener / desktop host 下发），
   * 缺席则 Open 工具不注册（spec K9 R2 的 port 门控）。 */
  platformOpenPort?: OpenPlatformPort;
  contextSourcePort?: ContextSourcePort;
  eventSink?: SessionEventSink;
  logger?: Logger;
  traceContext?: TraceContext;
  contextBuilder?: ContextBuilder; // Optional, will be created from config
  now?: () => Date;
  isRemoteWorkspace?: () => boolean;
  memoryRoot?: string;
  /** 产品 scratch 暂存区根（R5.2，spec managed-policy-floor-and-bypass-immune-breakers.md）：
   * app 构造期解析（`<storage.dir>/cli/scratch`），主会话与全部 child 构造点透传同一根；
   * pathEscapeWrite 豁免面第二根 + env-info 提示词引导的事实时点。缺席 = 豁免与引导均不生效。 */
  scratchRoot?: string;
}

export interface RuntimeModelFactoryInput {
  selection: ModelSelection;
  /** 只绑定到本次创建的 Model，不进入公共 ModelRequest 或 Session 持久化。 */
  requestDependencies?: ModelRequestDependencies;
}

export type RuntimeModelFactory = (input: RuntimeModelFactoryInput) => Model;

/**
 * 面向协议客户端的 provider runtime headers 端口。
 *
 * 入参的 sessionId 必须能路由到客户端持有的会话。child runtime 的账本身份不能
 * 直接用于客户端请求，否则客户端无法找到会话并返回响应，首个模型请求会一直等待。
 * 子 runtime 通过 deriveChildClientPorts 派生端口，将请求路由到父端口绑定的客户端会话。
 */
export interface ProviderRuntimeHeadersPort {
  shouldRefreshBeforeModelRequest?(input: { providerId: string; modelId: string }): boolean;
  refreshBeforeModelRequest(input: {
    accountAccess?: ACodeProviderAccountAccess;
    abortSignal?: AbortSignal;
    modelId: string;
    providerId: string;
    reason: "model-request";
    sessionId: SessionId;
    traceContext: TraceContext;
    turnId?: TurnId;
  }): Promise<{
    headersApplied: boolean;
    requestAuth?: ModelRequestAuth;
  }>;
}

export interface TurnResult {
  response: string;
  turnId: TurnId;
  traceId: TraceId;
  usage?: ModelUsageSummary;
  events: SessionEvent[];
  projection: SessionProjection;
}

/**
 * 标准 Submission Selection 的执行期约束。它不携带 Provider/Model 静态事实，
 * 也不会成为 Session Selection 的第二份来源。
 */
export interface ModelExecutionContext {
  /** 仅当前 Turn 跳过自动 Project Memory Extraction；不修改 Session Memory 配置。 */
  memoryExtraction?: "skip";
  selectionScope: "execution";
  requestDependencies?: ModelRequestDependencies;
  subagents?: {
    foregroundModel: "submission";
    background: "deny";
  };
}

export interface ExecuteTurnOptionsBase {
  abortSignal?: AbortSignal;
  browserAmbientContext?: {
    tabCount: number;
    currentUrl?: string;
  };
  continueActiveTargetAfterTurn?: boolean;
  displayInput?: string;
  /**
   * 斜杠命令触发回显（specs/slash-command-echo.md）：bootstrap resolver 展开成功时携带。
   * core 只透传——进 TurnStarted payload 与用户消息 metadata（冷热同形），不参与模型输入。
   * 语义与 displayInput 同生：resolver 展开成功才在场。
   */
  customCommand?: CustomCommandInvocationMeta;
  /**
   * `input` 从此下标起是调用方追加的引擎文本（dwf ask 尾注 / nudge）。只进 TurnStarted 与用户
   * 消息 metadata 供 GUI 折叠；模型历史、持久 text part 仍是全文（amend-resume 的转录复制要全文）。
   */
  epilogueStart?: number;
  inputId?: string;
  intent?: TurnInputIntentMetadata;
  queryId?: QueryId;
  inputSource?: SyntheticUserMessageSource;
  inputPresentation?: RuntimeInputPresentation;
  inputVisibility?: MessageVisibility;
  originMeta?: BackgroundResultOriginMeta;
  /** 仅用于冻结 background notification batch 的整批因果来源，不用于展示。 */
  backgroundSource?: BackgroundResultOriginMeta["backgroundSource"];
  /** 由 runtime command drain 计算，表示本轮消费过 subagent 后台结果。 */
  backgroundSubagentResultConsumed?: boolean;
  /** 由 runtime command drain 计算，表示本轮消费过 dynamic-workflow run 的通知（完成 / 提问）。 */
  workflowResultConsumed?: boolean;
  recordedInputMessageId?: MessageId;
  skipInputRecord?: boolean;
  skipUserPromptSubmitHooks?: boolean;
  targetId?: string;
  /** 仅当前 turn 对 provider 隐藏的工具；不修改 session runtime 的持久工具面。 */
  toolDisallowlist?: readonly string[];
  traceContext?: TraceContext;
  /** 当前 Submission 的 Selection 只用于本次执行，并可绑定逐请求依赖。 */
  modelExecution?: ModelExecutionContext;
  /**
   * turn 激活（beginActiveTurn 之后）时回调一次。编排方案 Phase 3 前置修复
   * （specs/subagent-pending-message-drain.md R1）：子代理的 sink 注册 flush 与 turn
   * 启动存在竞态，竞态输掉的挂起消息在 turn 起点经该钩子补投。钩子不得抛（调用方
   * 包裹；turn.ts 侧另有兜底），缺席安全——其余 executeTurn 调用方零影响。
   */
  onTurnStarted?: () => void;
}

export type ExecuteTurnOptions = ExecuteTurnOptionsBase &
  import("@acode/contracts").TurnBackgroundAttribution;

/**
 * Core prompt admission 的调用参数。Bootstrap 只提供输入事实和期望投递语义，
 * start/queue 的选择由持有该 session 状态的 AgentRuntime 原子完成。
 */
export type PromptAdmissionOptions = ExecuteTurnOptions & {
  commandKind?: "sendText" | "sendGoalCommand" | "compact";
  delivery?: "auto" | "start_turn" | "steer_active_turn";
  expectedTurnId?: TurnId;
  /** busy 时的产品队列语义；附件或不可 steer 时由 Core 回退 queue。 */
  queueDelivery?: "guide" | "queue";
  /** queue promotion 等内部调用要求 admission 必须 idle，否则直接拒绝。 */
  requireIdle?: boolean;
};

export type PromptAdmissionReceipt =
  | {
      kind: "started";
      completion: Promise<TurnResult>;
      turnId: TurnId;
    }
  | TurnSteerResult;

export type ActiveTargetLoopTrigger = "manual" | "user-prompt" | "task-notification";

export interface ContinueActiveTargetLoopOptions {
  abortSignal?: AbortSignal;
  inputId?: string;
  intent?: TurnInputIntentMetadata;
  traceContext?: TraceContext;
  trigger: ActiveTargetLoopTrigger;
  verifyBeforeFirstContinue?: boolean;
}

export interface ActiveForegroundExecutionState {
  controller: AbortController;
  disposeParentAbort: () => void;
  foregroundExecutionId: string;
  preserveQueueAutoDrainOnCancel: boolean;
}

export interface StopActiveForegroundExecutionOptions {
  expectedForegroundExecutionId?: string;
  preserveQueueAutoDrainOnCancel?: boolean;
  reason?: string;
}

export type StopActiveForegroundExecutionResult =
  | { kind: "stopped"; foregroundExecutionId: string }
  | { kind: "idle" }
  | { kind: "mismatch"; activeForegroundExecutionId: string };

export type ForegroundPromotionLeaseMode = "after-current" | "idle-only";

export interface ForegroundPromotionLeaseState {
  leaseId: string;
  promotedInputId: string;
}

export type AcquireForegroundPromotionLeaseResult =
  | { kind: "acquired"; leaseId: string }
  | { kind: "busy" }
  | { kind: "conflict"; leaseId: string };

export interface ActiveTurnInfo {
  kind: ActiveTurnKind;
  /** 本轮的 inputId（TurnStarted.inputId 的同一个值）；workflow run 的发起锚点从这里取。 */
  inputId?: string;
  queueLength: number;
  steerable: boolean;
  turnId: TurnId;
}

export interface WorkspaceRewindRestoredFile {
  action: "delete" | "restore";
  bytesWritten?: number;
  path: string;
}

export interface WorkspaceRewindResult {
  checkpoint?: CheckpointCreatedPayload;
  evaluation?: RewindTargetEvaluation;
  restoredFiles: WorkspaceRewindRestoredFile[];
  response: string;
  rewindId: string;
  strategy: RewindStrategy;
}

export type WorkspaceFileRewindAction = "restore" | "delete";

export type WorkspaceFileRewindUnsafeReason =
  | "checkpoint_missing"
  | "checkpoint_unreadable"
  | "external_modified"
  | "file_read_failed"
  | "unsupported_checkpoint";

export interface WorkspaceFileRewindSafeFile {
  action: WorkspaceFileRewindAction;
  operationCount: number;
  path: string;
  toolNames: string[];
}

export interface WorkspaceFileRewindUnsafeFile {
  currentHash?: string;
  expectedHash?: string;
  message?: string;
  operationCount: number;
  path: string;
  reason: WorkspaceFileRewindUnsafeReason;
  toolNames: string[];
}

export interface WorkspaceFileRewindIgnoredFile {
  operationCount: number;
  path: string;
  reason: "bash_ignored";
  toolNames: string[];
}

export interface WorkspaceFileRewindPreview {
  canApply: boolean;
  ignoredFiles: WorkspaceFileRewindIgnoredFile[];
  safeFiles: WorkspaceFileRewindSafeFile[];
  unsafeFiles: WorkspaceFileRewindUnsafeFile[];
}

export interface WorkspaceFileRewindApplyResult {
  applied: boolean;
  preview: WorkspaceFileRewindPreview;
  response: string;
}

export interface ConversationRewindResult {
  branchGeneration?: number;
  evaluation?: RewindTargetEvaluation;
  keptMessageCount: number;
  response: string;
  rewindId: string;
  strategy: RewindStrategy;
  targetMessageId: MessageId;
}

export interface WorkspaceForkResult {
  checkpoint?: CheckpointCreatedPayload;
  copiedMessageCount: number;
  forkedSessionId: SessionId;
  parentSessionId: SessionId;
  targetMessageId: MessageId;
  targetCheckpointId?: string;
  restoredFiles: WorkspaceRewindRestoredFile[];
  response: string;
}

/** V4 resolver 已固定的目标 product turn raw transcript segment。 */
export type StableConversationForkTarget = StableForkTargetMetadata;

/** 显式 none 或完整 fork 点 goal/verifier 快照；undefined 不属于新数据。 */
export type StableConversationForkGoalBoundary = StableForkGoalBoundaryMetadata;

export type StableConversationForkChildMetadata = ForkChildSessionMetadata;

/**
 * fork 到同一 workspace 下另一个 cwd（受管 worktree，上游 v4 A1，docs/git/worktree.md §8.2）。
 * bootstrap 负责解析并校验；core 只写入子会话。
 */
export interface StableConversationForkTargetCwd {
  /** 子会话 cwd，同时写入 session.directory / path。workspaceID 沿用父会话（本地为空）。 */
  directory: string;
  /** 权限与记忆使用的项目 ID：由 cwd 映射回源仓库路径派生（§6.6.3），映射失败时按 cwd。 */
  projectID: ProjectId;
  /** 追加在复制历史之后的 "已创建 worktree" 时间线事实。 */
  worktreeCreation: import("@acode/contracts").WorktreeCreationFact;
}

export interface StableConversationForkOptions {
  forkedSessionId?: SessionId;
  modelSelection?: ModelSelection;
  goalBoundary: StableConversationForkGoalBoundary;
  sourceCommandId: string;
  revisionAtDecision?: number;
  target: StableConversationForkTarget;
  traceContext?: TraceContext;
  targetCwd?: StableConversationForkTargetCwd;
}

/** 从父会话稳定落盘边界创建隐藏副屏 child；不复制 goal/queue/阻塞运行态。 */
export interface SelectionSideChatCreateOptions {
  modelSelection?: ModelSelection;
  sourceCommandId: string;
  revisionAtDecision?: number;
  traceContext?: TraceContext;
}

export interface ConversationBeforeInputForkOptions {
  modelSelection?: ModelSelection;
  forkedSessionId?: SessionId;
  goalBoundary: StableConversationForkGoalBoundary;
  sourceCommandId: string;
  targetMessageId: MessageId;
  targetProductTurnId: string;
  targetTranscriptTurnId: string;
  initialInput: ForkCommitBundle["initialInput"];
  commandFact: ForkCommitBundle["commandFact"];
  traceContext?: TraceContext;
}

export interface WorkspaceCheckpointSummary {
  checkpointId: string;
  compactBoundaryId?: string;
  coveredByCompact?: boolean;
  createdAt: Date;
  diffRef?: string;
  fileCount?: number;
  messageId: MessageId;
  targetMessageId?: MessageId;
  toolMessageId?: MessageId;
  preview?: string;
  scope: RewindScope;
  snapshotRef: string;
}

export interface RuntimeTurnFileChangeEntry {
  afterContent?: string;
  beforeContent: string | null;
  fallbackAdditions: number;
  fallbackDeletions: number;
  path: string;
  toolNames: Set<string>;
  writeCount: number;
}

export type RuntimeTurnFileChangeMap = Map<string, RuntimeTurnFileChangeEntry>;

export interface CompactTimelineContext {
  operationId: string;
  messageId: MessageId;
  partId: PartId;
  trigger: CompactTrigger;
  phase: CompactPhase;
  compactReason: CompactReason;
  sourceCommandId?: string;
  startedAt: number;
  preCompactTokenCount?: number;
}

export interface ResumeSessionResult extends SessionHistoryHydrationResult {
  directory: string;
  /** 当前恢复候选：允许仅有有效模型身份供界面补选档位，不代表 Runtime 已绑定。 */
  modelSelection?: ModelSelection;
  /** resume 是否写回了当前 materialization 无法完整反映的 compact 修补事实。 */
  persistedMessagesReloadRequired: boolean;
  readFileStateRestoredCount: number;
  readFileStateSkippedRangeReadCount: number;
  readFileStateSkippedUnreadableEditCount: number;
  traceId: TraceId;
}

export interface PermissionDecisionResult {
  allowed: boolean;
  reason?: string;
  modifiedInput?: unknown;
  permissionUpdates?: PermissionUpdate[];
}

export interface ExecuteToolsOptions {
  automationTurn?: boolean;
  offPeakTurn?: boolean;
  signal?: AbortSignal;
  traceContext?: TraceContext;
  /** 仅透传给当前 turn 同步等待的 Agent child。 */
  subagentModelOverride?: import("@acode/contracts").SubagentRunOptions["modelOverride"];
  model?: Model;
  onBatchStart?: (toolCallIds: string[]) => Promise<void>;
}

export interface ExecuteToolsResult {
  results: ToolExecutionResult[];
  events: SessionEvent[];
}

export type ActiveTurnKind = "regular" | "compact" | "rewind";

export const INLINE_TEXT_ATTACHMENT_MAX_BYTES = 64 * 1024;

export const INLINE_MEDIA_ATTACHMENT_MAX_BYTES = 20 * 1024 * 1024;

export const MAX_IMAGE_ATTACHMENT_DIMENSION = 2000;

export interface ResolvedTurnAttachment {
  contentBlock: ModelMessageContentBlock;
  filename?: string;
  metadata: AttachmentStorageMetadata;
  mime: string;
  source?: FilePartSource;
  url: string;
}

export interface PreparedImageData {
  dataUrl: string;
  mediaType: string;
  metadata?: AttachmentStorageMetadata["image"];
}

export interface ActiveTurnSteeringState {
  kind: ActiveTurnKind;
  // active turn 被 Stop 时，goal reminder 不能插进尚未闭合的 tool results。
  // deferral 只在 regular model/tool loop 内打开，退出 loop 时先关闭再物化 pending。
  goalStateChangeReminderDeferralOpen: boolean;
  pendingGoalStateChangeReminder?: {
    text: string;
  };
  pendingInputs: PendingTurnInput[];
  steerable: boolean;
  traceContext: TraceContext;
  turnId: TurnId;
  /** 本轮的 inputId（与 TurnStarted.inputId 同源）；regular turn 在 beginActiveTurn 时记下。 */
  inputId?: string;
}

export interface ActiveTurnStartReservation {
  kind: ActiveTurnKind;
  traceContext: TraceContext;
  turnId: TurnId;
}

export interface DrainedPendingInputDiagnostics {
  injectedMessageIds: MessageId[];
  /** 行内 Guide 本身携带的原子 Submission 配置；由下一次 model-step 边界消费。 */
  intent?: TurnInputIntentMetadata;
  latestMessageId: MessageId | undefined;
  pendingInputIds: string[];
  queryIds?: QueryId[];
  /** 本次 drain 已提交 canonical history 的不可变 entries，供 turn-local query 同步推进。 */
  runtimeEntries: readonly RuntimeMessageEntry[];
  /** 本次 drain 注入的输入附带的工具隐藏列表，下一次 provider 请求必须继续生效。 */
  toolDisallowlist?: readonly string[];
}

export interface ProviderContextUsageSnapshot {
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  contextUsageTokens?: number;
  inputTokens: number;
  messageCount: number;
  model: { providerId: Model["providerId"]; modelId: Model["modelId"] };
  outputTokens?: number;
  recordedAt: number;
  traceId: TraceId;
  turnId?: TurnId;
}

export interface RunModelTextRequestOptions {
  abortSignal?: AbortSignal;
  /** 普通 turn 的固定分支代际；provider 调用边界复查，不从实时状态重新捕获。 */
  branchGeneration?: number;
  assistantMessageId: MessageId;
  events: SessionEvent[];
  maxOutputTokens?: number;
  latestRealUserMessageIndex?: number;
  messages: ModelInputMessage[];
  /** 与 messages 按索引对应的 canonical 来源，仅用于本地用量统计。 */
  sourceEntries?: readonly (RuntimeMessageEntry | undefined)[];
  /** 与 messages 同索引的全部来源条目（MCS 合并提醒的归因）；context 组成分类优先使用。 */
  originEntries?: readonly (readonly RuntimeMessageEntry[])[];
  model: Model;
  onStreamSnapshot?: (snapshot: RuntimeModelStreamSnapshot) => void;
  onStreamReasoningDelta?: (text: string) => void;
  onStreamTextDelta?: (text: string) => void;
  onStreamToolCall?: (toolCall: ModelToolCall) => void;
  onModelNetworkStatus?: (event: ModelNetworkStatusEvent) => void;
  streamRecovery?: ModelStreamRecoveryStatus;
  tools: ModelToolContract[];
  traceContext: TraceContext;
}

export interface RuntimeModelStreamSnapshot {
  reasoning: ModelReasoningContentBlock[];
  text: string;
}

export interface StreamedToolExecutionResult {
  input: Record<string, unknown>;
  ledgerRecorded?: boolean;
  partID: PartId;
  result: ToolExecutionResult;
  toolCallId: ToolCallId;
}

export interface RuntimeModelTextResult {
  contextUsageBreakdown?: ContextUsageBreakdownItem[];
  finishReason: string;
  providerMetadata?: Record<string, unknown>;
  reasoning?: ModelReasoningContentBlock[];
  text: string;
  toolCalls?: ModelToolCall[];
  usage: ModelUsage;
}

export type ParsedRewindCommand =
  | {
      action: "apply";
      targetCheckpointId?: string;
    }
  | {
      action: "fork";
      targetCheckpointId?: string;
    }
  | {
      action: "cascade-message";
      scope: RewindScope;
      targetMessageId: MessageId;
    }
  | {
      action: "message";
      scope: RewindScope;
      targetMessageId: MessageId;
    }
  | {
      action: "status";
    };

export type ContextUsageTokenMethod = "estimated" | "provider_count" | "proportional_estimate";

export type ContextUsageConfidence = "high" | "medium" | "low";

export interface ContextUsageMetric {
  chars: number;
  confidence: ContextUsageConfidence;
  tokenMethod: ContextUsageTokenMethod;
  tokenizer: string;
  tokens: number;
}

export interface ContextUsageCategory extends ContextUsageMetric {
  name: string;
  percentTokens: number;
  source:
    | "system_prompt"
    | "meta_user_context"
    | "skills"
    | "tool_prompt"
    | "system_tool_schemas"
    | "mcp_tool_schemas"
    | "messages";
}

export interface ContextUsageToolDetail extends ContextUsageMetric {
  name: string;
  readOnly?: boolean;
  serverName?: string;
  sideEffectScope?: string;
  source: "system_tool" | "mcp_tool";
}

export interface ContextUsageSkillDetail extends ContextUsageMetric {
  name: string;
  path: string;
  scope: string;
  source: string;
}

export interface ContextUsageMessageRoleBreakdown extends ContextUsageMetric {
  count: number;
  role: string;
}
