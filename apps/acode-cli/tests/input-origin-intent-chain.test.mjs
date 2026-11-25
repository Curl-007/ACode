// inputOrigin 贯穿链（packages/ui/specs/browser-design-mode-port.md §3.6）：
// live intent（inputIntentMetadata）、edit/retry canonical 重建（fromCanonical）、
// 队列提升（fromQueueItem）三路都保留 Host 可信 inputOrigin；缺席不写字段（fail-closed）。
import assert from "node:assert/strict";
import { test } from "node:test";

const {
  inputIntentMetadata,
  inputIntentMetadataFromCanonical,
  inputIntentMetadataFromQueueItem,
} = await import("../packages/bootstrap/src/acode-protocol-v4/commands/input-intent.ts");

const ENVELOPE = {
  commandId: "cmd-1",
  clientId: "desktop-1",
  sessionId: "s1",
  type: "sendText",
  payload: { text: "hi" },
  issuedAt: 1,
  admissionSeq: 3,
  admittedAt: 1700000000000,
};

const OPTIONS = { text: "hi", requestedDelivery: "startNow" };

test("live intent：信封 inputOrigin 保留；缺席不写", () => {
  const withOrigin = inputIntentMetadata({ ...ENVELOPE, inputOrigin: "desktop" }, OPTIONS);
  assert.equal(withOrigin.inputOrigin, "desktop");
  const without = inputIntentMetadata(ENVELOPE, OPTIONS);
  assert.ok(!("inputOrigin" in without));
});

test("edit/retry canonical：新信封可信值优先，旧 canonical 值兜底", () => {
  const canonical = { kind: "sendText", text: "hi", inputOrigin: "mobile" };
  // 新信封带 desktop（用户换到桌面重发）→ 覆盖
  const overridden = inputIntentMetadataFromCanonical(
    { ...ENVELOPE, inputOrigin: "desktop" },
    canonical,
  );
  assert.equal(overridden.inputOrigin, "desktop");
  // 新信封缺席（旧 CLI 兼容路径）→ 保留原来源
  const kept = inputIntentMetadataFromCanonical(ENVELOPE, canonical);
  assert.equal(kept.inputOrigin, "mobile");
  // 两边都缺席 → 不写
  const absent = inputIntentMetadataFromCanonical(ENVELOPE, { kind: "sendText", text: "hi" });
  assert.ok(!("inputOrigin" in absent));
});

test("队列提升：QueueItem 的 inputOrigin 原样保留", () => {
  const item = {
    sourceCommandId: "cmd-1",
    queueItemId: "q1",
    clientId: "desktop-1",
    kind: "sendText",
    text: "hi",
    inputOrigin: "desktop",
    attachments: [],
    delivery: { requested: "queue", admitted: "queue" },
    order: { admissionSeq: 1 },
    steer: { state: "notRequested" },
    dispatch: { state: "queued" },
    admittedAt: 1700000000000,
  };
  assert.equal(inputIntentMetadataFromQueueItem(item, "hi").inputOrigin, "desktop");
  const { inputOrigin: _drop, ...rest } = item;
  assert.ok(!("inputOrigin" in inputIntentMetadataFromQueueItem(rest, "hi")));
});