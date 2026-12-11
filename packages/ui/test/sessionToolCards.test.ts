// Modified by ACode: ported from zai-org/ZCode v4.0.0 with local modifications.
// 会话工具卡（spec: packages/ui/specs/session-tool-cards.md）。
// 双形状读取是核心正确性来源：ACode 两族同名工具输出字段不同，只读一种就会退化成空卡。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  SESSION_TOOL_NAMES,
  isSessionToolName,
  parseSessionToolValue,
  readSessionDeliveryStatusKey,
  readSessionListRows,
  readSessionMessageRows,
  readSessionOperationRows,
  readSessionScopePartial,
  readSessionToolId,
  readSessionToolRecord,
  sessionStatusLabelKey,
  shortSessionToolId,
} from "../src/ToolCallBlocks/session/sessionView.js";
import zhCN from "../src/i18n/locales/zh-CN.js";
import enUS from "../src/i18n/locales/en-US.js";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const card = read("../src/ToolCallBlocks/session/session.tsx");
const resolver = read("../src/ToolCallBlocks/resolveRenderer.ts");

test("只认领 4 个精确工具名", () => {
  assert.deepEqual(
    [...SESSION_TOOL_NAMES],
    ["ListSessions", "ReadSession", "SendToSession", "WaitSessions"],
  );
  for (const name of SESSION_TOOL_NAMES) assert.equal(isSessionToolName(name), true);
  // fleet 族其余工具仍走兜底卡（spec §5）。
  for (const name of [
    "StartSession",
    "HandOffToSession",
    "SetSessionPermissionMode",
    "ArchiveSession",
    "DeleteSessions",
    "ReadSessionContext",
    "listSessions",
    "ListSession",
  ])
    assert.equal(isSessionToolName(name), false, `${name} 不应被认领`);
});

test("输出解析：字符串化 JSON 解析，非 JSON 字符串原样保留", () => {
  assert.deepEqual(parseSessionToolValue('{"a":1}'), { a: 1 });
  assert.equal(parseSessionToolValue("大结果已保存到文件"), "大结果已保存到文件");
  assert.equal(parseSessionToolValue(undefined), undefined);
  assert.deepEqual(readSessionToolRecord("[1,2]"), {}, "数组不是记录");
  assert.deepEqual(readSessionToolRecord("x"), {});
});

test("会话 id 双形状：session.sessionId / session.session_id / 裸键", () => {
  assert.equal(readSessionToolId({ session: { sessionId: "sc-1" } }), "sc-1");
  assert.equal(readSessionToolId({ session: { session_id: "fleet-1" } }), "fleet-1");
  assert.equal(readSessionToolId({ sessionId: "bare-1" }), "bare-1");
  assert.equal(readSessionToolId({ session_id: "bare-2" }), "bare-2");
  assert.equal(readSessionToolId({}), undefined);
  assert.equal(readSessionToolId(null), undefined);
});

test("长 id 折叠，短 id 原样", () => {
  const long = "0123456789abcdefghijklmnop";
  assert.equal(shortSessionToolId(long), "0123456789ab…klmnop");
  assert.equal(shortSessionToolId("short"), "short");
  assert.equal(
    shortSessionToolId("0123456789abcdefghij"),
    "0123456789abcdefghij",
    "恰好 20 不折叠",
  );
});

test("状态词只映射已知值，未知不漏原始枚举", () => {
  assert.equal(sessionStatusLabelKey("needs_attention"), "attention");
  assert.equal(sessionStatusLabelKey("interrupted"), "stopped");
  assert.equal(sessionStatusLabelKey("running"), "running");
  assert.equal(sessionStatusLabelKey("weird-new-status"), "unknown");
  assert.equal(sessionStatusLabelKey(undefined), "unknown");
});

