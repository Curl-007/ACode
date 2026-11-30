// ============================================================
// Tool Types - Core tool types for registry and executor
// ============================================================

import type {
  ExecutionShellSelection,
  AutomationPort,
  OffPeakPort,
  EmbeddedSearchBackend,
  ExecutionPort,
  BrowserControlPort,
  FileSystemPort,
  HttpClientPort,
  ImageProcessorPort,
  PdfDocumentPort,
  ModelMessageContent,
  ModelContentProtection,
  Model,
  CoordinatorResponsePort,
  DynamicWorkflowRunPort,
  DynamicWorkflowSnippetPort,
  ModelCatalogPort,
  RiskLevel,
  SessionId,
  SessionEvent,
  SessionModePort,
  SessionStorePort,
  SkillPort,
  SkillTelemetryMetadata,
  SubagentRunOptions,
  SubagentPort,
  ToolArtifactStorePort,
  TopicResourcePort,
  VisualizationFragmentStorePort,
  TraceContext,
  TraceId,
  TurnId,
  WorkflowPort,
  WorkflowEscalatePort,
  WorkflowSubmitPort,
} from "@acode/contracts";
import type {
  CollaborationMode,
  JsonSchema,
  ModelToolSideEffectScope,
  PermissionBrokerReasonSource,
  PermissionCapabilityGroup,
  PermissionRuleBehavior,
  PermissionRuleValue,
  PermissionUpdate,
  ProviderNativeToolSpec,
  ToolExecutionMode,
  ToolCancellationPolicy,
  ToolContractDeclaration,
  ToolResultBudgetStrategy,
  ToolResultDisplayPayload,
  ToolTimeoutPolicy,
  ToolExecutionSpanWriter,
  ToolExecutionTelemetry,
} from "@acode/contracts";
import type {
  PersistedReadFileStateMetadata,
  PersistedReadFileStateTool,
} from "./read-file-state-metadata.js";
import type { SessionControlBinding } from "./session-control/contract.js";
import type { PackageScriptSource } from "./handlers/bash-target-risk/types.js";
import type { RuntimeTaskRegistry } from "../runtime-task/contract.js";
import type {
  ToolHandlerFailure,
  ToolInputAdjustmentResult,
  ToolInputResolutionContext,
  ToolInputResolutionResult,
} from "./input-resolution-types.js";

export type {
  ToolHandlerFailure,
  ToolInputAdjustmentResult,
  ToolInputResolutionContext,
  ToolInputResolutionResult,
} from "./input-resolution-types.js";

// -----------------------------------------------
// Tool Metadata
// -----------------------------------------------

export interface ToolMetadata {
  name: string;
  description?: string;
  modelInstructions?: readonly string[];
  allowedInPlanMode?: boolean;
  readOnly: boolean;
  destructive: boolean;
  concurrentSafe: boolean;
  requiresUserInteraction?: boolean;
  timeoutMs?: number;
  maxOutputBytes?: number;
  sideEffectScope: ModelToolSideEffectScope;
  riskLevel: RiskLevel;
  needsApproval: boolean;
  providerVisible?: boolean;
  /**
   * 声明该工具是“成功即终止 turn”的终态工具：一旦返回成功结果，executor 就在该结果上挂
   * turnControl 终止当前 turn。这是工具的内在能力声明（像 concurrentSafe/destructive），
   * 由 executor 读取，而不是在调用点按工具名猜测。submit_result 用它实现 actor 的终态提交。
   */
  stopTurnOnSuccess?: boolean;
  /** MCP discovery 的可信展示来源；只参与 UI 投影，不参与权限判定。 */
  mcpPresentation?: {
    serverName: string;
    toolName: string;
    description?: string;
    /** 来自声明 acode_official 鉴权的 MCP server；仅用于信任其结果里的结构化标识。 */
    official?: boolean;
    /** 归属插件（namespaced server → PluginReferenceCatalog）；display.ui 的展示与键位用。 */
    pluginId?: string;
    /** 工具 `_meta.ui` 归一化结果：有它就把结果画成 MCP App 卡片（上游 v4 plugin-ui）。 */
    ui?: import("@acode/shared/mcp-apps").McpToolUiDescriptor;
  };
  /**
   * 工具按需检索（specs/tool-search.md R4）：声明该内置工具的 schema 默认不常驻
   * 请求，模型需经 ToolSearch 检索后用 DeferredToolCall 调用。常驻名单
   *（Agent/AskUserQuestion/Bash/Edit/Glob/Grep/Read/Skill/Write 与两个控制工具）
   * 不声明本字段；MCP 工具经 mcpPresentation 默认 defer，不逐个声明。
   */
  shouldDefer?: boolean;
  /** defer 豁免：true 时即使 shouldDefer/MCP 默认命中也永不 defer（波 1 不预置豁免）。 */
  alwaysLoad?: boolean;
  /** 搜索辅助文案：只进搜索索引（searchHint 权重低于名称/别名），不进工具 schema。 */
  searchHint?: string;
}

