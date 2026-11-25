// B4 话题链纯逻辑（上游 v4）：历史读取边界、实时流扇出、续接协调、历史附件索引。
// spec: apps/acode-cli/specs/bots-group-topic-port.md §3。
import { test } from "node:test";
import assert from "node:assert/strict";
import type { BotTopicMessage } from "@acode/shared";
import { readTopicHistory } from "../src/bots/topicHistory.js";
import { createBotTaskStreamHub } from "../src/bots/taskStreamHub.js";
import { createTopicContinuation } from "../src/bots/topicContinuation.js";
import { createTopicHistoryAttachment, botGroupCommandId } from "../src/bots/topicHistoryAttachment.js";
import { authorizeTopicResource } from "../src/bots/topicResource.js";

const at = (index: number) => 1_700_000_000_000 + index * 1000;

function message(id: string, index: number, overrides: Partial<BotTopicMessage> = {}): BotTopicMessage {
  return {
    id,
    chatId: "chat",
    threadId: "thread",
    senderId: `u-${index}`,
    senderName: `User ${index}`,
    senderType: "user",
    text: `message ${index}`,
    createdAt: at(index),
    kind: "text",
    ...overrides,
  };
}

test("话题历史：从本次调用边界往回读到检查点，逆序成时间正序", async () => {
  // 原生接口按创建时间倒序分页。
  const page1 = [message("m5", 5), message("m4", 4), message("m3", 3)];
  const page2 = [message("m2", 2), message("m1", 1), message("m0", 0)];
  const batch = await readTopicHistory(
    { chatId: "chat", threadId: "thread", rootMessageId: "m0", messageId: "m5", checkpoint: "m2" },
    {
      list: async (page) => (page ? { messages: page2 } : { messages: page1, next: "p2" }),
      get: async () => message("m0", 0),
    },
  );
  assert.deepEqual(batch.messages.map((item) => item.id), ["m3", "m4"]);
  assert.equal(batch.checkpoint, "m5");
  assert.equal(batch.hasGap, false);
});

test("话题历史：根消息首次 @ 也要过原生权限，返回空批且无缺口", async () => {
  let listed = 0;
  const batch = await readTopicHistory(
    { chatId: "chat", threadId: "thread", rootMessageId: "m0", messageId: "m0" },
    {
      list: async () => {
        listed += 1;
        return { messages: [] };
      },
      get: async () => message("m0", 0),
    },
  );
  assert.equal(listed, 1);
  assert.deepEqual(batch, { messages: [], checkpoint: "m0", hasGap: false });
});

test("话题历史：找不到调用边界直接失败；超出扫描上限标缺口", async () => {
  await assert.rejects(
    readTopicHistory(
      { chatId: "chat", threadId: "thread", rootMessageId: "m0", messageId: "gone" },
      { list: async () => ({ messages: [message("m9", 9)] }), get: async () => message("m0", 0) },
    ),
    /invocation boundary unavailable/,
  );
  const many = Array.from({ length: 260 }, (_, index) => message(`m${259 - index}`, 259 - index));
  const batch = await readTopicHistory(
    { chatId: "chat", threadId: "thread", rootMessageId: "m0", messageId: "m259" },
    { list: async () => ({ messages: many }), get: async () => message("m0", 0) },
  );
  assert.equal(batch.hasGap, true);
  // 200 条扫描上限 + 根消息（无检查点时补进窗口）。
  assert.ok(batch.messages.length <= 201);
});

test("话题历史：跨话题的消息直接失败；控制卡与其回复不进讨论材料", async () => {
  await assert.rejects(
    readTopicHistory(
      { chatId: "chat", threadId: "thread", rootMessageId: "m0", messageId: "m3" },
      {
        list: async () => ({ messages: [message("m3", 3), message("m2", 2, { threadId: "other" })] }),
        get: async () => message("m0", 0),
      },
    ),
    /scope mismatch/,
  );
  const batch = await readTopicHistory(
    { chatId: "chat", threadId: "thread", rootMessageId: "m0", messageId: "m4" },
    {
      list: async () => ({
        messages: [
          message("m4", 4),
          message("card", 3, { senderType: "app", controlCard: true }),
          message("cardReply", 2, { senderType: "app", parentId: "card" }),
          message("m1", 1),
          message("m0", 0),
        ],
      }),
      get: async () => message("m0", 0),
    },
  );
  // 没有检查点时根消息补进窗口；控制卡与其回复被剔除。
  assert.deepEqual(batch.messages.map((item) => item.id), ["m0", "m1"]);
});