test("ListSessions 行双形状都能读出标题与状态", () => {
  const sessionControl = readSessionListRows({
    sessions: [
      { session: { sessionId: "s1" }, title: "Fix auth", status: "running" },
      { session: { sessionId: "s2" }, title: "Docs", status: "idle" },
    ],
  });
  assert.deepEqual(
    sessionControl.map((r) => [r.id, r.title, r.statusKey]),
    [
      ["s1", "Fix auth", "running"],
      ["s2", "Docs", "idle"],
    ],
  );

  // fleet 族：session_id + name，标题为空时用短 id。
  const fleet = readSessionListRows({
    sessions: [
      { session_id: "abcdefghijklmnopqrstuvwxyz", name: "Fleet A", status: "needs_attention" },
      { session_id: "short-id", status: "completed" },
    ],
  });
  assert.equal(fleet[0]!.title, "Fleet A");
  assert.equal(fleet[0]!.statusKey, "attention");
  assert.equal(fleet[1]!.title, "short-id");
  assert.equal(fleet[1]!.statusKey, "completed");

  assert.deepEqual(readSessionListRows({}), []);
});

test("SendToSession 回执双形状：admission/delivery 与 outcome/delivery", () => {
  // session-control
  assert.equal(
    readSessionDeliveryStatusKey({ admission: "accepted", delivery: "start_now" }),
    "accepted",
  );
  assert.equal(
    readSessionDeliveryStatusKey({ admission: "accepted", delivery: "queued" }),
    "queued",
  );
  assert.equal(
    readSessionDeliveryStatusKey({ admission: "rejected", delivery: "none" }),
    "rejected",
  );
  // fleet
  assert.equal(readSessionDeliveryStatusKey({ outcome: "sent", delivery: "queued" }), "queued");
  assert.equal(readSessionDeliveryStatusKey({ outcome: "sent" }), "accepted");
  assert.equal(
    readSessionDeliveryStatusKey({ outcome: "rejected", reason: "unattended_turn" }),
    "rejected",
  );
  // 未知不得推断成成功
  assert.equal(readSessionDeliveryStatusKey({}), "unknown");
  assert.equal(
    readSessionDeliveryStatusKey({ admission: "unknown", delivery: "unknown" }),
    "unknown",
  );
});

test("WaitSessions 操作：有回执按回执，无回执按输入的 pending", () => {
  const withReceipt = readSessionOperationRows(
    {
      status: "timed_out",
      operations: [
        {
          operation: { session: { sessionId: "s1" }, sessionId: "s1", commandId: "c1" },
          status: "completed",
        },
        {
          operation: { session: { sessionId: "s2" }, sessionId: "s2", commandId: "c2" },
          status: "needs_attention",
          reason: "approval pending",
          attention: { kind: "approval", message: "Allow write?" },
        },
      ],
    },
    {},
  );
  assert.equal(withReceipt.length, 2);
  assert.equal(withReceipt[0]!.id, "s1");
  assert.equal(withReceipt[0]!.statusKey, "completed");
  assert.equal(withReceipt[1]!.statusKey, "attention");
  assert.equal(withReceipt[1]!.reason, "approval pending");
  assert.equal(withReceipt[1]!.attention, "Allow write?");

  // 还没回执时用输入列表，状态是 pending 而不是 completed。
  const pending = readSessionOperationRows(
    {},
    {
      operations: [{ session: { sessionId: "s3" }, sessionId: "s3", commandId: "c3" }],
    },
  );
  assert.equal(pending.length, 1);
  assert.equal(pending[0]!.id, "s3");
  assert.equal(pending[0]!.statusKey, "pending");
});

test("ReadSession 消息：只收有 text 的行，角色折叠", () => {
  const rows = readSessionMessageRows({
    view: "messages",
    messages: [
      { id: "m1", role: "user", text: "hello" },
      { id: "m2", role: "assistant", text: "hi" },
      { id: "m3", role: "weird", text: "x" },
      { id: "m4", role: "tool" },
    ],
  });
  assert.deepEqual(
    rows.map((r) => [r.roleKey, r.text]),
    [
      ["role.user", "hello"],
      ["role.assistant", "hi"],
      ["message", "x"],
    ],
  );
});