// -----------------------------------------------
// Tool Execution Context
// -----------------------------------------------

export type ToolRuntimeScope = "main" | "subagent";

export interface BackgroundTaskControlStopOptions {
  /** 谁在停：TaskStop 填 "model"，终态通知据此措辞。 */
  initiator?: "user" | "model";
  strict: true;
  traceContext?: TraceContext;
}

export interface BackgroundTaskControlStopResult {
  command?: string;
  ok: boolean;
  reason?:
    | "background_task_cancel_not_supported"
    | "background_task_not_found"
    | "background_task_not_running";
  status?: string;
  taskId: string;
  type?: string;
}

export interface BackgroundTaskControlPort {
  stopBackgroundTask(
    taskId: string,
    options: BackgroundTaskControlStopOptions,
  ): Promise<BackgroundTaskControlStopResult>;
}

export interface ToolExecutionContext {
  toolCallId: string;
  /**
   * 当前 Tool 的实时观测写入器。Handler 只能通过窄接口写事实，不能接触原始 OTel Span。
   */
  telemetry?: ToolExecutionSpanWriter;
  /** 当前工具调用是否属于 automation 派发轮；写工具 handler 用它做最终权限校验。 */
  automationTurn?: boolean;
  /** 当前工具调用是否属于闲时任务派发轮；OffPeakCreate handler 用它做最终拒绝。 */
  offPeakTurn?: boolean;
  /**
   * 确认窗放行时用户改的设置里**真正生效**的那几项（键 = 工具自己的入参名，`null` = 回到默认）。
   * 由 executor 调 {@link ToolEntry.applyInputAdjustments} 产出；handler 用它向模型说明
   * 「批准之前用户改过设置」——模型的 tool_use 块还留着它自己传的那一份。
   * 缺席 = 这次调用没有经确认窗调整任何设置（本仓目前只有 CreateWorkflow / AmendWorkflow 声明）。
   */
  inputAdjustments?: Readonly<Record<string, unknown>>;
  traceContext?: TraceContext;
  traceId: TraceId;
  spanId?: string;
  parentSpanId?: string;
  abortSignal: AbortSignal;
  backgroundTaskControlPort?: BackgroundTaskControlPort;
  emitEvent?: (event: SessionEvent) => Promise<void>;
  executionPort?: ExecutionPort;
  /** browser-use 控制端口；node_repl 的 agent.browsers.* 经此执行。缺省则 browser 不可用。 */
  browserControlPort?: BrowserControlPort;
  /** 官方 browser-use plugin docs 资产目录；只在 browser-use 启用时用于 agent.browsers.documentation()。 */
  browserDocumentationRoot?: string;
  fileSystemPort?: FileSystemPort;
  httpClientPort?: HttpClientPort;
  imageProcessorPort?: ImageProcessorPort;
  pdfDocumentPort?: PdfDocumentPort;
  model?: Model;
  /** Core Server 对前台 child 的 Selection override。 */
  subagentModelOverride?: SubagentRunOptions["modelOverride"];
  skillPort?: SkillPort;
  subagentPort?: SubagentPort;
  /** peer 窄面（specs/agent-peer-messaging.md R1/R2）：flag 开启时注入 child runtime。 */
  peerMessagingPort?: import("../subagent/peer-messaging.js").PeerMessagingPort;
  coordinatorResponsePort?: CoordinatorResponsePort;
  /** 工作流 actor 提交终态结果并等待引擎裁决的端口；仅在 workflow actor 会话注入。 */
  workflowSubmitPort?: WorkflowSubmitPort;
  /** 工作流 actor 升级阻塞问题并等待主代理作答的端口；仅在 workflow actor 会话注入。 */
  workflowEscalatePort?: WorkflowEscalatePort;
  artifactStore?: ToolArtifactStorePort;
  /**
   * 仅可信根会话装配；子代理不继承此控制权。
   * 来源是启动装配（CLI/App binding，经 runtime 的 sessionControlForRuntime 过滤），
   * 工具 JSON 不能选择 surface 或重建调用者。
   */
  sessionControl?: SessionControlBinding;
  /**
   * 对话内可视化片段（::visualize）的存储端口；缺席则 WriteVisualizationFragment
   * 报能力缺席的业务失败（不静默假装写入成功——模型会去发一条永远渲染不出的引用）。
   */
  visualizationFragmentStore?: VisualizationFragmentStorePort;
  automationPort?: AutomationPort;
  offPeakPort?: OffPeakPort;
  sessionStore?: SessionStorePort;
  sessionModePort?: SessionModePort;
  workflowPort?: WorkflowPort;
  /** workflow run 提交端口；缺席则 CreateWorkflow 回占位诊断而不启动。 */
  dynamicWorkflowRunPort?: DynamicWorkflowRunPort;
  /** dwf snippet 同步执行端口；缺席则 EvalWorkflowSnippet 报能力缺席的业务失败。 */
  dynamicWorkflowSnippetPort?: DynamicWorkflowSnippetPort;
  /** 模型目录端口；缺席则 ListModels 报能力缺席，CreateWorkflow 的 subagent_model 被拒。 */
  modelCatalogPort?: ModelCatalogPort;
  runtimeTaskRegistry?: RuntimeTaskRegistry;
  readFileState?: ReadFileStateMap;
  recordReadFileStateMetadata?: (metadata: PersistedReadFileStateMetadata) => void;
  /** 记录 Skill resolved metadata；仅用于 telemetry，不改变模型可见结果。 */
  recordSkillTelemetryMetadata?: (metadata: SkillTelemetryMetadata) => void;
  bashShellSelection?: ExecutionShellSelection;
  embeddedSearch?: ToolEmbeddedSearchContext;
  /**
   * 工具按需检索的 executor 侧事实（specs/tool-search.md R8）：请求准备单点生成、
   * 随执行注入；ToolSearch 用它做启用准入，DeferredToolCall 用它做目标准入。
   * 缺席 = 本请求未启用搜索（handler 必须拒绝，不猜）。
   */
  toolSearch?: import("@acode/contracts").ToolSearchExecutionContext;
  setWorkingDirectory?: (cwd: string) => Promise<void> | void;
  workingDirectory: string;
  workspaceRoot: string;
  workspaceIdentity?: string;
  remoteSessionId?: string;
  clientMode?: "desktop-continuous" | "web-remote-replayable";
  deliveryKind?: "desktop-continuous" | "web-remote-replayable";
  memoryRoot?: string;
  runtimeScope?: ToolRuntimeScope;
  providerVisibleToolNames?: readonly string[];
  /**
   * GUIDE 宿主接线（specs/guide-live-build-section.md「宿主接线登记」①②③）：
   * 运行中构建的事实只读投影，Skill 工具装配点（skill-live-build）消费。
   * 缺席 = 快照子节按 R3 降级（version 标 unavailable、命令/MCP 保持磁盘 best-effort）。
   */
  liveBuildSnapshotPort?: LiveBuildSnapshotPort;
  /**
   * 话题历史附件与频道回复的 Host 端口（B4）：只在 App 托管会话注入。
   * 缺席则 ReadTopicResource / ReplyToChannel 报能力缺席的业务失败，不静默假装成功。
   */
  topicResourcePort?: TopicResourcePort;
  sessionId: SessionId;
  turnId?: TurnId;
}

