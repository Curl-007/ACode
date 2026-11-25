// 设计模式能力信号的 Host 侧可信盖章（packages/ui/specs/browser-design-mode-port.md §3.6）。
// sendConversationCommandV4 是装配闭包私有函数，无法脱离进程管理器直调；按仓库既有惯例
//（createSessionClientModeStamp.test.ts 第 3 类）用源码断言钉住：
//   1. inputOrigin 由 resolveTrustedCommandClientMode 的同一可信值派生（不读 payload）；
//   2. 覆盖语义：spread 在前、可信值在后，renderer 预置的同名字段永不存活；
//   3. Bot 私聊输入带 formatBotInputClientId 的 bot: 前缀 clientId（CLI 据此排除 Bot）。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { formatBotInputClientId, isBotInputClientId } from "@acode/shared";

function readSource(relativePath: string): string {
  return readFileSync(new URL(relativePath, import.meta.url), "utf8");
}

test("sendConversationCommandV4：inputOrigin 由可信 commandClientMode 派生并覆盖盖章", () => {
  const source = readSource("../src/acode-agent/acodeAgentService.ts");
  const sendBody = source.slice(source.indexOf("async sendConversationCommandV4("));
  const section = sendBody.slice(0, sendBody.indexOf("const ack: CommandAck"));
  assert.ok(
    section.includes("const commandClientMode = resolveTrustedCommandClientMode(params)"),
    "来源必须是可信 clientMode 单源叶子",
  );
  const stampAt = section.indexOf("inputOrigin:");
  assert.ok(stampAt > 0, "sendText 信封必须盖 inputOrigin");
  const stamp = section.slice(stampAt, stampAt + 220);
  assert.ok(
    stamp.includes('commandClientMode === "web-remote-replayable"') &&
      stamp.includes('"mobile"') &&
      stamp.includes('"desktop"'),
    "派生规则：replayable → mobile，其余 → desktop",
  );
  // 覆盖语义：spread envelope 在前，inputOrigin 在后
  const before = section.slice(section.lastIndexOf("envelope = {", stampAt), stampAt);
  assert.ok(before.includes("...envelope"), "spread 在前、可信值在后（伪造值永不存活）");
  assert.ok(
    !section.includes("payload.inputOrigin") && !section.includes("envelope.inputOrigin ??"),
    "不得读取 wire 上的 inputOrigin 作为来源",
  );
});

test("botsService 私聊 sendPrompt：clientId 走 formatBotInputClientId（CLI 识别 Bot 输入）", () => {
  const source = readSource("../src/bots/botsService.ts");
  const at = source.indexOf("clientId: formatBotInputClientId({");
  assert.ok(at > 0, "私聊 sendPrompt 必须携带 bot clientId");
  const call = source.slice(at, at + 260);
  assert.ok(call.includes("botId: actor.botId"));
  assert.ok(call.includes("chatId: actor.chatId?.trim() || actor.providerUserId"));
  assert.ok(call.includes("senderId: actor.providerUserId"));
  // 生成的 id 能被 CLI 侧同一契约识别
  assert.equal(
    isBotInputClientId(formatBotInputClientId({ botId: "b", chatId: "c", senderId: "u" })),
    true,
  );
});