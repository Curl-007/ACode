// B4 群聊/话题纯逻辑测试（上游 v4，spec: docs/upstream-v4-feature-parity-2026-11-23.md B4）。
// 覆盖：群键（私聊/群/话题分离）、话题回复降级、群队列卡片单向生命周期、
// 管理员提醒去重、投递 unknown→sent 与明确拒绝的降级重试、提及名字解析。
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  getBotConversationKey,
  getBotStateKey,
  isGroupOwnerCommand,
  canAnswerGroupQuestion,
} from "../src/bots/groupSessions.js";
import { getUnavailableReplyFallback } from "../src/bots/groupReply.js";
import { createGroupQueueCardSync } from "../src/bots/groupQueueCard.js";
import { createGroupAdminAttention } from "../src/bots/groupAdminAttention.js";
import { createGroupResultDelivery } from "../src/bots/groupResultDelivery.js";
import { resolveChannelMentionNames } from "../src/bots/channelMentionResolver.js";

const actor = (overrides: Record<string, unknown> = {}) =>
  ({
    provider: "feishu",
    botId: "bot_1",
    providerUserId: "ou_sender",
    chatType: "group",
    chatId: "chat_1",
    ...overrides,
  }) as never;

test("群键：私聊按 bot，群按 chatId，话题单独成键且不覆盖群默认", () => {
  assert.equal(getBotConversationKey(actor({ chatType: "private" })), "bot_1");
  assert.equal(getBotConversationKey(actor()), JSON.stringify(["bot_1", "chat_1"]));
  assert.equal(
    getBotConversationKey(actor({ threadId: "th_1" })),
    JSON.stringify(["bot_1", "chat_1", "th_1"]),
  );
  // 显式 null 表示回到群默认会话。
  assert.equal(
    getBotConversationKey(actor({ threadId: "th_1", conversationThreadId: null })),
    JSON.stringify(["bot_1", "chat_1"]),
  );
  assert.equal(
    getBotConversationKey(actor({ threadId: "th_1", conversationThreadId: "th_2" })),
    JSON.stringify(["bot_1", "chat_1", "th_2"]),
  );
  assert.throws(() => getBotConversationKey(actor({ chatId: "" })), /Group chat ID is required/);
  assert.equal(
    getBotStateKey({ botId: "bot_1", group: { chatId: "chat_1" } } as never),
    JSON.stringify(["bot_1", "chat_1"]),
  );
});

test("群命令归属：help/status/message/answer 非 owner 也可；问题只 owner 或发起人回答", () => {
  assert.equal(isGroupOwnerCommand("help"), false);
  assert.equal(isGroupOwnerCommand("answer"), false);
  assert.equal(isGroupOwnerCommand("run"), true);
  assert.equal(canAnswerGroupQuestion("ou_a", "ou_owner", "ou_a", false), true);
  assert.equal(canAnswerGroupQuestion("ou_b", "ou_owner", "ou_a", false), false);
  assert.equal(canAnswerGroupQuestion("ou_a", "ou_owner", "ou_a", true), false);
});

test("话题回复降级：群去引用、话题退到根锚点，已到根则不再重试", () => {
  assert.equal(getUnavailableReplyFallback({}), null);
  assert.deepEqual(
    getUnavailableReplyFallback({ replyToMessageId: "m_1" }),
    { replyToMessageId: undefined },
  );
  assert.deepEqual(
    getUnavailableReplyFallback({ replyToMessageId: "m_1", threadId: "th", rootMessageId: "root" }),
    { replyToMessageId: "root", threadId: "th", rootMessageId: "root" },
  );
  assert.equal(
    getUnavailableReplyFallback({ replyToMessageId: "root", threadId: "th", rootMessageId: "root" }),
    null,
  );
});

test("群队列卡片：状态单向推进，迟到的 admission 不覆盖终态", async () => {
  const progress = new Map<string, never>();
  const rendered: string[] = [];
  const sync = createGroupQueueCardSync({
    read: async (key) => progress.get(key),
    mutate: async (key, update) => {
      const current = progress.get(key) ?? ({ status: "waiting" } as never);
      const next = update(current);
      progress.set(key, next);
      return next;
    },
    render: async (key, messageId, status) => rendered.push(`${key}:${messageId}:${status}`),
  });
  await sync.update("k", "working");
  progress.set("k", { ...(progress.get("k") as object), cardMessageId: "card_1" } as never);
  await sync.update("k", "done");
  await sync.update("k", "working");
  assert.equal((progress.get("k") as { status: string }).status, "done");
  assert.deepEqual(rendered, ["k:card_1:done"]);
});

