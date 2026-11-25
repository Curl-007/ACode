// B4 话题工具（ReadTopicResource / ReplyToChannel）：授权只从可信输入意图读取，
// 资源必须在该快照索引里，产物落盘前校验字节与编码。spec: specs/bots-group-topic-port.md。
import { test } from "node:test";
import assert from "node:assert/strict";
import { readTopicResourceFromSession } from "../src/tool/topic-resource/reader.js";
import { replyToChannelHandler } from "../src/tool/handlers/reply-to-channel.js";
import type { ToolExecutionContext } from "../src/tool/types.js";

const BOT_SOURCE = {
  botId: "bot",
  provider: "feishu" as const,
  chatId: "chat",
  threadId: "thread",
  senderId: "u1",
  senderName: "User",
  messageId: "m2",
  authorizationId: "auth",
  topicHistory: {
    checkpoint: "m2",
    hasGap: false,
    messageCount: 1,
    resourceMessages: [{ messageId: "m1", count: 2 }],
  },
};

function userMessage(id: string, intent: Record<string, unknown> | undefined) {
  return {
    info: {
      id,
      role: "user" as const,
      parentID: undefined,
      synthetic: false,
      metadata: intent ? { conversationInputIntent: intent } : undefined,
    },
    parts: [],
  };
}

function assistantMessage(id: string, callID: string, parentID: string) {
  return {
    info: { id, role: "assistant" as const, parentID, synthetic: false },
    parts: [{ type: "tool" as const, callID }],
  };
}

function context(overrides: Partial<ToolExecutionContext>): ToolExecutionContext {
  return {
    abortSignal: new AbortController().signal,
    sessionId: "task-1",
    toolCallId: "call-1",
    ...overrides,
  } as unknown as ToolExecutionContext;
}

test("ReadTopicResource：未注入端口时报能力缺席，不假装成功", async () => {
  await assert.rejects(
    readTopicResourceFromSession(
      [userMessage("u1", { sourceCommandId: "cmd-1", botGroupSource: BOT_SOURCE })],
      { messageId: "m1" },
      context({}),
    ),
    /Topic attachment retrieval is unavailable/,
  );
});

test("ReadTopicResource：没有可信话题授权时拒绝", async () => {
  await assert.rejects(
    readTopicResourceFromSession([userMessage("u1", { sourceCommandId: "cmd-1" })], { messageId: "m1" }, context({})),
    /No admitted topic authorization/,
  );
});

test("ReadTopicResource：资源不在所选快照索引里时拒绝", async () => {
  const read = () => {
    throw new Error("must not read");
  };
  await assert.rejects(
    readTopicResourceFromSession(
      [userMessage("u1", { sourceCommandId: "cmd-1", botGroupSource: BOT_SOURCE })],
      { inputId: "cmd-1", messageId: "m1", index: 5 },
      context({
        topicResourcePort: { read } as never,
        artifactStore: { writeToolResultBinaryArtifact: async () => ({ path: "/p" }) } as never,
      }),
    ),
    /not indexed in the selected history snapshot/,
  );
});

test("ReadTopicResource：字节与编码一致时落盘并返回路径", async () => {
  const payload = Buffer.from("hello");
  const readCalls: unknown[] = [];
  const result = await readTopicResourceFromSession(
    [userMessage("u1", { sourceCommandId: "cmd-1", botGroupSource: BOT_SOURCE })],
    { inputId: "cmd-1", messageId: "m1", index: 1 },
    context({
      topicResourcePort: {
        read: async (request: unknown) => {
          readCalls.push(request);
          return { ref: "artifact://a1", fileName: "notes.md", mime: "text/markdown", bytes: payload.length };
        },
      } as never,
      artifactStore: {
        readToolResultArtifact: async () => ({
          uri: "artifact://a1",
          content: `data:text/markdown;base64,${payload.toString("base64")}`,
        }),
        writeToolResultBinaryArtifact: async () => ({ id: "w1", uri: "artifact://w1", path: "/tmp/notes.md" }),
      } as never,
    }),
  );
  assert.deepEqual(readCalls[0], {
    taskId: "task-1",
    inputId: "cmd-1",
    authorizationId: "auth",
    messageId: "m1",
    resourceIndex: 1,
  });
  assert.deepEqual(result, {
    status: "success",
    path: "/tmp/notes.md",
    fileName: "notes.md",
    mime: "text/markdown",
    bytes: 5,
    messageId: "m1",
    index: 1,
  });
});

