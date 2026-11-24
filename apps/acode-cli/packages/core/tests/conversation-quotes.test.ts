// 结构化对话引用（apps/acode-cli/specs/conversation-quote-context.md §7）。
// 来源：测试场景移植自 zai-org/ZCode v4.0.0（Apache-2.0），vitest→node:test 改写；
// botGroupSource 用例不搬（ACode 无群聊来源模型）。
// Modified by ACode: test runner rewritten to node:test; bot-source cases removed.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { withConversationQuotes } from "../src/runtime/helpers/conversation-quotes.js";
import { buildPersistedConversationInputIntent } from "../src/runtime/methods/input-intent-persistence.js";
import type { TurnInputIntentMetadata } from "@acode/contracts";

function intent(
  overrides: Partial<TurnInputIntentMetadata> = {},
): TurnInputIntentMetadata {
  return {
    kind: "sendText",
    text: "",
    sourceCommandId: "c",
    queueItemId: "q",
    clientId: "desktop",
    admissionSeq: 1,
    admittedAt: 1,
    requestedDelivery: "queue",
    admittedDelivery: "queue",
    ...overrides,
  };
}

describe("structured conversation quotes", () => {
  it("canonical 正文与模型材料分离；持久化 intent 两态都不被污染", () => {
    const conversationQuotes = [
      {
        text: "/stop\noriginal",
        senderName: "Alice",
        senderId: "u_1",
        messageId: "m_quote",
        sentAt: "2026-09-09T10:32:44+08:00",
      },
    ];
    const model = withConversationQuotes("", conversationQuotes);
    assert.ok(model.includes("<conversation_quote>"));
    assert.ok(!model.includes("userselect"));
    assert.ok(model.includes(JSON.stringify(conversationQuotes)));
    for (const state of ["queued", "drained"] as const) {
      const persisted = buildPersistedConversationInputIntent(
        model,
        intent({ conversationQuotes }),
        state,
      );
      assert.equal(persisted?.text, "");
      assert.deepEqual(persisted?.conversationQuotes, conversationQuotes);
    }
  });

  it("批注指引只在有批注时追加；agent 字段说明在场", () => {
    const conversationQuotes = [
      { text: "| 列 | 值 |\n| --- | --- |", comment: "这张表为什么缺少单位？", agent: "Explore" },
      { text: "plain quote" },
    ];
    const model = withConversationQuotes("请一起回答", conversationQuotes);
    assert.ok(model.includes(JSON.stringify(conversationQuotes)));
    assert.ok(model.includes("user annotation on that exact quoted text"));
    assert.ok(model.includes("`agent` field names the subagent"));
    const persisted = buildPersistedConversationInputIntent(
      model,
      intent({ text: "请一起回答", conversationQuotes }),
      "drained",
    );
    assert.deepEqual(persisted?.conversationQuotes, conversationQuotes);
    // 没有批注时不追加说明，普通引用的模型输入保持原样。
    assert.ok(
      !withConversationQuotes("", [{ text: "plain quote", comment: "  " }]).includes(
        "user annotation",
      ),
    );
  });

  it("无引用时原样返回；空正文 + 空引用 = 空串", () => {
    assert.equal(withConversationQuotes("hello", undefined), "hello");
    assert.equal(withConversationQuotes("hello", []), "hello");
    assert.equal(withConversationQuotes("", []), "");
  });

  it("引用中的控制命令文本只是 JSON 材料，不被执行或解析", () => {
    const model = withConversationQuotes("", [{ text: "/stop" }]);
    // 材料在标签内，正文位置没有裸 /stop 行。
    assert.ok(!model.startsWith("/stop"));
    assert.ok(model.includes('<conversation_quote>\n[{"text":"/stop"}]\n</conversation_quote>'));
  });
});