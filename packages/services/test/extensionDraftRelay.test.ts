// B1-d 剩余批：workbench.startDraft 中继测试（上游 v4 §18.1 H2）。
// 覆盖：无监听者直接 host-unavailable、回执 ok/失败、最后监听者退订让在途请求失败、dispose 清理。
import { test } from "node:test";
import assert from "node:assert/strict";
import { createExtensionDraftRelay } from "../src/extensions/draftRelay.js";

const nullLogger = { info() {}, warn() {}, error() {}, debug() {} };
const input = { text: "hello" };

test("没有窗口监听时直接 host-unavailable，不排队", async () => {
  const relay = createExtensionDraftRelay({ logger: nullLogger });
  await assert.rejects(relay.requestStart("acme", input), { code: "host-unavailable" });
  relay.dispose();
});

test("回执 ok 解析请求；失败回执带原因拒绝", async () => {
  const relay = createExtensionDraftRelay({ logger: nullLogger });
  const seen: Array<{ requestId: string; text: string; pluginId: string }> = [];
  const subscription = relay.onRequests((request) => {
    seen.push(request);
    // 首个请求成功、第二个失败。
    if (seen.length === 1) relay.ack({ requestId: request.requestId, ok: true });
    else relay.ack({ requestId: request.requestId, ok: false, error: "read-only workspace" });
  });
  assert.equal(await relay.requestStart("acme", input), undefined);
  await assert.rejects(relay.requestStart("acme", input), { message: "read-only workspace" });
  assert.equal(seen.length, 2);
  assert.equal(seen[0]!.text, "hello");
  assert.equal(seen[0]!.pluginId, "acme");
  subscription.dispose();
  relay.dispose();
});

test("最后一个监听者退订：在途请求立即失败，不等超时", async () => {
  const relay = createExtensionDraftRelay({ logger: nullLogger });
  const subscription = relay.onRequests(() => {
    // 故意不回执。
  });
  const pending = relay.requestStart("acme", input);
  subscription.dispose();
  await assert.rejects(pending, { code: "host-unavailable" });
  relay.dispose();
});

test("dispose 让在途请求失败，之后的请求仍是 host-unavailable", async () => {
  const relay = createExtensionDraftRelay({ logger: nullLogger });
  relay.onRequests(() => {});
  const pending = relay.requestStart("acme", input);
  relay.dispose();
  await assert.rejects(pending, { code: "host-unavailable" });
  await assert.rejects(relay.requestStart("acme", input), { code: "host-unavailable" });
});

test("未知 requestId 的回执被忽略，不影响其他请求", async () => {
  const relay = createExtensionDraftRelay({ logger: nullLogger });
  const subscription = relay.onRequests((request) => {
    relay.ack({ requestId: "ghost", ok: false, error: "ignored" });
    relay.ack({ requestId: request.requestId, ok: true });
  });
  assert.equal(await relay.requestStart("acme", input), undefined);
  subscription.dispose();
  relay.dispose();
});