/** GUIDE 实时节宿主事实端口（装配链：cli __CLI_VERSION__/command-center → runtime deps → executor）。 */
export interface LiveBuildSnapshotPort {
  /** ① CLI 版本（构建期 __CLI_VERSION__ 经 createACodeApp options.version 透传）。 */
  version?: string;
  /** ② 内置 slash 命令表只读投影（cli command-center 注册表）。 */
  builtInCommandNames?: readonly string[];
  /** ④ plugin/bundled agents 名单投影（"名 (来源类别)" 行，只列名不泄配置）。 */
  hostAgentNames?: readonly string[];
  /** ③ MCP 连接态 name→state 投影（「已配置」升级「已连」）；失败/缺席 = 磁盘配置面。 */
  getMcpConnectionStates?: () => Promise<readonly LiveBuildMcpConnectionState[]>;
}

/** MCP 连接态投影条目（state 取 McpServerStatusKind 词汇，字符串透传不做第二闭集）。 */
export interface LiveBuildMcpConnectionState {
  name: string;
  state: string;
}

export interface ToolEmbeddedSearchContext {
  backend?: EmbeddedSearchBackend;
  enabled: boolean;
  findAndGrepEnabled?: boolean;
}

export interface ReadFileStateEntry {
  path: string;
  content: string;
  offset?: number;
  limit?: number;
  isPartialView: boolean;
  readAt: Date;
  sourceTool?: PersistedReadFileStateTool;
  revisionId?: string;
  mtimeMs?: number;
  sizeBytes?: number;
}

