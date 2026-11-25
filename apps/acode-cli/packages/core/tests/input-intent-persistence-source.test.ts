// B3-b：可信输入来源随 canonical intent 持久化，冷热同形。
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildPersistedConversationInputIntent } from "../src/runtime/methods/input-intent-persistence.js";

const base = {
  sourceCommandId: "command-1",
  queueItemId: "queue-1",
  clientId: "client-1",
  kind: "sendText" as const,
  requestedDelivery: "startNow" as const,
  admittedDelivery: "startNow" as const,
  admissionSeq: 1,
  admittedAt: 2,
};

test("来源写入持久化 intent；缺席保持缺席", () => {
  const withSource = buildPersistedConversationInputIntent(
    "hello",
    { ...base, source: { kind: "extension", pluginId: "demo" } },
    "drained",
  );
  assert.deepEqual(withSource?.source, { kind: "extension", pluginId: "demo" });
  const without = buildPersistedConversationInputIntent("hello", base, "drained");
  assert.equal("source" in without!, false);
  assert.equal(
    buildPersistedConversationInputIntent(
      "hello",
      { ...base, source: { kind: "session", sessionId: "sess_parent" } },
      "queued",
    )?.source.kind,
    "session",
  );
});
