/* oxlint-disable eslint(max-lines) -- Bot 共享合约集中维护 provider、状态和 schema，保持类型与校验就近。 */
import { z } from "zod";
import { modelSelectionSchema, type ModelSelection } from "./model-selection.js";
import {
  ACODE_NATIVE_AGENT_ENGINE,
  getAgentEngineDescriptors,
  isAgentEngineId,
} from "./acode-agent-registry.js";
import type {
  ACodeConfigOption,
  ACodeElicitationRequest,
  ACodeElicitationQuestion,
  ACodePermissionRequest,
  ACodePromptAttachment,
  ACodeProvider,
  ACodeRiskLevel,
  ACodeStreamEvent,
  ACodeTaskMeta,
  ACodeTaskRuntimeStatus,
} from "./acode-task-types-core.js";
import { acodeInteractionRequestOriginSchema, acodePermissionResponseSchema, type ACodeInteractionRequestOrigin, type ACodePermissionResponse } from "./acode-interaction-types.js";
import type { Locale } from "./protocol.js";
import { channelContentPartsSchema } from "./channel-mention.js";
import { conversationQuotesSchema } from "./conversationSelection.js";
import { acodeProtocolTraceSchema } from "./acode-protocol-envelope.js";

export const botProviders = [
  "telegram",
  "webhook",
  "feishu",
  "lark",
  "weixin",
  "discord",
  "wecom",
] as const;

export type BotProvider = (typeof botProviders)[number];
export type FeishuBotProvider = Extract<BotProvider, "feishu" | "lark">;

/**
 * 定时任务完成后的 Bot 回推目标。只保留未来仍稳定的会话地址；当前消息 id/context token
 * 属于一次入站交互，不能持久化后复用。该字段由 Host 注入，模型工具参数不直接暴露。
 */
export const acodeAutomationBotDeliveryTargetSchema = z
  .object({
    provider: z.enum(["feishu", "lark", "weixin"]),
    botId: z.string().trim().min(1),
    providerUserId: z.string().trim().min(1),
    chatType: z.enum(["private", "group"]),
  })
  .strict();

export type ACodeAutomationBotDeliveryTarget = z.infer<
  typeof acodeAutomationBotDeliveryTargetSchema
>;

export function isFeishuBotProvider(provider: BotProvider): provider is FeishuBotProvider {
  return provider === "feishu" || provider === "lark";
}
export type BotContextMode = "draft" | "task";
export type BotReplyGranularity =
  | "assistant_changes"
  | "assistant_toolcalls_changes"
  | "summary_changes"
  | "streaming_card";

export const BOT_REPLY_GRANULARITIES = [
  "assistant_changes",
  "assistant_toolcalls_changes",
  "summary_changes",
  "streaming_card",
] as const satisfies readonly BotReplyGranularity[];

export const ALL_BOT_WORKSPACES = "*";
export const BOT_BIND_CODE_TTL_MS = 30_000;

/**
 * Bot 草稿缺省权限模式（services 与 UI 共用的单一事实源）。
 *
 * 安全加固 P0-3：远程聊天入口不可达全权限档（yolo/bypass）。bot createTask 的首条消息默认
 * 进入 **build** 审批模式——副作用工具照常经桌面 host 的审批闸弹窗，不静默执行。此前该缺省是
 * `yolo`（「一条聊天消息 → 远程任意命令执行」面），现回退到受审批的缺省，与引擎注册表
 * `defaultPermissionMode: "build"`（native）一致。需要 yolo 必须在桌面本地显式操作。
 */
export const BOT_DEFAULT_DRAFT_MODE = "build";

export interface BotWorkspaceRef {
  id: string;
  label: string;
  workspacePath: string;
  workspaceIdentity?: string;
}

export interface BotAllowedCommands {
  status: boolean;
  new: boolean;
  workspace: boolean;
  model: boolean;
  /** 已废弃：/engine 命令已随外部引擎槽位下线移除；字段仅为旧 bot-config.json 宽容解析保留。 */
  engine?: boolean;
  mode?: boolean;
  thoughtLevel: boolean;
  sandboxMode?: boolean;
  approvalPolicy?: boolean;
  reply: boolean;
}

