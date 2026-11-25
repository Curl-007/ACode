// B1-d 剩余批：grants.request 与 notifications.show 的 Renderer 中继测试。
// 覆盖：无需弹框时直接返回、同插件在途合并、无窗口 host-unavailable、退订让在途失败、
// 通知的详情页开关/限额/窗口状态与「只有真正弹出才计限额」。
import { test } from "node:test";
import assert from "node:assert/strict";
import { createGrantRequestRelay } from "../src/extensions/grantRequestRelay.js";
import { createNotificationRelay } from "../src/extensions/notificationRelay.js";
import { NOTIFICATION_MIN_INTERVAL_MS } from "@acode/shared/extension-host";

const nullLogger = { info() {}, warn() {}, error() {}, debug() {} };
const state = (overrides: Record<string, unknown> = {}) =>
  ({ declared: ["sessions.read"], granted: [], status: "needs-consent", ...overrides }) as never;

test("grants.request：没有声明/已授予/不在表里时不弹框，直接返回当前档位", async () => {
  const relay = createGrantRequestRelay({
    state: (pluginId) =>
      pluginId === "granted"
        ? state({ granted: ["sessions.read"], status: "granted" })
        : pluginId === "none"
          ? undefined
          : state({ declared: [], status: "inactive" }),
    logger: nullLogger,
  });
  assert.deepEqual(await relay.request("granted"), { granted: ["sessions.read"] });
  assert.deepEqual(await relay.request("none"), { granted: [] });
  assert.deepEqual(await relay.request("inactive"), { granted: [] });
  relay.dispose();
});

test("grants.request：需要授权且无窗口时 host-unavailable", async () => {
  const relay = createGrantRequestRelay({ state: () => state(), logger: nullLogger });
  await assert.rejects(relay.request("acme"), { code: "host-unavailable" });
  relay.dispose();
});

test("grants.request：同插件在途请求合并成一次，回执后按当前状态返回", async () => {
  let granted = false;
  const relay = createGrantRequestRelay({
    state: () =>
      granted
        ? state({ granted: ["sessions.read"], status: "granted" })
        : state(),
    logger: nullLogger,
  });
  const seen: string[] = [];
  const subscription = relay.onRequests((request) => {
    seen.push(request.pluginId);
    granted = true;
    relay.ack({ requestId: request.requestId, ok: true });
  });
  const [first, second] = await Promise.all([relay.request("acme"), relay.request("acme")]);
  assert.equal(seen.length, 1, "只弹一次");
  assert.deepEqual(first, { granted: ["sessions.read"] });
  assert.deepEqual(second, first);
  subscription.dispose();
  relay.dispose();
});

test("grants.request：失败回执按 host-unavailable 拒绝；最后一个监听退订让在途失败", async () => {
  const relay = createGrantRequestRelay({ state: () => state(), logger: nullLogger });
  const subscription = relay.onRequests((request) => {
    relay.ack({ requestId: request.requestId, ok: false, error: "no dialog" });
  });
  await assert.rejects(relay.request("acme"), { code: "host-unavailable" });
  subscription.dispose();

  const second = createGrantRequestRelay({ state: () => state(), logger: nullLogger });
  const hold = second.onRequests(() => {});
  const pending = second.request("acme");
  hold.dispose();
  await assert.rejects(pending, { code: "host-unavailable" });
  second.dispose();
});

test("notifications.show：详情页开关关闭时 muted，不弹也不计限额", async () => {
  const relay = createNotificationRelay({
    staticTable: () => ({ rev: 1, plugins: [] }) as never,
    grantState: () => state({ notificationsEnabled: false }) as never,
    logger: nullLogger,
  });
  let fired = 0;
  const subscription = relay.onRequests(() => {
    fired += 1;
  });
  assert.deepEqual(await relay.show("acme", { title: "t", body: "b" }), {
    shown: false,
    reason: "muted",
  });
  assert.equal(fired, 0);
  subscription.dispose();
  relay.dispose();
});

test("notifications.show：无窗口时 host-unavailable；回执 shown 才计限额", async () => {
  let now = 1_000_000;
  const relay = createNotificationRelay({
    staticTable: () => ({ rev: 1, plugins: [] }) as never,
    grantState: () => state() as never,
    logger: nullLogger,
    now: () => now,
  });
  await assert.rejects(relay.show("acme", { title: "t", body: "b" }), { code: "host-unavailable" });

  let results = [{ shown: true }, { shown: true }];
  const subscription = relay.onRequests((request) => {
    relay.ack({ requestId: request.requestId, result: results.shift() as never });
  });
  assert.deepEqual(await relay.show("acme", { title: "t", body: "b" }), { shown: true });
  // 60 秒内第二条被限额挡住，不再弹。
  assert.deepEqual(await relay.show("acme", { title: "t", body: "b" }), {
    shown: false,
    reason: "rate-limited",
  });
  // 过了间隔窗口后可以再弹。
  now += NOTIFICATION_MIN_INTERVAL_MS + 1;
  assert.deepEqual(await relay.show("acme", { title: "t", body: "b" }), { shown: true });
  subscription.dispose();
  relay.dispose();
});

test("notifications.show：未弹出的回执不计入限额", async () => {
  const relay = createNotificationRelay({
    staticTable: () => ({ rev: 1, plugins: [] }) as never,
    grantState: () => state() as never,
    logger: nullLogger,
    now: () => 5_000_000,
  });
  const results = [{ shown: false, reason: "focused" }, { shown: true }];
  const subscription = relay.onRequests((request) => {
    relay.ack({ requestId: request.requestId, result: results.shift() as never });
  });
  assert.deepEqual(await relay.show("acme", { title: "t", body: "b" }), {
    shown: false,
    reason: "focused",
  });
  // 第一次没弹，所以第二次不被 60 秒间隔挡住。
  assert.deepEqual(await relay.show("acme", { title: "t", body: "b" }), { shown: true });
  subscription.dispose();
  relay.dispose();
});

test("notifications.show：target 指向别的插件的视图时 not-declared", async () => {
  const relay = createNotificationRelay({
    staticTable: () =>
      ({
        rev: 1,
        plugins: [
          {
            pluginId: "other",
            name: "Other",
            rootPath: "/p",
            enabled: true,
            extension: { state: "ok", views: [{ id: "panel", title: "Panel" }], grants: [], protocols: {} },
            slotItems: [],
            problems: [],
            ignored: [],
          },
        ],
      }) as never,
    grantState: () => state() as never,
    logger: nullLogger,
  });
  await assert.rejects(
    relay.show("acme", { title: "t", body: "b", target: { view: "other/panel" } }),
    { code: "not-declared" },
  );
  relay.dispose();
});