export type ReadFileStateMap = Map<string, ReadFileStateEntry>;

// -----------------------------------------------
// Tool Handler
// -----------------------------------------------

// tool handler 用该返回值表达可预期业务失败；成功 output 不使用此保留形状。
export interface ToolInputValidationContext {
  runtimeTaskRegistry?: RuntimeTaskRegistry;
}

export type ToolInputValidationResult = { result: true } | ToolHandlerFailure;

export type ToolHandler<TInput = unknown, TOutput = unknown> = (
  input: TInput,
  context: ToolExecutionContext,
) => Promise<TOutput>;

// -----------------------------------------------
// Tool Entry
// -----------------------------------------------

export interface ToolEntry extends ToolContractDeclaration {
  aliases?: readonly string[];
  /**
   * Host-issued atomicity policy for model content. Only an authority-verified
   * registration path may set this; executor code must never infer it from a
   * tool name or from model-visible content.
   */
  modelContentProtection?: ModelContentProtection["kind"];
  /**
   * Optional provider-visible character threshold for tools whose upstream contract
   * budgets UTF-16 characters rather than UTF-8 bytes.
   */
  maxModelChars?: number;
  /**
   * MIME type for provider-visible model content persisted by the result budget.
   * Defaults to the handler result shape when omitted.
   */
  resultArtifactContentType?: string;
  metadata: ToolMetadata;
  /**
   * 只由宿主验证后的可信来源写入；不能从模型可见的 MCP 名称或 descriptor 推导。
   */
  permissionCapabilityGroup?: PermissionCapabilityGroup;
  executionMode?: ToolExecutionMode;
  providerNative?: ProviderNativeToolSpec;
  handler: ToolHandler;
  /** 当前 turn 模型能力对 provider descriptor 与 executor schema 的同源投影。 */
  resolveModelContract?: (context: ToolExecutionModelContext) => {
    description?: string;
    inputSchema?: JsonSchema;
  };
  validateInput?: (
    input: unknown,
    context: ToolInputValidationContext,
  ) => ToolInputValidationResult;
  /**
   * 把模型发出的入参**归一化成将要发生的执行事实**。executor 在 `validateInput` 之后、
   * PreToolUse hook 之前调用，返回值直接替换 `executionInput`。
   *
   * 位置就是全部的意义。此后 hook、项目权限规则、权限事件载荷、`prepareApproval`、handler
   * 读到的都是同一份归一化输入，于是三件事一次到位：
   *   1. 策略不被绕开——一条扫描脚本的 PreToolUse hook 在 saved run 上也能看到真正的脚本；
   *   2. 跨版本可见——入参通道对每个客户端版本都是无 schema 的透传，而 display 通道不是；
   *   3. 确认与执行同字节——只解析一次，那份字节一路带到 handler，不存在批准 A 跑 B。
   *
   * 因此返回值必须仍然满足 `inputSchema` / `runtimeInputSchema`（hook 改写后 executor 会
   * 再校验一次）。解析失败回 {@link ToolHandlerFailure}，executor 在 hook 之前收口——那是
   * 业务失败，不是基础设施故障，不该先打断用户一次确认。
   */
  resolveInput?: (
    input: unknown,
    context: ToolInputResolutionContext,
  ) => Promise<ToolInputResolutionResult> | ToolInputResolutionResult;
  /**
   * 确认窗里用户改的设置（`answer.content` → `PermissionBrokerResult.adjustments`）在**放行之后**
   * 落到本次调用（spec apps/acode-cli/specs/workflow-confirmation-settings.md）。executor 只在
   * allow/modify 且本钩子在场时调用，随后归一化并用工具的 `runtimeInputSchema` 复核；返回
   * {@link ToolHandlerFailure} 即整次调用失败（什么都没启动）。
   *
   * 为什么只能是工具自己的钩子：executor 按键名通用改写入参，等于批准之后执行用户没看过的
   * 字节——那是权限面的缺口。实现必须只认自己声明的设置键，其余键原样忽略；
   * `applied` 只列真正生效的改动（含 `null`），handler 据它向模型说明。
   */
  applyInputAdjustments?: (
    input: unknown,
    adjustments: Readonly<Record<string, unknown>>,
    context: ToolInputResolutionContext,
  ) => Promise<ToolInputAdjustmentResult> | ToolInputAdjustmentResult;
  formatModelContent?: (output: unknown) => ModelMessageContent;
  formatPersistedModelContent?: (
    input: ToolPersistedModelContentInput,
  ) => ModelMessageContent | undefined;
  resolveTimeoutBudgetMs?: (
    input: unknown,
    context?: ToolExecutionModelContext,
  ) => number | undefined;
  resolvePermissionCapability?: (
    input: unknown,
    context?: ToolRuntimePermissionCapabilityContext,
  ) => ToolRuntimePermissionCapability | undefined;
  /**
   * 权限能力上下文的异步前置（R6 边界⑥收口，spec
   * apps/acode-cli/specs/npm-script-body-scan.md R1/R5）。executor 的
   * `resolveToolPermission` 与 hook 改写复核在构造 capability/规则策略/权限上下文
   * 之前 await 本钩子，把结果并入 `ToolRuntimePermissionCapabilityContext`——
   * capability 合并、规则建议收窄与熔断器/反射门拿到同一份注入。
   *
   * 为什么是独立钩子而不是 `resolvePermissionCapability` 自己做 IO：capability
   * 钩子是同步的（permission 链路在多处同步消费它），而 `npm run <script>` 的
   * package.json scripts 必须异步预读。Bash 用它预取 `packageScripts`；其它工具
   * 不声明即零开销。实现必须容错不抛（预取失败 = 上下文缺席 = 各消费点按 legacy
   * 语义判定，绝不让预取故障阻断权限链路）。
   */
  resolvePermissionCapabilityContextAsync?: (
    input: unknown,
    context: ToolRuntimePermissionCapabilityContext,
  ) => Promise<
    | Partial<Pick<ToolRuntimePermissionCapabilityContext, "packageScripts" | "scannedDirectories">>
    | undefined
  >;
  resolvePermissionRulePolicy?: (
    input: unknown,
    context?: ToolRuntimePermissionCapabilityContext,
  ) => ToolPermissionRulePolicy | undefined;
  /**
   * Last word on an `ask` decision, owned by the tool. Runs after the permission service
   * has already decided to ask, so it can only narrow the ask to a pass (`proceed`) or
   * enrich it with a preview — it can never turn an allow into an ask.
   *
   * Synchronous like the other permission hooks: it inspects the input the executor
   * already holds and must not perform I/O on the approval path. A tool that needs to
   * read the world before it can build a preview belongs in {@link resolveInput}, which
   * runs earlier, is async, and whose result the whole downstream chain shares.
   */
  prepareApproval?: (input: unknown) => ToolApprovalGate;
  inputSchema: JsonSchema;
  runtimeInputSchema?: unknown;
  runtimeOutputSchema?: unknown;
  timeout: ToolTimeoutPolicy;
  cancellation: ToolCancellationPolicy;
}