test("实时流扇出：同一任务只有一个上游，目标独立退订，最后一个退订即停上游", async () => {
  const hub = createBotTaskStreamHub<number>();
  const received: string[] = [];
  let upstreamDisposed = 0;
  let emit: ((event: number) => Promise<void>) | undefined;
  const subscribe = (listener: (event: number) => Promise<void>) => {
    emit = listener;
    return { dispose: () => (upstreamDisposed += 1) };
  };
  const first = hub.add("task", "a", subscribe, (event) => {
    received.push(`a:${event}`);
  });
  const second = hub.add("task", "b", subscribe, async (event) => {
    received.push(`b:${event}`);
  });
  await emit!(1);
  assert.deepEqual(received.sort(), ["a:1", "b:1"]);
  first.dispose();
  await emit!(2);
  assert.deepEqual(received.sort(), ["a:1", "b:1", "b:2"]);
  assert.equal(upstreamDisposed, 0);
  second.dispose();
  assert.equal(upstreamDisposed, 1);
  hub.dispose();
});

test("续接：先停当前 run 再提交；准备失败整批报 failed 且不提交", async () => {
  const order: string[] = [];
  const failures: Array<{ ids: string[]; error: unknown }> = [];
  const continuation = createTopicContinuation<string>({
    readRunningRun: async () => "run-1",
    stopAndWait: async (runId) => {
      order.push(`stop:${runId}`);
    },
    submit: async (messages) => {
      order.push(`submit:${messages.join(",")}`);
    },
    failed: (ids, error) => {
      failures.push({ ids, error });
    },
  });
  continuation.receive("i1", async () => "m1");
  continuation.receive("i2", async () => "m2");
  await continuation.settled();
  assert.deepEqual(order, ["stop:run-1", "submit:m1,m2"]);
  assert.equal(failures.length, 0);
  // 重复 id 不再接收。
  assert.equal(continuation.receive("i1", async () => "m1"), false);
  continuation.cancel();
});

test("续接：材料准备失败时整批 failed，不把部分材料提交出去", async () => {
  const order: string[] = [];
  const failures: Array<{ ids: string[]; error: unknown }> = [];
  const continuation = createTopicContinuation<string>({
    readRunningRun: async () => undefined,
    stopAndWait: async () => {},
    submit: async (messages) => {
      order.push(`submit:${messages.join(",")}`);
    },
    failed: (ids, error) => {
      failures.push({ ids, error });
    },
  });
  continuation.receive("i1", async () => "m1");
  continuation.receive("i2", async () => {
    throw new Error("attachment failed");
  });
  await continuation.settled();
  assert.equal(order.length, 0);
  assert.equal(failures.length, 1);
  assert.deepEqual(failures[0]!.ids.sort(), ["i1", "i2"]);
  continuation.cancel();
});

test("历史附件：无消息无缺口不产出附件；有内容时带资源索引与范围", () => {
  assert.equal(createTopicHistoryAttachment({ messages: [], checkpoint: "m1", hasGap: false }, "i1", "T"), undefined);
  const attachment = createTopicHistoryAttachment(
    {
      messages: [
        message("m1", 1, { attachments: [{ name: "a.png", kind: "image" }] }),
        message("m2", 2),
      ],
      checkpoint: "m2",
      hasGap: true,
    },
    "input-1",
    "Design topic",
  );
  assert.ok(attachment);
  assert.equal(attachment!.kind, "file");
  assert.equal(attachment!.mimeType, "text/plain");
  assert.match(attachment!.filename, /^topic-history-[a-f0-9]{16}\.txt$/);
  const text = attachment!.textContent!;
  assert.match(text, /Topic: Design topic/);
  assert.match(text, /Messages: 2 \| Time zone: UTC/);
  assert.match(text, /Coverage: incomplete/);
  assert.match(text, /\[A1\] a\.png \(image; not read\)/);
  assert.match(text, /"inputId":"input-1","messageId":"m1","index":0/);
  assert.equal(botGroupCommandId("bot", "chat", "m1").startsWith("bot-group-"), true);
});