test("搜索覆盖：不可用来源或空 scope 列表才算不完整", () => {
  assert.equal(readSessionScopePartial({ searchScope: { scopes: ["a"] } }), false);
  assert.equal(readSessionScopePartial({ searchScope: { scopes: [] } }), true);
  assert.equal(
    readSessionScopePartial({ searchScope: { scopes: ["a"], unavailableSources: [{ id: "x" }] } }),
    true,
  );
  assert.equal(readSessionScopePartial({}), false);
});

test("接线守护：按名分流排在 family 之前，失败优先，双形状读取在卡里被使用", () => {
  // 排 mcp 与 family 分流之前：四个名字不在 tool-identity 已知表里。
  const sessionIndex = resolver.indexOf("isSessionToolName(");
  const familyIndex = resolver.indexOf("switch (identity.family)");
  const mcpIndex = resolver.indexOf("readMcpToolPresentation(context)");
  assert.ok(sessionIndex > 0, "必须按名认领");
  assert.ok(sessionIndex < familyIndex, "必须排在 family 分流之前");
  assert.ok(mcpIndex < sessionIndex, "必须排在 MCP 分流之后：不抢用户自建 MCP 的同名工具");

  // 失败优先于业务状态。
  assert.match(
    card,
    /const failed = toolCall\.status === "failed" \|\| Boolean\(context\.errorText\);/,
  );
  assert.match(card, /if \(aborted\) \{/);
  // 双形状读取都在卡里被调用，不能只留纯函数没人用。
  for (const fn of [
    "readSessionListRows",
    "readSessionDeliveryStatusKey",
    "readSessionWaitStatusKey",
    "readSessionOperationRows",
    "readSessionMessageRows",
    "readSessionScopePartial",
  ])
    assert.match(card, new RegExp(`${fn}\\(`), `${fn} 未被卡片使用`);
  // fleet 族的 message 字段与 session-control 的 prompt 都要能显示。
  assert.match(
    card,
    /readSessionToolText\(input\.prompt\) \?\? readSessionToolText\(input\.message\)/,
  );
});

test("文案两语言齐备（卡片实际用到的键）", () => {
  const keys = [
    "ListSessions",
    "ReadSession",
    "SendToSession",
    "WaitSessions",
    "ListSessions.running",
    "ReadSession.running",
    "SendToSession.running",
    "WaitSessions.running",
    "found",
    "count",
    "unknown",
    "idle",
    "running",
    "attention",
    "accepted",
    "queued",
    "completed",
    "stopped",
    "failed",
    "rejected",
    "pending",
    "waitEnded",
    "timedOut",
    "cancelled",
    "message",
    "messages",
    "target",
    "sessions",
    "result",
    "unknownSession",
    "empty",
    "scope",
    "partial",
    "more",
    "noMessages",
    "waitingResult",
    "textResult",
    "noResult",
    "role.user",
    "role.assistant",
    "role.system",
    "role.tool",
  ];
  for (const key of keys) {
    const id = `chat.toolCall.session.${key}`;
    assert.equal(typeof zhCN[id], "string", `zh-CN 缺 ${id}`);
    assert.equal(typeof enUS[id], "string", `en-US 缺 ${id}`);
  }
  for (const id of [
    "chat.toolCall.fallback.copyFailed",
    "chat.message.copy",
    "chat.message.copy.copied",
  ]) {
    assert.equal(typeof zhCN[id], "string", `zh-CN 缺 ${id}`);
    assert.equal(typeof enUS[id], "string", `en-US 缺 ${id}`);
  }
  // 本仓 intl 只做 {key} 替换，不含 ICU 复数语法。
  assert.doesNotMatch(zhCN["chat.toolCall.session.found"], /plural/u);
  assert.doesNotMatch(enUS["chat.toolCall.session.found"], /plural/u);
});