export type BotCommandPolicy = BotAllowedCommands;

export interface BotCurrentOptions {
  modelSelection?: ModelSelection;
  mode?: string;
  sandboxMode?: string;
  approvalPolicy?: string;
  /**
   * 每 bot 默认引擎（持久化键 cli，与 botCurrentOptionsSchema 对齐）。
   * 草稿初始化读取它决定 provider；缺省 = native(glm)。
   */
  cli?: ACodeProvider;
}

export type BotReplyMode = BotReplyGranularity;

export interface BotConfig {
  id: string;
  name: string;
  provider: BotProvider;
  enabled: boolean;
  credentialRef?: string;
  webhookSecretRef?: string;
  webhookUrl?: string;
  webhookAuthHeaderName?: string;
  feishuAppId?: string;
  // 企业微信自建应用：corpid/agentid 为普通配置；CorpSecret 复用 credentialRef，回调 Token 复用 webhookSecretRef。
  wecomCorpId?: string;
  wecomAgentId?: string;
  wecomEncodingAESKey?: string;
  providerUserId?: string;
  displayName?: string;
  allowedWorkspaces: string[];
  allowedCommands: BotAllowedCommands;
  currentOptions: BotCurrentOptions;
  replyMode: BotReplyMode;
}

export interface BotPendingPermissionOption {
  requestId: string;
  optionId: string;
  command: "approve" | "deny";
  label: string;
  response: ACodePermissionResponse;
  handledAt?: number;
  /**
   * 创建卡片时权限请求的风险档（R2.7 风险分层守卫用）。可选 = 旧持久化状态宽容；
   * 守卫端缺失时 fail-closed 视为 high。持久化 schema 已同批加宽（批次 2 教训：
   * strict schema 不同步会静默剥离新键）。
   */
  riskLevel?: ACodeRiskLevel;
}

export interface BotPendingElicitation {
  taskId: string;
  requestId: string;
  runId: string;
  origin?: ACodeInteractionRequestOrigin;
  actorKey?: string;
  currentQuestionIndex: number;
  questions: ACodeElicitationQuestion[];
  answers: Record<string, string[]>;
  renderContext?: {
    kind: "plan_approval";
    plan: string;
  };
  expandedCustomAnswerQuestionIndexes?: number[];
  handledAt?: number;
}

export interface BotStructuredElicitationResponse {
  requestId: string;
  action: "accept" | "decline" | "cancel";
  content?: Record<string, unknown>;
}

export interface BotOutboundElicitationRequest {
  requestId: string;
  taskId: string;
  runId: string;
  currentQuestionIndex: number;
  questions: ACodeElicitationQuestion[];
  answers?: Record<string, string[]>;
  status?: "pending" | "completed" | "cancelled";
  expandedCustomAnswerQuestionIndexes?: number[];
  schema?: unknown;
}

export interface BotDraftOptions {
  provider: ACodeProvider;
  modelSelection?: ModelSelection;
  mode?: string;
}

export interface BotsConfigFile {
  version: 3;
  bots: BotConfig[];
}