test("管理员提醒：同 scope+reason 只提醒一次；clear 不误清权限/计划两类", () => {
  const attention = createGroupAdminAttention();
  assert.deepEqual(attention.mention(actor(), "ou_owner", "permission:x"), ["ou_owner"]);
  assert.deepEqual(attention.mention(actor(), "ou_owner", "permission:x"), []);
  assert.deepEqual(attention.mention(actor(), "ou_owner", "connection"), ["ou_owner"]);
  assert.deepEqual(attention.mention(actor({ chatType: "private" }), "ou_owner", "r"), undefined);
  // 无 reason 的 clear 保留 permission:/plan:，避免把仍待处理的管理员事项清掉。
  attention.clear(actor(), "ou_owner");
  assert.deepEqual(attention.mention(actor(), "ou_owner", "permission:x"), []);
  assert.deepEqual(attention.mention(actor(), "ou_owner", "connection"), ["ou_owner"]);
  // 带 reason 的 clear 精确清掉该条。
  attention.clear(actor(), "ou_owner", "permission:x");
  assert.deepEqual(attention.mention(actor(), "ou_owner", "permission:x"), ["ou_owner"]);
});

test("投递：请求前落 unknown；明确拒绝且锚点失效时降级重发，成功后置 sent", async () => {
  const records = new Map<string, Record<string, unknown>>();
  const sends: Array<Record<string, unknown>> = [];
  const deliver = createGroupResultDelivery({
    read: async (id) => records.get(id) as never,
    write: async (result) => {
      records.set(result.id, result as never);
    },
    authorized: async () => true,
    send: async (result) => {
      sends.push(result as never);
      if (sends.length === 1)
        throw Object.assign(new Error("reply anchor gone"), {
          deliveryRejected: true,
          deliveryReplyUnavailable: true,
        });
      return { providerMessageId: "pm_1" };
    },
    delay: async () => {},
  });
  await deliver({
    id: "d1",
    taskId: "t1",
    text: "hi",
    replyToMessageId: "m_1",
    threadId: "th",
    rootMessageId: "root",
    status: "pending",
    updatedAt: 0,
  } as never);
  assert.equal(sends.length, 2);
  assert.equal(sends[1]!.replyToMessageId, "root", "话题退到根锚点重发");
  const final = records.get("d1") as { status: string; providerMessageId?: string };
  assert.equal(final.status, "sent");
  assert.equal(final.providerMessageId, "pm_1");
});

test("提及解析：唯一精确匹配自动采用；无目录时报 unavailable；多个候选报 ambiguous", () => {
  const trusted = [
    {
      type: "channelMention" as const,
      refId: "r1",
      name: "Alice",
      channel: "feishu" as const,
      targetId: "ou_alice",
      idType: "open_id" as const,
      entityType: "user" as const,
    },
  ];
  const resolved = resolveChannelMentionNames(
    [{ type: "mentionName", name: "alice" }],
    trusted,
    { ou_alice: "Alice" },
    "scope",
    "feishu",
  );
  assert.ok("parts" in resolved);
  assert.equal(resolved.parts.length, 1);

  const unavailable = resolveChannelMentionNames(
    [{ type: "mentionName", name: "bob" }],
    [],
    undefined,
    "scope",
    "feishu",
  );
  assert.equal("status" in unavailable && unavailable.status, "needs_clarification");
  assert.equal(
    "status" in unavailable && unavailable.unresolved[0]!.reason,
    "unavailable",
  );

  const ambiguous = resolveChannelMentionNames(
    [{ type: "mentionName", name: "a" }],
    trusted,
    { ou_alice: "Alice", ou_alan: "Alan" },
    "scope",
    "feishu",
  );
  assert.equal("status" in ambiguous && ambiguous.unresolved[0]!.reason, "ambiguous");
});
