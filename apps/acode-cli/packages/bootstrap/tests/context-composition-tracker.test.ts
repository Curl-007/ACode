// A2b tracker 单测（上游 v4，spec: extension-host-port.md §10 B1-c）。
// 覆盖：同轮合并、修订号单调、通知 schema、record 接线（runtime 缺席不接线）。
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ContextCompositionRevisionTracker,
  getContextCompositionTracker,
  subscribeSessionContextComposition,
} from "../src/acode-protocol-v4/context-composition/tracker.js";

test("tracker：同轮事件循环的多次变更只加一次修订号、只发一条通知", async () => {
  const events: Array<{ sessionId: string; revision: number }> = [];
  const tracker = new ContextCompositionRevisionTracker((event) => events.push(event));
  assert.equal(tracker.revision("s1"), 0);
  tracker.markChanged("s1");
  // 第一次变更时修订号立即加一：同轮到达的查询读到新值。
  assert.equal(tracker.revision("s1"), 1);
  tracker.markChanged("s1");
  tracker.markChanged("s1");
  assert.equal(tracker.revision("s1"), 1);
  await Promise.resolve();
  assert.deepEqual(events, [{ sessionId: "s1", revision: 1 }]);
  // 下一轮再加一
  tracker.markChanged("s1");
  await Promise.resolve();
  assert.deepEqual(events[1], { sessionId: "s1", revision: 2 });
});

test("tracker：每 server 一份，挂在 context 上跨 record 存活", () => {
  const events: unknown[] = [];
  const context = {
    notify(notification: { params: unknown }) {
      events.push(notification.params);
    },
  } as never;
  const a = getContextCompositionTracker(context);
  const b = getContextCompositionTracker(context);
  assert.equal(a, b);
  a.markChanged("s1");
  assert.equal(b.revision("s1"), 1);
});

test("record 接线：runtime 变更触发 tracker；runtime 缺席时返回空取消函数", async () => {
  const events: Array<{ sessionId: string; revision: number }> = [];
  const context = {
    notify(notification: { params: { sessionId: string; revision: number } }) {
      events.push(notification.params);
    },
  } as never;
  // 缺席不接线
  const noop = subscribeSessionContextComposition(context, "s1", undefined);
  noop();
  let listener: (() => void) | null = null;
  const runtime = {
    subscribeContextCompositionChanged(cb: () => void) {
      listener = cb;
      return () => {
        listener = null;
      };
    },
  };
  const unsubscribe = subscribeSessionContextComposition(context, "s1", runtime as never);
  listener!();
  await Promise.resolve();
  assert.deepEqual(events, [{ sessionId: "s1", revision: 1 }]);
  unsubscribe();
  assert.equal(listener, null);
});