/** 群聊/话题会话记录（B4）：唯一 owner 是 Host 的 bots 状态文件。 */
export interface BotGroupSession {
  /** 话题预备状态（B4-b）：每条待接入话题输入的阶段。 */
  preparation?: BotTopicPreparation[];
  chatId: string;
  chatMode?: "group" | "topic";
  threadId?: string;
  conversationThreadId?: string | null;
  rootMessageId?: string;
  /** 话题标题与链接（B4-b）：话题会话的展示字段。 */
  topicTitle?: string;
  topicUrl?: string;
  /** 仅群默认记录拥有此配置；话题按群授权检查读取。 */
  historyEnabled?: boolean;
  /** 仅成功接收首次输入后接入；leave 后保留任务但停止普通消息触发。 */
  topicActive?: boolean;
  /** 话题别名 → 任务与根消息（B4-b）：按别名继续话题。 */
  topicAliases?: Record<string, { taskId: string; rootMessageId: string }>;
  name: string;
  ownerId: string;
  enabled: boolean;
  taskIds: string[];
  /** 任务 → 工作区（B4-b）：群内多任务可能落在不同工作区。 */
  taskWorkspaces?: Record<string, { workspacePath: string; workspaceIdentity?: string }>;
  currentOptions: BotCurrentOptions;
  initiatorId?: string;
  authorizationId?: string;
  deliveries?: Record<string, BotGroupDelivery>;
  /** 自动回复连击防护（B4-b）：连续自动回复的计数与已处理消息。 */
  autoReplyGuard?: BotAutoReplyGuard;
  /** 后台话题历史游标（B4-b）。 */
  backgroundHistory?: BotBackgroundHistory;
  inputs?: Record<
    string,
    {
      taskId: string;
      /** 可信 Host 注入的输入来源（B4-b）：channel-reply 从这里解析可信目标，必填。 */
      source: BotGroupInputSource;
      admission?: "pending" | "accepted" | "rejected";
      progress?: BotGroupInputProgress;
    }
  >;
}

/** 自动回复连击防护（B4-b）：连续自动回复上限 5，超出后停止自动接话。 */
export const botAutoReplyGuardSchema = z
  .object({
    consecutive: z.number().int().min(0).max(5),
    messageIds: z.array(z.string().min(1)),
  })
  .strict();
export type BotAutoReplyGuard = z.infer<typeof botAutoReplyGuardSchema>;

/** 后台话题历史游标（B4-b）：revision 变化即需要重新拉取。 */
export const botBackgroundHistorySchema = z
  .object({ revision: z.string().min(1), checkpoint: z.string().min(1).optional() })
  .strict();
export type BotBackgroundHistory = z.infer<typeof botBackgroundHistorySchema>;

/** 话题预备状态（B4-b）：preparing → waitingStop → 接入，或 failed。 */
export const botTopicPreparationSchema = z
  .object({
    contentParts: channelContentPartsSchema.optional(),
    messageId: z.string().min(1),
    senderName: z.string(),
    text: z.string(),
    status: z.enum(["preparing", "waitingStop", "failed"]),
    error: z.string().optional(),
  })
  .strict();
export type BotTopicPreparation = z.infer<typeof botTopicPreparationSchema>;

/** Bot 自身身份（B4-b）：展示用，不授予执行权限。 */
export const botIdentitySchema = z
  .object({ name: z.string().min(1), openId: z.string().min(1).optional() })
  .strict();

/** 话题历史材料索引（B4-b）：CLI 只收轻量索引，原文留在 Host 归档与文本附件。 */
export const botTopicHistorySourceSchema = z
  .object({
    checkpoint: z.string().min(1).max(256),
    hasGap: z.boolean(),
    messageCount: z.number().int().min(0).max(201),
    resourceMessages: z
      .array(
        z
          .object({
            messageId: z.string().min(1).max(256),
            count: z.number().int().min(1).max(1000),
          })
          .strict(),
      )
      .max(201),
  })
  .strict();

/** 话题批次里的单条输入（B4-b）：attachmentIndexes 指向 Host 归档的附件顺序。 */
export const botTopicInputMessageSchema = z
  .object({
    contentParts: channelContentPartsSchema.optional(),
    messageId: z.string().min(1),
    senderId: z.string().min(1),
    senderName: z.string(),
    mentionedBot: z.boolean().optional(),
    text: z.string(),
    conversationQuotes: conversationQuotesSchema.optional(),
    attachmentIndexes: z.array(z.number().int().nonnegative()),
  })
  .strict();
export type BotTopicInputMessage = z.infer<typeof botTopicInputMessageSchema>;



