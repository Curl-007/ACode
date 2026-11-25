// B1-d 剩余批：会话列表泵测试（spec: apps/acode-cli/specs/extension-host-port.md §10）。
// 覆盖：无来源时 unavailable、首帧整份 snapshot、只推真实变化的 delta、
// 有订阅者才订阅投影、最后退订即停、截断标记。
import { test } from "node:test";
import assert from "node:assert/strict";
import { createSessionListPump } from "../src/extensions/sessionListPump.js";

const nullLogger = { info() {}, warn() {}, error() {}, debug() {} };

function taskRow(overrides: Record<string, unknown> = {}) {
  return {
    address: { workspacePath: "/w", taskId: "t1" },
    meta: { title: "Task 1", updatedAt: 1_000 },
    membership: { pinned: false, archived: false },
    liveStatus: "idle",
    sourceAvailability: "available",
    ...overrides,
  };
}

function source(initial: unknown[]) {
  const rows = [...initial];
  const listeners = new Set();
  return {
    rows,
    read: () => rows,
    subscribe(onChange: () => void) {
      listeners.add(onChange);
      onChange();
      return { dispose: () => listeners.delete(onChange) };
    },
    set(next: unknown[]) {
      rows.length = 0;
      rows.push(...next);
      for (const listener of [...listeners]) listener();
    },
    subscriberCount: () => listeners.size,
  };
}

test("没有来源或本机 id 时显式 unavailable，不推假事件", () => {
  const pump = createSessionListPump({
    taskRows: undefined,
    localSourceServerId: () => "local",
    logger: nullLogger,
  });
  const errors: unknown[] = [];
  pump.subscribe("acme")(() => {}, (error) => errors.push(error));
  assert.equal(errors.length, 1);
  assert.equal((errors[0] as { code?: string }).code, "unavailable");

  const noId = createSessionListPump({
    taskRows: source([]),
    localSourceServerId: () => undefined,
    logger: nullLogger,
  });
  const errors2: unknown[] = [];
  noId.subscribe("acme")(() => {}, (error) => errors2.push(error));
  assert.equal(errors2.length, 1);
});

test("首帧是整份 snapshot；同内容变化不推 delta", () => {
  const rows = source([taskRow()]);
  const pump = createSessionListPump({
    taskRows: rows,
    localSourceServerId: () => "local",
    logger: nullLogger,
  });
  const events: Array<Record<string, unknown>> = [];
  const subscription = pump.subscribe("acme")((event) => events.push(event as never), () => {});
  assert.equal(events.length, 1);
  assert.equal(events[0]!.kind, "snapshot");
  assert.equal((events[0]!.sessions as unknown[]).length, 1);
  // 只改 updatedAt 之外的内容不变 → 不推。
  rows.set([taskRow()]);
  assert.equal(events.length, 1, "内容不变不推增量");
  // 标题变化 → 推 delta。
  rows.set([taskRow({ meta: { title: "Renamed", updatedAt: 2_000 } })]);
  assert.equal(events.length, 2);
  assert.equal(events[1]!.kind, "delta");
  assert.equal((events[1]!.upserted as Array<{ title: string }>)[0]!.title, "Renamed");
  subscription.dispose();
  pump.dispose();
});

test("删除与新增都进 delta；最后退订后停止订阅投影", () => {
  const rows = source([taskRow(), taskRow({ address: { workspacePath: "/w", taskId: "t2" } })]);
  const pump = createSessionListPump({
    taskRows: rows,
    localSourceServerId: () => "local",
    logger: nullLogger,
  });
  const events: Array<Record<string, unknown>> = [];
  const subscription = pump.subscribe("acme")((event) => events.push(event as never), () => {});
  assert.equal(rows.subscriberCount(), 1, "有订阅者才订阅投影");
  rows.set([taskRow({ address: { workspacePath: "/w", taskId: "t3" } })]);
  const delta = events.at(-1)!;
  assert.equal(delta.kind, "delta");
  assert.equal((delta.upserted as unknown[]).length, 1);
  assert.equal((delta.removed as Array<{ sessionId: string }>).length, 2);
  subscription.dispose();
  assert.equal(rows.subscriberCount(), 0, "最后一个退订即停");
  pump.dispose();
});

test("状态映射：running → running，waiting → needs_attention", () => {
  const rows = source([
    taskRow({ address: { workspacePath: "/w", taskId: "a" }, liveStatus: "running" }),
    taskRow({ address: { workspacePath: "/w", taskId: "b" }, liveStatus: "waiting" }),
  ]);
  const pump = createSessionListPump({
    taskRows: rows,
    localSourceServerId: () => "local",
    logger: nullLogger,
  });
  let snapshot: { sessions: Array<{ status: string }> } | undefined;
  const subscription = pump.subscribe("acme")(
    (event) => {
      if (event.kind === "snapshot") snapshot = event as never;
    },
    () => {},
  );
  const statuses = snapshot!.sessions.map((row) => row.status).sort();
  assert.deepEqual(statuses, ["needs_attention", "running"]);
  subscription.dispose();
  pump.dispose();
});

test("超过上限时 snapshot 带 truncated 标记", () => {
  const many = Array.from({ length: 1001 }, (_, index) =>
    taskRow({ address: { workspacePath: "/w", taskId: `t${index}` }, meta: { title: `T${index}`, updatedAt: index } }),
  );
  const pump = createSessionListPump({
    taskRows: source(many),
    localSourceServerId: () => "local",
    logger: nullLogger,
  });
  let snapshot: { sessions: unknown[]; truncated?: boolean } | undefined;
  const subscription = pump.subscribe("acme")(
    (event) => {
      if (event.kind === "snapshot") snapshot = event as never;
    },
    () => {},
  );
  assert.equal(snapshot!.sessions.length, 1000);
  assert.equal(snapshot!.truncated, true);
  subscription.dispose();
  pump.dispose();
});
