import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BOT_INPUT_CLIENT_ID_PREFIX,
  EMBEDDED_BROWSER_DESIGN_BRIDGE,
  EmbeddedBrowserWebviewChannels,
  PlatformChannels,
  formatBotInputClientId,
  isBotInputClientId,
} from "../src/index.js";
import { commandEnvelopeSchema } from "../src/acode-protocol-v4/command.js";
import { conversationInputIntentSchema } from "../src/acode-protocol-v4/input-intent.js";
import { queueItemSchema } from "../src/acode-protocol-v4/snapshot.js";
import { appSettingsSchema } from "../src/validationAppSettings.js";

// 设计模式协议增量（packages/ui/specs/browser-design-mode-port.md）：
// 频道/信封常量、inputOrigin additive optional（旧数据不炸）、Bot clientId 契约、
// fileTreeHtmlClickOpensBrowser 默认关闭。

test("设计桥频道与信封常量使用 acode 品牌", () => {
  assert.equal(EmbeddedBrowserWebviewChannels.DesignEvents, "acode:embedded-browser-design-events");
  assert.equal(
    EmbeddedBrowserWebviewChannels.DesignUndoShortcut,
    "acode:embedded-browser-design-undo-shortcut",
  );
  assert.equal(EMBEDDED_BROWSER_DESIGN_BRIDGE.messageKey, "__acodeDesign");
  assert.equal(EMBEDDED_BROWSER_DESIGN_BRIDGE.maxMessageBytes, 256 * 1024);
  assert.equal(PlatformChannels.CaptureBrowserGuestPage, "acode:capture-browser-guest-page");
});

test("formatBotInputClientId / isBotInputClientId 契约", () => {
  const id = formatBotInputClientId({ botId: "b1", chatId: "c2", senderId: "u3" });
  assert.equal(id, `${BOT_INPUT_CLIENT_ID_PREFIX}b1:c2:u3`);
  assert.equal(isBotInputClientId(id), true);
  assert.equal(isBotInputClientId("host-services-abc"), false);
  assert.equal(isBotInputClientId(undefined), false);
  assert.equal(isBotInputClientId(null), false);
});

const ENVELOPE = {
  commandId: "cmd-1",
  clientId: "client-1",
  sessionId: "s1",
  type: "sendText",
  payload: { text: "hi" },
  issuedAt: 1_700_000_000_000,
};

test("commandEnvelope inputOrigin：additive optional，缺席/非法值语义", () => {
  assert.equal(commandEnvelopeSchema.parse(ENVELOPE).inputOrigin, undefined);
  assert.equal(
    commandEnvelopeSchema.parse({ ...ENVELOPE, inputOrigin: "desktop" }).inputOrigin,
    "desktop",
  );
  assert.equal(
    commandEnvelopeSchema.safeParse({ ...ENVELOPE, inputOrigin: "bot" }).success,
    false,
  );
});

const INTENT = {
  sourceCommandId: "cmd-1",
  queueItemId: "q1",
  clientId: "client-1",
  kind: "sendText",
  text: "hi",
  attachments: [],
  delivery: { requested: "auto", admitted: "startNow" },
  order: { admissionSeq: 1 },
  steer: { state: "notRequested" },
  dispatch: { state: "admitted" },
  admittedAt: 1_700_000_000_000,
};

test("conversationInputIntent / queueItem 保留 inputOrigin（冷热两路贯穿）", () => {
  assert.equal(conversationInputIntentSchema.parse(INTENT).inputOrigin, undefined);
  const intent = conversationInputIntentSchema.parse({ ...INTENT, inputOrigin: "mobile" });
  assert.equal(intent.inputOrigin, "mobile");
  // queueItem 的 dispatch.state 收窄为队列三态
  const item = queueItemSchema.parse({
    ...INTENT,
    inputOrigin: "desktop",
    dispatch: { state: "queued" },
  });
  assert.equal(item.inputOrigin, "desktop");
});

test("fileTreeHtmlClickOpensBrowser 默认 false，显式值保留", () => {
  const parsed = appSettingsSchema.parse({});
  assert.equal(parsed.fileTreeHtmlClickOpensBrowser, false);
  assert.equal(
    appSettingsSchema.parse({ fileTreeHtmlClickOpensBrowser: true }).fileTreeHtmlClickOpensBrowser,
    true,
  );
});