export interface BotState {
  botId: string;
  /** 群聊会话记录（B4）：按 `getBotConversationKey` 派生，单聊不写。 */
  group?: BotGroupSession;
  workspacePath: string;
  workspaceIdentity?: string;
  workspaceId?: string;
  mode: BotContextMode;
  activeTaskId: string | null;
  draftOptions?: BotDraftOptions;
  pendingPermissionOptions?: BotPendingPermissionOption[];
  pendingElicitation?: BotPendingElicitation;
  telegramOffset?: number;
  weixinGetUpdatesBuf?: string;
  weixinActivatedAt?: number;
  updatedAt: number;
}

export type BotContextState = BotState;

export interface BotsStateFile {
  version: 3;
  bots: Record<string, BotState>;
}

export interface BotRuntimeInfo {
  /** 最近一次消息投递错误；独立于长连接状态，成功投递后清除。 */
  deliveryError?: string;
  botId: string;
  provider: BotProvider;
  status: "disabled" | "idle" | "polling" | "connected" | "error";
  messageId?: string;
  message?: string;
  lastUpdateAt?: number;
  offset?: number;
}

export interface BotActor {
  provider: BotProvider;
  botId: string;
  providerUserId: string;
  displayName?: string;
  chatType: "private" | "group";
  chatId?: string;
  /** 平台线程 id（飞书话题）。群默认消息为空。 */
  threadId?: string;
  /**
   * 会话级线程覆盖：`null` 表示显式回到群默认会话（不继承平台 threadId），
   * `undefined` 表示按平台 threadId 走。群键据此区分「群默认」与「话题」两条会话。
   */
  conversationThreadId?: string | null;
  /** 话题根消息 id：回复锚点失效时的降级目标。 */
  rootMessageId?: string;
  /** 本次入站的回复锚点；平台不接受时由 Host 降级。 */
  replyToMessageId?: string;
  providerMessageId?: string;
  providerContextToken?: string;
}

/**
 * Bot 输入的命令信封 clientId 前缀。CLI 据此识别 Bot 输入：Host 的 inputOrigin 对 Bot 也记为
 * desktop（Bot 驱动的是桌面会话），不能对 IM 用户声明桌面才有的设计模式
 *（packages/ui/specs/browser-design-mode-port.md §3.6）。
 */
export const BOT_INPUT_CLIENT_ID_PREFIX = "bot:";

export function formatBotInputClientId(input: {
  botId: string;
  chatId: string;
  senderId: string;
}): string {
  return `${BOT_INPUT_CLIENT_ID_PREFIX}${input.botId}:${input.chatId}:${input.senderId}`;
}

export function isBotInputClientId(clientId: string | null | undefined): boolean {
  return clientId?.startsWith(BOT_INPUT_CLIENT_ID_PREFIX) === true;
}

export type BotInboundAttachmentKind = "image" | "audio" | "video" | "file";

export interface BotInboundAttachment {
  id: string;
  kind: BotInboundAttachmentKind;
  filename: string;
  mimeType: string;
  sizeBytes?: number;
  providerFileId?: string;
  downloadUrl?: string;
  dataBase64?: string;
  localPath?: string;
  providerMetadata?: Record<string, string>;
}

export type BotCommand =
  | { type: "bind"; code: string }
  | { type: "help" }
  | { type: "status" }
  | { type: "new" }
  | { type: "reconnect" }
  | { type: "workspace.list" }
  | { type: "workspace.set"; value: string }
  | { type: "model.list" }
  | { type: "model.provider.set"; value: string }
  | { type: "model.set"; value: string }
  | { type: "mode.list" }
  | { type: "mode.set"; value: string }
  | { type: "thoughtLevel.list" }
  | { type: "thoughtLevel.set"; value: string }
  | { type: "task.list" }
  | { type: "task.set"; value: string }
  | { type: "reply.list" }
  | { type: "reply.set"; value: string }
  | { type: "stop" }
  | { type: "permission.respond"; value: string }
  | { type: "elicitation.respond"; value: string }
  | { type: "elicitation.submit" }
  | { type: "approve"; requestId: string; optionId: string }
  | { type: "deny"; requestId: string }
  | { type: "unknown"; name: string; raw: string }
  | { type: "selection.cancel" }
  | { type: "message"; text: string };