export type ToolApprovalGate =
  | { gate: "proceed" }
  | { gate: "ask"; display?: ToolResultDisplayPayload };

export interface ToolPermissionRulePolicy {
  evaluateRules: (
    behavior: PermissionRuleBehavior,
    rules: readonly PermissionRuleValue[],
  ) => boolean;
  suggestedPermissionUpdates: PermissionUpdate[];
}

export interface ToolPersistedModelContentInput {
  output: unknown;
  content: string;
  persistedPath: string;
  originalBytes: number;
}

export interface ToolRuntimePermissionCapability {
  /** guarded 危险文法命中的规则 id（上游 v4 A6b）：单次确认，先于 allow 规则。 */
  userApprovalRule?: string;
  allowedInPlanMode?: boolean;
  destructive?: boolean;
  needsApproval?: boolean;
  readOnly?: boolean;
  requiresUserInteraction?: boolean;
  riskLevel?: RiskLevel;
  sideEffectScope?: ModelToolSideEffectScope;
  permission?: Partial<ToolContractDeclaration["permission"]>;
}

export interface ToolRuntimePermissionCapabilityContext {
  runtimeScope?: ToolRuntimeScope;
  /** 当前协作档（guarded 危险文法判定用；上游 v4 A6b）。 */
  mode?: CollaborationMode;
  /**
   * 实际 shell 选择（specs/bash-cmd-readonly-policy.md）：能力判定必须用它——
   * 经 cmd.exe 执行的命令不能用 Bash AST 证明只读，否则审批过的 CMD 命令被重新标只读。
   */
  bashShellSelection?: ExecutionShellSelection;
  workingDirectory?: string;
  workspaceRoot?: string;
  /**
   * npm/pnpm/yarn/bun run 的 package.json scripts 预解析结果（R6 边界⑥收口，
   * spec npm-script-body-scan.md R1）。由 {@link ToolEntry.resolvePermissionCapabilityContextAsync}
   * 异步预取后并入；缺省（undefined）= 未接线/legacy，run 族维持 safe 直通。
   */
  packageScripts?: readonly PackageScriptSource[];
  /**
   * 预取实际读过/走过的目录（扫描覆盖证据，对抗验证 F1②，spec
   * npm-script-body-scan.md R1/R2）。与 packageScripts 同源注入：run 族目标目录的
   * enclosing 命中只有被它覆盖时才可信任，否则 fail-closed confirm。
   */
  scannedDirectories?: readonly string[];
}

