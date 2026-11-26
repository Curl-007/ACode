// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；B4 群聊上下文（群激活、群/话题上下文派生）。
//
// 群身份不能用发送者代替（`getBotConversationKey`）；话题只继承群默认记录的配置快照，
// 不复制它的输入、问答或审批授权。这些规则集中在这里，botsService 只负责调用。
import { randomUUID } from "node:crypto";
import type {
  BotActor,
  BotConfig,
  BotContextState,
  BotCurrentOptions,
  BotDraftOptions,
  BotGroupSession,
  BotsStateFile,
} from "@acode/shared";
import { getBotConversationKey } from "./groupSessions.js";

/** 群默认记录的键：去掉平台线程，回到群本身。 */
export function groupKeyOf(actor: BotActor): string {
  return getBotConversationKey({
    ...actor,
    threadId: undefined,
    conversationThreadId: undefined,
  });
}

/** 话题记录的键：带平台线程；没有线程时返回 null（不是话题）。 */
export function topicKeyOf(actor: BotActor): string | null {
  if (actor.chatType !== "group" || !actor.threadId) return null;
  return getBotConversationKey(actor);
}

export interface GroupActivationDeps {
  readState(): Promise<BotsStateFile>;
  writeContext(context: BotContextState): Promise<void>;
  readConfig(): Promise<{ bots: BotConfig[] }>;
  /** 群默认记录（私聊上下文），用于继承工作区与草稿选项。 */
  readPrivateContext(actor: BotActor, bot: BotConfig): Promise<BotContextState | null>;
  buildInheritedDraftOptions(context: BotContextState): Promise<BotDraftOptions>;
  /** 平台侧群信息（名字、群模式）；平台不支持或失败时为 undefined。 */
  readGroupInfo?(actor: BotActor): Promise<{ name?: string; chatMode?: "group" | "topic" } | undefined>;
}

export type GroupActivationOutcome =
  | { kind: "not-group" }
  | { kind: "owner-only" }
  | { kind: "unchanged"; enabled: boolean }
  | { kind: "toggled"; enabled: boolean; authorizationId: string }
  | { kind: "activated"; context: BotContextState }
  | { kind: "no-workspace" }
  | { kind: "disabled-without-record" };

/**
 * 群启用/停用。只由群主（bot.providerUserId）执行；重复启用同一状态是幂等的
 * （`unchanged`），切换状态换新的 `authorizationId`，让迟到的旧代际事件失效。
 */
export async function toggleGroupActivation(
  deps: GroupActivationDeps,
  bot: BotConfig,
  actor: BotActor,
  enabled: boolean,
): Promise<GroupActivationOutcome> {
  if (actor.chatType !== "group" || !actor.chatId) return { kind: "not-group" };
  if (bot.providerUserId !== actor.providerUserId) return { kind: "owner-only" };

  const key = groupKeyOf(actor);
  const existing = (await deps.readState()).bots[key];
  if (existing?.group?.ownerId === bot.providerUserId) {
    if (existing.group.enabled === enabled) return { kind: "unchanged", enabled };
    const authorizationId = randomUUID();
    await deps.writeContext({
      ...existing,
      group: { ...existing.group, enabled, authorizationId },
    });
    return { kind: "toggled", enabled, authorizationId };
  }

  // 没有记录且是停用：没有可停用的群，按已停用回复（不新建记录）。
  if (!enabled) return { kind: "disabled-without-record" };

  const privateContext = await deps.readPrivateContext(
    { ...actor, chatType: "private", chatId: undefined, threadId: undefined },
    bot,
  );
  if (!privateContext) return { kind: "no-workspace" };
  const inherited = await deps.buildInheritedDraftOptions(privateContext);
  const info = await deps.readGroupInfo?.(actor);
  const group: BotGroupSession = {
    chatId: actor.chatId,
    ...(info?.chatMode ? { chatMode: info.chatMode } : {}),
    name: info?.name ?? actor.chatId,
    ownerId: bot.providerUserId!,
    enabled: true,
    authorizationId: randomUUID(),
    taskIds: [],
    // 模型重构后需继承完整选择；旧 model/thoughtLevel 字段已不再持久化。
    currentOptions: {
      modelSelection: bot.currentOptions.modelSelection,
      mode: "default",
    } satisfies BotCurrentOptions,
  };
  const context: BotContextState = {
    botId: bot.id,
    workspacePath: privateContext.workspacePath,
    workspaceIdentity: privateContext.workspaceIdentity,
    workspaceId: privateContext.workspaceId,
    ...(privateContext.projectId !== undefined ? { projectId: privateContext.projectId } : {}),
    ...(privateContext.hostId ? { hostId: privateContext.hostId } : {}),
    mode: "draft",
    activeTaskId: null,
    updatedAt: Date.now(),
    draftOptions: { ...inherited, mode: "default" },
    group,
  };
  await deps.writeContext(context);
  return { kind: "activated", context };
}