export interface SelectionPrompt {
  id: string;
  token?: string;
  title: string;
  currentId?: string;
  cancelLabel?: string;
  showCancel?: boolean;
  action:
    | "workspace.set"
    | "model.provider.set"
    | "model.set"
    | "mode.set"
    | "thoughtLevel.set"
    | "task.set"
    | "reply.set"
    | "permission.respond"
    | "elicitation.respond";
  options: Array<{
    id: string;
    label: string;
    description?: string;
  }>;
}

export interface BotInboundMessage {
  botId: string;
  actor: BotActor;
  /** Provider 校验后的结构化内容块（B4 话题批次）：正文仍是 text 的规范来源。 */
  contentParts?: z.infer<typeof channelContentPartsSchema>;
  text: string;
  attachments?: BotInboundAttachment[];
  elicitationResponse?: BotStructuredElicitationResponse;
  receivedAt?: number;
}

export interface BotOutboundMessage {
  botId: string;
  provider: BotProvider;
  providerUserId: string;
  text: string;
  /** 群聊回复锚点（话题内回复）；平台拒绝时 Host 按 groupReply 的降级规则退到根消息。 */
  replyToMessageId?: string;
  threadId?: string;
  rootMessageId?: string;
  locale?: Locale;
  selection?: SelectionPrompt;
  elicitation?: BotOutboundElicitationRequest;
  providerContextToken?: string;
}

export interface BotTaskSummary {
  taskId: string;
  title: string;
  status: ACodeTaskRuntimeStatus | "persisted-completed" | "persisted-error" | "unknown";
  workspacePath: string;
  workspaceIdentity?: string;
  provider?: ACodeProvider;
  model?: string;
}

export const BOT_TASK_BROADCAST_CHANNEL = "bots:task";
export const BOT_TASK_STREAM_BROADCAST_CHANNEL = "bots:task-stream";

export type BotTaskBroadcastEvent =
  | "created"
  | "prompt_sent"
  | "resumed"
  | "streaming"
  | "permission_request"
  | "permission_resolved"
  | "elicitation_request"
  | "elicitation_resolved"
  | "updated"
  | "completed"
  | "error";

export interface BotTaskBroadcastPayload {
  workspacePath: string;
  workspaceIdentity?: string;
  taskId: string;
  event: BotTaskBroadcastEvent;
  updatedAt: number;
  task?: ACodeTaskMeta;
  provider?: ACodeProvider;
  configOptions?: ACodeConfigOption[];
  prompt?: {
    content: string;
    attachments?: ACodePromptAttachment[];
    messageId: string;
    sentAt: number;
  };
  permissionRequest?: ACodePermissionRequest;
  elicitationRequest?: ACodeElicitationRequest;
  requestId?: string;
  error?: string;
}

export interface BotTaskStreamBroadcastPayload {
  workspacePath: string;
  workspaceIdentity?: string;
  taskId: string;
  event: ACodeStreamEvent;
  updatedAt: number;
}

export interface BotServiceStatus {
  botsCount: number;
  enabledBotsCount: number;
  contextsCount: number;
  botRuntime: BotRuntimeInfo[];
}

export interface BotProviderCallbackResult {
  ok: boolean;
  replies: BotOutboundMessage[];
  responseBody?: unknown;
  status?: number;
}

export const botAllowedCommandsSchema = z
  .object({
    status: z.boolean(),
    new: z.boolean(),
    workspace: z.boolean(),
    model: z.boolean(),
    // 已废弃：/engine 命令已移除（外部引擎槽位下线），新配置不会再写入这个字段。
    engine: z.boolean().optional(),
    mode: z.boolean().optional(),
    thoughtLevel: z.boolean(),
    sandboxMode: z.boolean().optional(),
    approvalPolicy: z.boolean().optional(),
    // 兼容旧 bot-config.json；/cli 命令已移除，新配置不会再写入这个字段。
    cli: z.boolean().optional(),
    reply: z.boolean(),
  })
  .strict();

