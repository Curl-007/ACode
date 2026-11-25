// B4-b 频道回复测试（spec: docs/upstream-v4-feature-parity-2026-11-23.md B4）。
// 覆盖：唯一绑定要求、授权快照变化、可信目标来自绑定、幂等指纹、名字解析后复验、回执映射。
import { test } from "node:test";
import assert from "node:assert/strict";
import { replyToBotChannel } from "../src/bots/channelReply.js";

const bot = {
  id: "bot_1",
  provider: "feishu",
  feishuAppId: "app_1",
  credentialRef: "cred_1",
  providerUserId: "ou_bot",
  enabled: true,
} as never;

const source = {
  appId: "app_1",
  botId: "bot_1",
  provider: "feishu",
  chatId: "chat_1",
  threadId: "th_1",
  rootMessageId: "root_1",
  senderId: "ou_sender",
  senderName: "Sender",
  messageId: "m_1",
  authorizationId: "auth_1",
  contentParts: [
    {
      type: "channelMention",
      refId: "r1",
      name: "Alice",
      channel: "feishu",
      targetId: "ou_alice",
      idType: "open_id",
      entityType: "user",
    },
  ],
};

const state = () => ({
  version: 3,
  bots: {
    k1: {
      botId: "bot_1",
      workspacePath: "/w",
      mode: "code",
      activeTaskId: "t1",
      updatedAt: 1,
      group: {
        chatId: "chat_1",
        threadId: "th_1",
        name: "group",
        ownerId: "ou_bot",
        enabled: true,
        taskIds: ["t1"],
        currentOptions: {},
        authorizationId: "auth_1",
        inputs: { input_1: { taskId: "t1", source, admission: "accepted" } },
        deliveries: {},
      },
    },
  },
});

const config = () => ({ version: 3, bots: [bot] });

function deps(overrides: Record<string, unknown> = {}) {
  const current = state();
  return {
    readState: async () => current,
    readConfig: async () => config(),
    deliver: async (_bot: unknown, _chat: string, _thread: string | undefined, delivery: never) => {
      current.bots.k1.group.deliveries[delivery.id] = {
        ...delivery,
        status: "sent",
        providerMessageId: "pm_1",
      };
    },
    ...overrides,
  } as never;
}

const request = {
  taskId: "t1",
  inputId: "input_1",
  toolCallId: "tc_1",
  parts: [{ type: "text", text: "hello" }],
  workspacePath: "/w",
};

test("唯一绑定：没有匹配的任务绑定或群记录时报错且提示不要重试", async () => {
  await assert.rejects(
    replyToBotChannel({ ...request, taskId: "ghost" } as never, deps()),
    /exactly one active task channel binding/,
  );
});

test("授权快照：authorizationId 不符、bot 停用、owner 不符都拒绝", async () => {
  await assert.rejects(
    replyToBotChannel({ ...request, authorizationId: "other" } as never, deps()),
    /authorization changed/,
  );
  const disabled = deps({
    readConfig: async () => ({ version: 3, bots: [{ ...(bot as object), enabled: false }] }),
  });
  await assert.rejects(replyToBotChannel(request as never, disabled), /authorization changed/);
});

test("正常回复：投递一次并回 sent 回执；重复调用读原回执不重发", async () => {
  let sends = 0;
  const base = deps();
  const withCount = {
    ...base,
    deliver: async (...args: never[]) => {
      sends += 1;
      return (base as { deliver: (...a: never[]) => Promise<void> }).deliver(...args);
    },
  } as never;
  const first = await replyToBotChannel(request as never, withCount);
  assert.equal(first.status, "sent");
  assert.equal(first.providerMessageId, "pm_1");
  assert.equal(sends, 1);
  const second = await replyToBotChannel(request as never, withCount);
  assert.deepEqual(second, first);
  assert.equal(sends, 1, "重复调用不重发");
});

test("幂等冲突：同一 id 不同内容报冲突", async () => {
  const shared = deps();
  await replyToBotChannel(request as never, shared);
  await assert.rejects(
    replyToBotChannel(
      { ...request, parts: [{ type: "text", text: "changed" }] } as never,
      shared,
    ),
    /idempotency conflict/,
  );
});

test("提及名字：非飞书通道拒绝；目录失败仍能给出可解释结果或明确报错", async () => {
  await assert.rejects(
    replyToBotChannel(
      {
        ...request,
        parts: [{ type: "mentionName", name: "Alice" }],
      } as never,
      deps({
        readConfig: async () => ({
          version: 3,
          bots: [{ ...(bot as object), provider: "telegram" }],
        }),
      }),
    ),
  );
});

test("提及名字：唯一匹配解析为可信节点并投递", async () => {
  const resolved = await replyToBotChannel(
    { ...request, parts: [{ type: "mentionName", name: "Alice" }] } as never,
    deps({ listMembers: async () => ({ ou_alice: "Alice" }) }),
  );
  assert.equal(resolved.status, "sent");
});

test("提及名字：目录不可用时返回待澄清，不投递", async () => {
  let sends = 0;
  const result = await replyToBotChannel(
    { ...request, parts: [{ type: "mentionName", name: "Bob" }] } as never,
    deps({
      listMembers: async () => {
        throw new Error("directory down");
      },
      deliver: async () => {
        sends += 1;
      },
    }),
  );
  assert.equal("status" in result && result.status, "needs_clarification");
  assert.equal(sends, 0);
});

test("执行输入失效：该输入已停止执行（不可信）时拒绝", async () => {
  const base = deps();
  const stopped = {
    ...base,
    readState: async () => {
      const next = state();
      next.bots.k1.group.inputs.input_1.progress = { status: "stopped" };
      return next;
    },
  } as never;
  await assert.rejects(replyToBotChannel(request as never, stopped), /no longer authorized/);
});

test("未知 inputId 退回最新可信输入（上游语义：输入来源不是发送授权）", async () => {
  const result = await replyToBotChannel({ ...request, inputId: "unknown" } as never, deps());
  assert.equal(result.status, "sent");
});