test("ReadTopicResource：mime 不符或字节数不符都拒绝", async () => {
  const base = {
    topicResourcePort: {
      read: async () => ({ ref: "artifact://a1", fileName: "a.bin", mime: "image/png", bytes: 4 }),
    } as never,
  };
  await assert.rejects(
    readTopicResourceFromSession(
      [userMessage("u1", { sourceCommandId: "cmd-1", botGroupSource: BOT_SOURCE })],
      { messageId: "m1" },
      context({
        ...base,
        artifactStore: {
          readToolResultArtifact: async () => ({
            uri: "artifact://a1",
            content: `data:text/plain;base64,${Buffer.from("abcd").toString("base64")}`,
          }),
          writeToolResultBinaryArtifact: async () => ({ path: "/p" }),
        } as never,
      }),
    ),
    /Invalid topic attachment artifact/,
  );
  await assert.rejects(
    readTopicResourceFromSession(
      [userMessage("u1", { sourceCommandId: "cmd-1", botGroupSource: BOT_SOURCE })],
      { messageId: "m1" },
      context({
        ...base,
        artifactStore: {
          readToolResultArtifact: async () => ({
            uri: "artifact://a1",
            content: `data:image/png;base64,${Buffer.from("ab").toString("base64")}`,
          }),
          writeToolResultBinaryArtifact: async () => ({ path: "/p" }),
        } as never,
      }),
    ),
    /size or encoding mismatch/,
  );
});

test("ReplyToChannel：授权绑定到实际执行输入（assistant.parentID），不拿队尾消息", async () => {
  const messages = [
    userMessage("u1", { sourceCommandId: "cmd-1", botGroupSource: BOT_SOURCE }),
    assistantMessage("a1", "call-1", "u1"),
    userMessage("u2", { sourceCommandId: "cmd-2", botGroupSource: BOT_SOURCE }),
  ];
  const replyCalls: unknown[] = [];
  const result = await replyToChannelHandler(
    { parts: [{ type: "text", text: "hi" }] },
    context({
      sessionStore: { messages: async () => messages } as never,
      topicResourcePort: {
        reply: async (request: unknown) => {
          replyCalls.push(request);
          return { status: "sent", deliveryId: "d1" };
        },
      } as never,
    }),
  );
  assert.deepEqual(result, { status: "sent", deliveryId: "d1" });
  assert.deepEqual(replyCalls[0], {
    taskId: "task-1",
    inputId: "cmd-1",
    toolCallId: "call-1",
    parts: [{ type: "text", text: "hi" }],
  });
});

test("ReplyToChannel：端口缺席、找不到执行输入、输入无渠道来源都失败", async () => {
  const messages = [userMessage("u1", { sourceCommandId: "cmd-1", botGroupSource: BOT_SOURCE })];
  await assert.rejects(
    replyToChannelHandler({ parts: [{ type: "text", text: "hi" }] }, context({
      sessionStore: { messages: async () => messages } as never,
    })),
    /Channel reply is unavailable/,
  );
  await assert.rejects(
    replyToChannelHandler({ parts: [{ type: "text", text: "hi" }] }, context({
      sessionStore: { messages: async () => [] } as never,
      topicResourcePort: { reply: async () => ({ status: "sent", deliveryId: "d" }) } as never,
    })),
    /execution input unavailable/,
  );
  await assert.rejects(
    replyToChannelHandler({ parts: [{ type: "text", text: "hi" }] }, context({
      sessionStore: {
        messages: async () => [assistantMessage("a1", "call-1", "missing")],
      } as never,
      topicResourcePort: { reply: async () => ({ status: "sent", deliveryId: "d" }) } as never,
    })),
    /retrying will not restore it/,
  );
});