export const botCommandPolicySchema = botAllowedCommandsSchema;

export const botCurrentOptionsSchema = z
  .object({
    modelSelection: modelSelectionSchema.optional(),
    mode: z.string().min(1).optional(),
    sandboxMode: z.string().min(1).optional(),
    approvalPolicy: z.string().min(1).optional(),
    // 兼容旧 bot-config.json；外部引擎槽位已下线，旧值（codex/opencode/gemini）解析时归一为 glm。
    cli: z
      .string()
      .optional()
      .transform((value) => (isAgentEngineId(value) ? value : ACODE_NATIVE_AGENT_ENGINE)),
  })
  .strict();

export const botDraftOptionsSchema = z
  .object({
    // 外部引擎槽位已下线：旧持久化的 codex/opencode/gemini 值解析时归一为 glm（唯一引擎）。
    provider: z
      .string()
      .transform((value) => (isAgentEngineId(value) ? value : ACODE_NATIVE_AGENT_ENGINE)),
    modelSelection: modelSelectionSchema.optional(),
    mode: z.string().min(1).optional(),
  })
  .strict();

const botElicitationOptionSchema = z
  .object({
    value: z.string(),
    label: z.string(),
    description: z.string().optional(),
  })
  .strict();

const botElicitationQuestionSchema = z
  .object({
    question: z.string(),
    header: z.string(),
    options: z.array(botElicitationOptionSchema),
    multiSelect: z.boolean().optional(),
  })
  .strict();

const botPendingElicitationSchema = z
  .object({
    taskId: z.string().min(1),
    requestId: z.string().min(1),
    runId: z.string().min(1),
    origin: acodeInteractionRequestOriginSchema.optional(),
    actorKey: z.string().min(1).optional(),
    currentQuestionIndex: z.number().int().min(0),
    questions: z.array(botElicitationQuestionSchema),
    answers: z.record(z.string(), z.array(z.string())),
    renderContext: z
      .object({
        kind: z.literal("plan_approval"),
        plan: z.string().min(1),
      })
      .strict()
      .optional(),
    expandedCustomAnswerQuestionIndexes: z.array(z.number().int().min(0)).optional(),
    handledAt: z.number().optional(),
  })
  .strict();

// ── 群聊/话题（B4）：投递记录、群卡片、话题历史、群输入进度 ──

export const botGroupDeliverySchema = z
  .object({
    /** 名字解析前的请求指纹；重复调用只读原回执，不因目录变化改发给其他人。 */
    channelReplyRequestHash: z
      .string()
      .regex(/^[a-f0-9]{64}$/u)
      .optional(),
    id: z.string().min(1),
    taskId: z.string().min(1),
    sourceCommandId: z.string().min(1).optional(),
    /** 发送时的应用与授权快照（B4-b）：回执与审计按它判定归属。 */
    appId: z.string().min(1).optional(),
    authorizationId: z.string().min(1).optional(),
    trace: acodeProtocolTraceSchema.optional(),
    text: z.string(),
    replyToMessageId: z.string().optional(),
    mentionedUserIds: z.array(z.string().min(1)).max(200).optional(),
    contentParts: channelContentPartsSchema.optional(),
    providerMessageId: z.string().optional(),
    threadId: z.string().min(1).optional(),
    rootMessageId: z.string().optional(),
    status: z.enum(["pending", "sent", "failed", "unknown", "invalidated"]),
    lastError: z.string().optional(),
    updatedAt: z.number(),
  })
  .strict();
export type BotGroupDelivery = z.infer<typeof botGroupDeliverySchema>;

export const botGroupCardSchema = z
  .object({
    chatId: z.string().min(1),
    threadId: z.string().min(1).optional(),
    conversationThreadId: z.string().min(1).nullable().optional(),
    taskId: z.string().nullable(),
    authorizationId: z.string().min(1),
  })
  .strict();
