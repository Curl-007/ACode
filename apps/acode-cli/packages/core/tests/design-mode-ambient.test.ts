// 设计模式能力信号（packages/ui/specs/browser-design-mode-port.md §2/§3.6）。
// 只有 Host 可信 inputOrigin=desktop 且非 Bot clientId 时，ambient 块才声明设计模式；
// 手机远控 / Bot / 来源未知一律不声明（fail-closed）。持久化 intent 冷热同形携带 inputOrigin。
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildRuntimeUserEntriesFromTurn } from "../src/runtime/helpers/conversation.js";
import { buildPersistedConversationInputIntent } from "../src/runtime/methods/input-intent-persistence.js";
import { formatBotInputClientId } from "@acode/shared";
import type { TurnInputIntentMetadata } from "@acode/contracts";

const BROWSER = { tabCount: 1, currentUrl: "file:///C:/work/landing.html" };
const MARKER = "- Design mode: available.";

function userText(options: Parameters<typeof buildRuntimeUserEntriesFromTurn>[2]): string {
  const entries = buildRuntimeUserEntriesFromTurn("make it brighter", [], options);
  const entry = entries.find((item) => item.kind !== "attachment");
  const content = entry?.message.content;
  return typeof content === "string"
    ? content
    : (content ?? [])
        .map((block) => (block.type === "text" ? block.text : ""))
        .join("\n");
}

describe("design mode ambient line", () => {
  it("desktop 输入声明设计模式（英文行，含 data-acode-design 标记）", () => {
    const text = userText({ browserAmbientContext: BROWSER, inputOrigin: "desktop" });
    assert.ok(text.includes(MARKER));
    assert.ok(text.includes("data-acode-design"));
    assert.ok(text.includes("re-read the file before editing it"));
  });

  it("mobile / 缺席 / 无浏览器上下文都不声明", () => {
    assert.ok(!userText({ browserAmbientContext: BROWSER, inputOrigin: "mobile" }).includes(MARKER));
    assert.ok(!userText({ browserAmbientContext: BROWSER }).includes(MARKER));
    assert.ok(!userText({ inputOrigin: "desktop" }).includes(MARKER));
  });

  it("Bot 输入（bot: clientId）即使 inputOrigin=desktop 也不声明", () => {
    const text = userText({
      browserAmbientContext: BROWSER,
      inputOrigin: "desktop",
      inputClientId: formatBotInputClientId({ botId: "b", chatId: "c", senderId: "u" }),
    });
    assert.ok(!text.includes(MARKER));
    // 非 Bot clientId 不受影响
    assert.ok(
      userText({
        browserAmbientContext: BROWSER,
        inputOrigin: "desktop",
        inputClientId: "host-services-1",
      }).includes(MARKER),
    );
  });
});

describe("persisted intent inputOrigin", () => {
  const base: TurnInputIntentMetadata = {
    kind: "sendText",
    text: "hi",
    sourceCommandId: "c",
    queueItemId: "q",
    clientId: "desktop",
    admissionSeq: 1,
    admittedAt: 1,
    requestedDelivery: "startNow",
    admittedDelivery: "startNow",
  };

  it("有值随 intent 持久化；缺席不写字段（旧 transcript 兼容）", () => {
    const withOrigin = buildPersistedConversationInputIntent(
      "hi",
      { ...base, inputOrigin: "desktop" },
      "drained",
    );
    assert.equal(withOrigin?.inputOrigin, "desktop");
    const without = buildPersistedConversationInputIntent("hi", base, "drained");
    assert.ok(!("inputOrigin" in (without ?? {})));
  });
});