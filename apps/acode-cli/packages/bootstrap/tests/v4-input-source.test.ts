// B3-b 输入来源线格式（上游 v4）：只有可信 Host 能写入，非法形状 strict 拒绝。
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  commandPayloadSchemas,
  conversationInputSourceSchema,
} from "@acode/shared/acode-protocol-v4";

test("来源 schema：session/extension 通过，未知 kind 与多余字段拒绝", () => {
  assert.deepEqual(conversationInputSourceSchema.parse({ kind: "session", sessionId: "sess_a" }), {
    kind: "session",
    sessionId: "sess_a",
  });
  assert.deepEqual(conversationInputSourceSchema.parse({ kind: "extension", pluginId: "demo" }), {
    kind: "extension",
    pluginId: "demo",
  });
  assert.equal(conversationInputSourceSchema.safeParse({ kind: "host" }).success, false);
  assert.equal(
    conversationInputSourceSchema.safeParse({ kind: "session", sessionId: "s", trust: true })
      .success,
    false,
  );
});

test("createSession.firstInput 与 sendText 接受来源；workspace 过滤等工具字段不回流", () => {
  const source = { kind: "extension" as const, pluginId: "demo" };
  const created = commandPayloadSchemas.createSession.parse({
    workspaceId: "/workspace",
    firstInput: { text: "Run", source },
  });
  assert.deepEqual(created.firstInput?.source, source);
  const sent = commandPayloadSchemas.sendText.parse({ text: "Next", source });
  assert.deepEqual(sent.source, source);
  assert.equal(
    commandPayloadSchemas.sendText.safeParse({ text: "Next", source: { kind: "extension" } })
      .success,
    false,
  );
});