export type BotGroupCard = z.infer<typeof botGroupCardSchema>;

export const botTopicMessageSchema = z
  .object({
    id: z.string().min(1),
    chatId: z.string().min(1),
    threadId: z.string().min(1),
    senderId: z.string(),
    senderName: z.string().optional(),
    parentId: z.string().optional(),
    attachments: z.array(z.object({ name: z.string(), kind: z.string() }).strict()).optional(),
    senderType: z.enum(["user", "app"]),
    text: z.string(),
    createdAt: z.number(),
    kind: z.string(),
    controlCard: z.boolean().optional(),
    deleted: z.boolean().optional(),
  })
  .strict();
export type BotTopicMessage = z.infer<typeof botTopicMessageSchema>;

export const botTopicContextSchema = z
  .object({
    messages: z.array(botTopicMessageSchema).max(201),
    checkpoint: z.string().min(1),
    hasGap: z.boolean(),
  })
  .strict();
export type BotTopicHistoryBatch = z.infer<typeof botTopicContextSchema>;

/**
 * 可信 Host 注入的输入来源（B4-b）：身份展示不能反向授予执行权限。
 * 话题批次的边界与作用域在 schema 层就钉死（见 superRefine）。
 */
export const botGroupInputSourceSchema = z
  .object({
    botIdentity: botIdentitySchema.optional(),
    appId: z.string().min(1).optional(),
    contentParts: channelContentPartsSchema.optional(),
    authorizationId: z.string().min(1).optional(),
    botId: z.string().min(1),
    provider: z.enum(["feishu", "lark"]),
    chatId: z.string().min(1),
    threadId: z.string().min(1).optional(),
    rootMessageId: z.string().optional(),
    senderId: z.string().min(1),
    senderName: z.string(),
    mentionedBot: z.boolean().optional(),
    messageId: z.string().min(1),
    messages: z.array(botTopicInputMessageSchema).min(1).max(200).optional(),
    topicContext: botTopicContextSchema.optional(),
    topicHistory: botTopicHistorySourceSchema.optional(),
  })
  .strict()
  .superRefine((source, ctx) => {
    if (
      source.messages &&
      (!source.threadId ||
        source.messages.at(-1)?.messageId !== source.messageId ||
        new Set(source.messages.map((message) => message.messageId)).size !==
          source.messages.length)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["messages"],
        message: "Topic batch boundary mismatch",
      });
    }
    if (
      source.topicHistory &&
      (!source.threadId || source.topicHistory.checkpoint !== source.messageId)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["topicHistory"],
        message: "Topic history scope mismatch",
      });
    }
    if (
      source.topicContext &&
      (!source.threadId ||
        source.topicContext.checkpoint !== source.messageId ||
        source.topicContext.messages.some(
          (message) => message.chatId !== source.chatId || message.threadId !== source.threadId,
        ))
    )
      ctx.addIssue({
        code: "custom",
        path: ["topicContext"],
        message: "Topic context scope mismatch",
      });
  });
export type BotGroupInputSource = z.infer<typeof botGroupInputSourceSchema>;

export const botGroupInputStatusSchema = z.enum([
  "waiting",
  "working",
  "done",
  "failed",
  "stopped",
  "cancelled",
  "discarded",
]);
export type BotGroupInputStatus = z.infer<typeof botGroupInputStatusSchema>;

export const botGroupInputProgressSchema = z
  .object({
    status: botGroupInputStatusSchema,
    interruptionReason: z.literal("newMessage").optional(),
    cardMessageId: z.string().min(1).optional(),
    cardStatus: botGroupInputStatusSchema.optional(),
  })
  .strict();
export type BotGroupInputProgress = z.infer<typeof botGroupInputProgressSchema>;