export interface TopicContextDeps {
  readState(): Promise<BotsStateFile>;
  writeContext(context: BotContextState): Promise<void>;
  buildInheritedDraftOptions(parent: BotContextState): Promise<BotDraftOptions>;
  /** 平台话题信息（标题、链接、根消息）；平台不支持或失败时为 undefined。 */
  readTopicInfo?(
    bot: BotConfig,
    actor: BotActor,
  ): Promise<{ topicTitle?: string; topicUrl?: string; rootMessageId?: string } | undefined>;
}

/**
 * 话题上下文：父记录（群默认）必须已启用且 owner 匹配，否则返回 null。
 * 只继承配置快照——不能复制父记录的输入、问答或审批授权。
 */
export async function deriveTopicContext(
  deps: TopicContextDeps,
  bot: BotConfig,
  actor: BotActor,
): Promise<BotContextState | null> {
  if (actor.chatType !== "group" || !actor.threadId) return null;
  const state = await deps.readState();
  const parent = state.bots[groupKeyOf(actor)];
  if (!parent?.group?.enabled || parent.group.ownerId !== bot.providerUserId) return null;

  let topicTitle = actor.topicTitle;
  let topicUrl = actor.topicUrl;
  let rootMessageId = actor.rootMessageId;
  if (!topicTitle && actor.providerMessageId) {
    try {
      const resolved = await deps.readTopicInfo?.(bot, actor);
      topicTitle = resolved?.topicTitle;
      topicUrl = resolved?.topicUrl;
      rootMessageId = resolved?.rootMessageId ?? rootMessageId;
    } catch {
      // 原生事件已带话题身份时，缺少额外读取权限只影响标题；不扩大历史读取范围。
      topicTitle = actor.threadId;
    }
  }
  const topic: BotContextState = {
    botId: bot.id,
    workspacePath: parent.workspacePath,
    workspaceIdentity: parent.workspaceIdentity,
    workspaceId: parent.workspaceId,
    ...(parent.projectId !== undefined ? { projectId: parent.projectId } : {}),
    ...(parent.hostId ? { hostId: parent.hostId } : {}),
    ...(parent.additionalDirectories
      ? { additionalDirectories: [...parent.additionalDirectories] }
      : {}),
    mode: "draft",
    activeTaskId: null,
    updatedAt: Date.now(),
    draftOptions: { ...(await deps.buildInheritedDraftOptions(parent)), mode: "default" },
    group: {
      chatId: parent.group.chatId,
      threadId: actor.threadId,
      ...(rootMessageId ? { rootMessageId } : {}),
      ...(topicTitle ? { topicTitle } : {}),
      ...(topicUrl ? { topicUrl } : {}),
      name: parent.group.name,
      ownerId: parent.group.ownerId,
      enabled: true,
      ...(parent.group.authorizationId
        ? { authorizationId: parent.group.authorizationId }
        : {}),
      taskIds: [],
      currentOptions: { ...parent.group.currentOptions, mode: "default" },
    },
  };
  await deps.writeContext(topic);
  return topic;
}
