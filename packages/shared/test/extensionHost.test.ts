// B1-a 协议面单测（上游 v4，spec: apps/acode-cli/specs/extension-host-port.md §9）。
// 覆盖：清单两步校验（engine + schema）、静态表生成（声明/问题/忽略）、贡献表合入（快照/增量/乱序丢弃）。
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applyContributionMessage,
  resolvePluginManifest,
  validateExtensionManifest,
  type ContributionSnapshot,
} from "../src/extension-host/index.js";

const manifest = {
  main: "dist/index.js",
  engines: { acode: "^1.0.0" },
  contributes: {
    commands: [{ id: "hello", title: "Hello" }],
    views: [{ id: "panel", title: "Panel" }],
  },
};

test("清单：合法 manifest 通过两步校验并推导激活事件", () => {
  const result = validateExtensionManifest(manifest);
  assert.equal(result.status, "ok");
  if (result.status !== "ok") return;
  const resolved = resolvePluginManifest(
    { pluginId: "acme.tools", name: "Acme", rootPath: "/plugins/acme" },
    { status: "ok", manifest: { extension: manifest } },
  );
  assert.equal(resolved.entry.extension?.state, "ok");
  assert.ok(resolved.declaration);
  assert.deepEqual(resolved.declaration.commands, ["hello"]);
  assert.deepEqual(resolved.declaration.views, ["panel"]);
  // 命令与视图各推导一条激活事件
  const events = resolved.declaration.activationEvents;
  assert.ok(events.includes("onCommand:hello"));
  assert.ok(events.includes("onView:panel"));
});

test("清单：engines.acode 不满足宿主版本 → incompatible，不给声明", () => {
  const resolved = resolvePluginManifest(
    { pluginId: "acme.tools", name: "Acme", rootPath: "/plugins/acme" },
    { status: "ok", manifest: { extension: { ...manifest, engines: { acode: "^9.0.0" } } } },
  );
  assert.equal(resolved.entry.extension?.state, "incompatible");
  assert.equal(resolved.declaration, null);
});

test("清单：slots 引用未声明的命令 → 条目进 problems，不进静态表", () => {
  const resolved = resolvePluginManifest(
    { pluginId: "acme.tools", name: "Acme", rootPath: "/plugins/acme" },
    {
      status: "ok",
      manifest: {
        extension: manifest,
        slots: {
          "composer.status": [{ id: "s1", target: { command: "nope" } }],
          "unknown.slot": [{ id: "s2", target: { command: "hello" } }],
        },
      },
    },
  );
  assert.equal(resolved.entry.slotItems.length, 0);
  assert.ok(resolved.entry.problems.some((p) => p.reason.includes("nope")));
  assert.ok(resolved.entry.ignored.length > 0);
});

test("清单：slots 合法条目进静态表，target 补全全局 id", () => {
  const resolved = resolvePluginManifest(
    { pluginId: "acme.tools", name: "Acme", rootPath: "/plugins/acme" },
    {
      status: "ok",
      manifest: {
        extension: manifest,
        slots: { "composer.status": [{ id: "s1", target: { command: "hello" } }] },
      },
    },
  );
  assert.equal(resolved.entry.slotItems.length, 1);
  assert.equal(resolved.entry.slotItems[0]!.id, "acme.tools/s1");
  assert.deepEqual(resolved.entry.slotItems[0]!.target, {
    kind: "command",
    id: "acme.tools/hello",
  });
  assert.deepEqual(resolved.declaration?.slotItems, ["s1"]);
});

test("清单：读不出 plugin.json → problems，不阻断其它插件", () => {
  const resolved = resolvePluginManifest(
    { pluginId: "acme.tools", name: "Acme", rootPath: "/plugins/acme" },
    { status: "unreadable", path: ".acode-plugin/plugin.json", reason: "invalid JSON" },
  );
  assert.equal(resolved.entry.extension, null);
  assert.equal(resolved.declaration, null);
  assert.equal(resolved.entry.problems.length, 1);
});

test("贡献表：快照整份替换，delta 只改一条，乱序 rev 丢弃", () => {
  const snapshot: ContributionSnapshot = {
    kind: "snapshot",
    gen: 1,
    rev: 3,
    extensions: [{ pluginId: "acme.tools", state: "active" }],
    values: { "acme.tools/s1": { app: { text: "old" } } },
  };
  let current = applyContributionMessage(null, snapshot);
  assert.deepEqual(current, snapshot);
  const delta = applyContributionMessage(current, {
    kind: "delta",
    gen: 1,
    rev: 4,
    itemId: "acme.tools/s1",
    scopeKey: "app",
    value: { text: "new" },
  });
  assert.deepEqual(delta?.values["acme.tools/s1"], { app: { text: "new" } });
  current = delta!;
  // 同 rev 或更旧的增量一律丢弃（返回 null）
  const stale = applyContributionMessage(current, {
    kind: "delta",
    gen: 1,
    rev: 4,
    itemId: "acme.tools/s1",
    scopeKey: "app",
    value: { text: "stale" },
  });
  assert.equal(stale, null);
  // 旧代际的快照也丢弃
  const oldGen = applyContributionMessage(current, { ...snapshot, gen: 0, rev: 99 });
  assert.equal(oldGen, null);
  // delta 置 null 删除该 scope 的值
  const cleared = applyContributionMessage(current, {
    kind: "delta",
    gen: 1,
    rev: 5,
    itemId: "acme.tools/s1",
    scopeKey: "app",
    value: null,
  });
  assert.equal(cleared?.values["acme.tools/s1"], undefined);
});