test("话题资源授权：只有本任务已接收的输入、同授权与同话题才放行", async () => {
  const source = {
    botId: "bot",
    provider: "feishu" as const,
    chatId: "chat",
    threadId: "thread",
    authorizationId: "auth",
    topicContext: {
      checkpoint: "m1",
      hasGap: false,
      messages: [
        { ...message("m1", 1, { kind: "image" }), attachments: undefined },
      ],
    },
  };
  const state = {
    version: 3 as const,
    bots: {
      topic: {
        botId: "bot",
        workspacePath: "/w",
        mode: "group" as const,
        activeTaskId: "task",
        updatedAt: 1,
        group: {
          chatId: "chat",
          threadId: "thread",
          name: "topic",
          ownerId: "owner",
          enabled: true,
          taskIds: ["task"],
          authorizationId: "auth",
          currentOptions: {} as never,
          inputs: { i1: { taskId: "task", source, admission: "accepted" as const } },
        },
      },
      parent: {
        botId: "bot",
        workspacePath: "/w",
        mode: "group" as const,
        activeTaskId: null,
        updatedAt: 1,
        group: {
          chatId: "chat",
          name: "group",
          ownerId: "owner",
          enabled: true,
          historyEnabled: true,
          taskIds: [],
          authorizationId: "auth",
          currentOptions: {} as never,
        },
      },
    },
  };
  const config = {
    version: 3 as const,
    bots: [
      {
        id: "bot",
        provider: "feishu" as const,
        enabled: true,
        providerUserId: "owner",
        name: "Bot",
      } as never,
    ],
  };
  const request = {
    taskId: "task",
    inputId: "i1",
    messageId: "m1",
    authorizationId: "auth",
    workspacePath: "/w",
  };
  const result = await authorizeTopicResource(request, {
    readState: async () => state as never,
    readConfig: async () => config as never,
  });
  assert.deepEqual(result.target, { messageId: "m1", chatId: "chat", threadId: "thread" });
  // 换一个授权 id：拒绝。
  await assert.rejects(
    authorizeTopicResource({ ...request, authorizationId: "other" }, {
      readState: async () => state as never,
      readConfig: async () => config as never,
    }),
    /authorization unavailable/,
  );
  // 归档里没有这条消息：拒绝。
  await assert.rejects(
    authorizeTopicResource({ ...request, messageId: "m9" }, {
      readState: async () => state as never,
      readConfig: async () => config as never,
    }),
    /not in this task's admitted archive/,
  );
});

test("话题预备状态：等待停止阶段后加入的消息继承 waitingStop；失败项可重试", async () => {
  const { createTopicPreparationState } = await import("../src/bots/topicPreparationState.js");
  const state = createTopicPreparationState();
  const inbound = (id: string, text: string) =>
    ({
      botId: "bot",
      actor: { provider: "feishu", botId: "bot", providerUserId: "u", chatType: "group", providerMessageId: id },
      text,
    }) as never;
  state.add("k", inbound("m1", "first"));
  assert.equal(state.snapshot("k")[0]!.status, "preparing");
  state.setWaitingStop("k", true);
  assert.equal(state.snapshot("k")[0]!.status, "waitingStop");
  state.add("k", inbound("m2", "second"));
  assert.deepEqual(
    state.snapshot("k").map((entry) => [entry.messageId, entry.status]),
    [
      ["m1", "waitingStop"],
      ["m2", "waitingStop"],
    ],
  );
  state.setWaitingStop("k", false);
  state.update("k", ["m1"], "failed", "attachment failed");
  const failed = state.snapshot("k").find((entry) => entry.messageId === "m1")!;
  assert.equal(failed.status, "failed");
  assert.equal(failed.error, "attachment failed");
  // 失败项才可重试；等待中的不可重试。
  assert.equal(state.retry("k", "m1")?.text, "first");
  assert.equal(state.retry("k", "m2"), undefined);
  state.remove("k", ["m1", "m2"]);
  assert.deepEqual(state.snapshot("k"), []);
});