export const botConfigSchema = z
  .object({
    id: z.string().min(1),
    name: z.string(),
    provider: z.enum(botProviders),
    enabled: z.boolean(),
    credentialRef: z.string().min(1).optional(),
    webhookSecretRef: z.string().min(1).optional(),
    webhookUrl: z.string().url().optional(),
    webhookAuthHeaderName: z.string().min(1).optional(),
    feishuAppId: z.string().min(1).optional(),
    wecomCorpId: z.string().min(1).optional(),
    wecomAgentId: z.string().min(1).optional(),
    wecomEncodingAESKey: z.string().min(1).optional(),
    providerUserId: z.string().min(1).optional(),
    displayName: z.string().optional(),
    allowedWorkspaces: z.array(z.string().min(1)),
    allowedCommands: botAllowedCommandsSchema,
    currentOptions: botCurrentOptionsSchema,
    replyMode: z.enum([
      "assistant_changes",
      "assistant_toolcalls_changes",
      "summary_changes",
      "streaming_card",
    ]),
  })
  .strict();

export const botsConfigFileSchema = z
  .object({
    version: z.literal(3),
    bots: z.array(botConfigSchema),
  })
  .strict();

export const botsStateFileSchema = z
  .object({
    version: z.literal(3),
    bots: z.record(
      z.string(),
      z.object({
        botId: z.string().min(1),
        workspacePath: z.string().min(1),
        workspaceIdentity: z.string().min(1).optional(),
        workspaceId: z.string().min(1).optional(),
        mode: z.enum(["draft", "task"]),
        activeTaskId: z.string().min(1).nullable(),
        draftOptions: botDraftOptionsSchema.optional(),
        pendingPermissionOptions: z
          .array(
            z.object({
              requestId: z.string().min(1),
              optionId: z.string().min(1),
              command: z.enum(["approve", "deny"]),
              label: z.string().min(1),
              response: acodePermissionResponseSchema,
              handledAt: z.number().optional(),
              // R2.7 风险分层：与 BotPendingPermissionOption.riskLevel 同批加宽——strict
              // schema 不接受新键会在持久化往返中静默剥离它，守卫端将全部 fail-closed。
              riskLevel: z.enum(["low", "medium", "high", "critical"]).optional(),
            }),
          )
          .optional(),
        pendingElicitation: botPendingElicitationSchema.optional(),
        telegramOffset: z.number().optional(),
        weixinGetUpdatesBuf: z.string().optional(),
        weixinActivatedAt: z.number().optional(),
        updatedAt: z.number(),
      }),
    ),
  })
  .strict();

export const DEFAULT_BOT_COMMANDS: BotAllowedCommands = {
  status: true,
  new: true,
  workspace: true,
  model: true,
  mode: true,
  thoughtLevel: true,
  reply: true,
};

export const DEFAULT_BOT_REPLY_GRANULARITY: BotReplyGranularity = "assistant_changes";

export function getSupportedBotReplyGranularities(
  provider: BotProvider,
): readonly BotReplyGranularity[] {
  return isFeishuBotProvider(provider)
    ? (["streaming_card"] as const)
    : BOT_REPLY_GRANULARITIES.filter(
        // Bugfix: streaming card 依赖 Feishu/Lark Card JSON 2.0，其他 channel 无法渲染或更新该消息形态。
        (granularity) => granularity !== "streaming_card",
      );
}

export function normalizeBotReplyGranularity(
  provider: BotProvider,
  replyMode: BotReplyGranularity | undefined,
): BotReplyGranularity {
  const supported = getSupportedBotReplyGranularities(provider);
  const candidate = replyMode ?? DEFAULT_BOT_REPLY_GRANULARITY;
  return supported.includes(candidate) ? candidate : supported[0]!;
}

/**
 * Bot 可选 ACode 引擎列表，由注册表生成。
 *
 * 引擎联合只剩 native(glm)（外部引擎槽位已下线），列表恒为单项；保留导出以维持
 * bot 配置 UI 的选项形状，未来若新增引擎自动出现。
 */
export const BOT_ACODE_PROVIDER_OPTIONS: Array<{
  id: ACodeProvider;
  label: string;
}> = getAgentEngineDescriptors().map((engine) => ({ id: engine.id, label: engine.label }));
