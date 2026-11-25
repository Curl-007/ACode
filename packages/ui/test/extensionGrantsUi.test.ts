// B1-d 剩余批：Renderer 侧授权状态镜像测试。
// 覆盖：首帧整份替换、只接受更大的 rev、引用计数退订、释放后回到空状态。
import { test } from "node:test";
import assert from "node:assert/strict";
import { getExtensionGrantsStore } from "../src/extension-slots/app/extensionGrantsStore.js";

function fakeService() {
  const listeners = new Set();
  return {
    emitted: [],
    onDynamicGrants: () => (listener) => {
      listeners.add(listener);
      return { dispose: () => listeners.delete(listener) };
    },
    emit(snapshot) {
      this.emitted.push(snapshot);
      for (const listener of [...listeners]) listener(snapshot);
    },
    listenerCount: () => listeners.size,
  };
}

const snapshot = (rev, plugins = []) => ({ rev, plugins });

test("首帧整份替换；更小的 rev 被丢弃", () => {
  const service = fakeService();
  const entry = getExtensionGrantsStore(service);
  const release = entry.retain();
  service.emit(snapshot(2, [{ pluginId: "a" }]));
  assert.equal(entry.store.getState().snapshot.rev, 2);
  service.emit(snapshot(1, [{ pluginId: "old" }]));
  assert.equal(entry.store.getState().snapshot.rev, 2, "旧 rev 被丢弃");
  service.emit(snapshot(3, [{ pluginId: "b" }]));
  assert.equal(entry.store.getState().snapshot.rev, 3);
  release();
});

test("引用计数：第一个使用者订阅，最后一个释放时退订并回到空状态", () => {
  const service = fakeService();
  const entry = getExtensionGrantsStore(service);
  const first = entry.retain();
  const second = entry.retain();
  assert.equal(service.listenerCount(), 1, "只订阅一次");
  service.emit(snapshot(1, []));
  first();
  assert.equal(service.listenerCount(), 1, "还有使用者时保持订阅");
  assert.ok(entry.store.getState().snapshot, "状态仍在");
  second();
  assert.equal(service.listenerCount(), 0, "最后一个释放后退订");
  assert.equal(entry.store.getState().snapshot, null, "释放后回到空状态");
});

test("同一服务的 store 复用；重复释放无副作用", () => {
  const service = fakeService();
  assert.equal(getExtensionGrantsStore(service), getExtensionGrantsStore(service));
  const entry = getExtensionGrantsStore(service);
  const release = entry.retain();
  release();
  release();
  assert.equal(service.listenerCount(), 0);
});
