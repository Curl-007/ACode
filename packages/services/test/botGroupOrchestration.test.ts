// B4 群编排（spec: apps/acode-cli/specs/bots-group-topic-port.md）。
// 覆盖：群键与私聊键互不覆盖、群激活只由群主、重复启用幂等、切换换授权代际、
// 话题只继承配置快照、父记录未启用时拒绝派生、投递降级与节流。
import { test } from "node:test";
import assert from "node:assert/strict";
import type { BotActor, BotConfig, BotContextState, BotsStateFile } from "@acode/shared";
import {
  groupKeyOf,
  toggleGroupActivation,
  topicKeyOf,
  deriveTopicContext,
} from "../src/bots/groupContext.js";
import { getBotConversationKey, getBotStateKey, isGroupOwnerCommand } from "../src/bots/groupSessions.js";
import { getUnavailableReplyFallback } from "../src/bots/groupReply.js";
import { createGroupDeliveryThrottle } from "../src/bots/groupDeliveryThrottle.js";

const bot = {
  id: "bot-1",
  name: "Bot",
  provider: "feishu",
  enabled: true,
  providerUserId: "owner-1",
  allowedWorkspaces: ["*"],
  allowedCommands: {},
  currentOptions: { modelSelection: { provider: "glm", model: "glm-4" } },
  replyMode: "summary_changes",
} as unknown as BotConfig;

const owner = {
  provider: "feishu",
  botId: "bot-1",
  providerUserId: "owner-1",
  chatType: "group",
  chatId: "chat-1",
} as BotActor;

const member = { ...owner, providerUserId: "member-1" } as BotActor;

function memoryState(initial: BotsStateFile["bots"] = {}) {
  const state: BotsStateFile = { version: 3, bots: initial };
  return {
    state,
    readState: async () => state,
    writeContext: async (context: BotContextState) => {
      state.bots[getBotStateKey(context)] = { ...context, updatedAt: Date.now() };
    },
  };
}

const privateContext = {
  botId: "bot-1",
  workspacePath: "/w",
  workspaceId: "ws-1",
  mode: "draft",
  activeTaskId: null,
  updatedAt: 1,
} as BotContextState;

test("群键与私聊键不同：群默认、话题、私聊三条记录互不覆盖", () => {
  const priv = getBotConversationKey({ botId: "bot-1", chatType: "private" });
  const group = groupKeyOf(owner);
  const topic = topicKeyOf({ ...owner, threadId: "th-1" });
  assert.equal(priv, "bot-1");
  assert.notEqual(group, priv);
  assert.ok(topic && topic !== group);
  // 没有线程就不是话题。
  assert.equal(topicKeyOf(owner), null);
});

test("群激活只由群主执行，普通成员得到 owner-only", async () => {
  const store = memoryState();
  const deps = {
    readState: store.readState,
    writeContext: store.writeContext,
    readConfig: async () => ({ bots: [bot] }),
    readPrivateContext: async () => privateContext,
    buildInheritedDraftOptions: async () => ({ provider: "glm" as const }),
  };
  assert.equal((await toggleGroupActivation(deps, bot, member, true)).kind, "owner-only");
});

test("首次启用建群记录，继承私聊工作区与配置快照，不复制任务", async () => {
  const store = memoryState();
  const deps = {
    readState: store.readState,
    writeContext: store.writeContext,
    readConfig: async () => ({ bots: [bot] }),
    readPrivateContext: async () => ({ ...privateContext, activeTaskId: "task-old" }),
    buildInheritedDraftOptions: async () => ({ provider: "glm" as const }),
  };
  const outcome = await toggleGroupActivation(deps, bot, owner, true);
  assert.equal(outcome.kind, "activated");
  const record = store.state.bots[groupKeyOf(owner)];
  assert.equal(record?.group?.enabled, true);
  assert.equal(record?.group?.ownerId, "owner-1");
  assert.equal(record?.activeTaskId, null);
  assert.deepEqual(record?.group?.taskIds, []);
  assert.equal(record?.workspacePath, "/w");
});

test("重复启用同一状态幂等；切换状态换新的 authorizationId", async () => {
  const store = memoryState();
  const deps = {
    readState: store.readState,
    writeContext: store.writeContext,
    readConfig: async () => ({ bots: [bot] }),
    readPrivateContext: async () => privateContext,
    buildInheritedDraftOptions: async () => ({ provider: "glm" as const }),
  };
  await toggleGroupActivation(deps, bot, owner, true);
  const first = store.state.bots[groupKeyOf(owner)]!.group!.authorizationId;
  assert.equal((await toggleGroupActivation(deps, bot, owner, true)).kind, "unchanged");
  assert.equal(store.state.bots[groupKeyOf(owner)]!.group!.authorizationId, first);

  const off = await toggleGroupActivation(deps, bot, owner, false);
  assert.equal(off.kind, "toggled");
  const after = store.state.bots[groupKeyOf(owner)]!.group!;
  assert.equal(after.enabled, false);
  assert.notEqual(after.authorizationId, first, "切换状态必须换授权代际");
});