export interface ToolExecutionModelContext {
  model?: Model;
}

// -----------------------------------------------
// Execution Results
// -----------------------------------------------

export interface ToolExecutionResult {
  toolCallId: string;
  toolName: string;
  success: boolean;
  output: unknown;
  /**
   * 包装标记（specs/tool-search.md R6）：本次执行由 DeferredToolCall 解包换绑而来
   * 时携带严格字面量 "DeferredToolCall"。toolName/state.input 已是目标工具的事实，
   * 标记只供 part metadata 与请求渲染恢复包装形态；重存/历史复制/分支恢复必须保留。
   */
  modelCallWrapper?: import("@acode/contracts").ModelCallWrapper;
  turnControl?: ToolExecutionTurnControl;
  followUpUserInput?: ToolExecutionFollowUpUserInput;
  display?: ToolResultDisplayPayload;
  modelContent?: ModelMessageContent;
  readFileStateMetadata?: PersistedReadFileStateMetadata;
  serialization?: ToolResultSerialization;
  /** Executor 汇总后的内部性能事实；不进入模型可见 Tool Output。 */
  performance?: ToolExecutionTelemetry;
  error?: {
    code?: string;
    detail?: string;
    type: string;
    message: string;
    reasonSource?: PermissionBrokerReasonSource;
    stack?: string;
  };
  durationMs: number;
  startedAt: Date;
  completedAt: Date;
}

export interface ToolExecutionFollowUpUserInput {
  input: string;
  reasonSource: PermissionBrokerReasonSource;
}

export interface ToolExecutionTurnControl {
  reason: "automation_create_limit" | "plan_exit_denied" | "subagent_terminal";
  stopTurnAfterResult: boolean;
}

export interface ToolResultSerialization {
  content: string;
  modelContent?: ModelMessageContent;
  originalBytes: number;
  /**
   * 实际进入模型请求的字节。对受保护 CUA 结构化帧，序列化文本里 image 块
   * 只渲染为短占位符，但真实 base64 栅格原样发送——因此这里 = 序列化文本
   * 字节 + 真实媒体载荷，成本/用量观测（setOutputBytes、turn-tool-usage、
   * usage-observability）不得少计图片。该 aggregate 是唯一公开计量状态。
   */
  returnedBytes: number;
  truncated: boolean;
  budgetStrategy: ToolResultBudgetStrategy;
  artifactPath?: string;
}

export interface ToolBatchResult {
  toolCallId: string;
  results: ToolExecutionResult[];
  allSucceeded: boolean;
}

// -----------------------------------------------
// Executable Tool Call
// -----------------------------------------------

export interface ExecutableToolCall {
  id: string;
  name: string;
  input: unknown;
}

// -----------------------------------------------
// Batch Events
// -----------------------------------------------

export type ToolBatchEvent =
  | { type: "batch_start"; parallelGroupIndex: number; toolCallIds: string[] }
  | {
      type: "batch_complete";
      parallelGroupIndex: number;
      results: ToolExecutionResult[];
    }
  | { type: "tool_start"; toolCallId: string }
  | { type: "tool_complete"; result: ToolExecutionResult }
  | { type: "error"; error: Error; toolCallId?: string };