test("没有群记录时停用不新建记录", async () => {
  const store = memoryState();
  const deps = {
    readState: store.readState,
    writeContext: store.writeContext,
    readConfig: async () => ({ bots: [bot] }),
    readPrivateContext: async () => privateContext,
    buildInheritedDraftOptions: async () => ({ provider: "glm" as const }),
  };
  assert.equal((await toggleGroupActivation(deps, bot, owner, false)).kind, "disabled-without-record");
  assert.equal(Object.keys(store.state.bots).length, 0);
});

test("私聊上下文缺失时启用报 no-workspace，不建记录", async () => {
  const store = memoryState();
  const deps = {
    readState: store.readState,
    writeContext: store.writeContext,
    readConfig: async () => ({ bots: [bot] }),
    readPrivateContext: async () => null,
    buildInheritedDraftOptions: async () => ({ provider: "glm" as const }),
  };
  assert.equal((await toggleGroupActivation(deps, bot, owner, true)).kind, "no-workspace");
  assert.equal(Object.keys(store.state.bots).length, 0);
});

test("话题派生只继承配置快照，不复制父记录的输入与审批", async () => {
  const store = memoryState();
  const enableDeps = {
    readState: store.readState,
    writeContext: store.writeContext,
    readConfig: async () => ({ bots: [bot] }),
    readPrivateContext: async () => privateContext,
    buildInheritedDraftOptions: async () => ({ provider: "glm" as const }),
  };
  await toggleGroupActivation(enableDeps, bot, owner, true);
  const parent = store.state.bots[groupKeyOf(owner)]!;
  store.state.bots[groupKeyOf(owner)] = {
    ...parent,
    activeTaskId: "task-1",
    pendingPermissionOptions: [{ requestId: "r", optionId: "o" } as never],
    group: { ...parent.group!, taskIds: ["task-1"], initiatorId: "member-1" },
  };

  const topic = await deriveTopicContext(
    {
      readState: store.readState,
      writeContext: store.writeContext,
      buildInheritedDraftOptions: async () => ({ provider: "glm" as const }),
    },
    bot,
    { ...owner, threadId: "th-1" },
  );
  assert.ok(topic);
  assert.equal(topic.activeTaskId, null);
  assert.equal(topic.pendingPermissionOptions, undefined);
  assert.deepEqual(topic.group?.taskIds, []);
  assert.equal(topic.group?.threadId, "th-1");
  assert.equal(topic.group?.chatId, "chat-1");
});

test("父群记录未启用时不派生话题", async () => {
  const store = memoryState();
  const topic = await deriveTopicContext(
    {
      readState: store.readState,
      writeContext: store.writeContext,
      buildInheritedDraftOptions: async () => ({ provider: "glm" as const }),
    },
    bot,
    { ...owner, threadId: "th-1" },
  );
  assert.equal(topic, null);
});

test("群管理命令只由群主执行（help/status/message/answer 除外）", () => {
  for (const command of ["new", "workspace", "model", "mode", "stop", "task", "approve"]) {
    assert.equal(isGroupOwnerCommand(command), true, command);
  }
  for (const command of ["help", "status", "message", "answer"]) {
    assert.equal(isGroupOwnerCommand(command), false, command);
  }
});

test("投递降级：话题锚点失效时退到根消息，无根消息则不重试", () => {
  assert.deepEqual(
    getUnavailableReplyFallback({
      replyToMessageId: "m2",
      threadId: "th",
      rootMessageId: "m1",
    }),
    { replyToMessageId: "m1", threadId: "th", rootMessageId: "m1" },
  );
  // 已在根消息上：没有更安全的降级目标。
  assert.equal(
    getUnavailableReplyFallback({ replyToMessageId: "m1", threadId: "th", rootMessageId: "m1" }),
    null,
  );
  // 群默认会话：去掉回复锚点，不误发到话题。
  assert.deepEqual(getUnavailableReplyFallback({ replyToMessageId: "m2" }), {
    replyToMessageId: undefined,
  });
  assert.equal(getUnavailableReplyFallback({}), null);
});

test("投递节流：同一群按 250ms 排队，不同群互不影响", async () => {
  const wait = createGroupDeliveryThrottle();
  const startedAt = Date.now();
  await wait("group-a");
  await wait("group-a");
  const elapsed = Date.now() - startedAt;
  assert.ok(elapsed >= 200, `同一群第二条应排队，实际 ${elapsed}ms`);
  const otherStart = Date.now();
  await wait("group-b");
  assert.ok(Date.now() - otherStart < 100, "不同群不排队");
});
