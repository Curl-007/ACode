// B1-a 扩展进程激活事务 + Main 监管器 env/日志缓冲单测（上游 v4，
// spec: apps/acode-cli/specs/extension-host-port.md §9）。
// 激活事务在真实临时插件目录上跑（动态 import 入口）；parentPort 缺省时 hostLog 静默丢弃。
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  runExtensionActivation,
} from "../src/extension-host/activation.ts";
import { buildExtensionHostEnv } from "../src/main/extensionHostEnv.ts";
import { createExtensionLogBuffer } from "../src/main/extensionHostLogBuffer.ts";

function makeHost() {
  const snapshots = [];
  const values = new Map();
  return {
    snapshots,
    failedReasons: new Map(),
    pushSnapshot: (reason) => snapshots.push(reason),
    getValue: (itemId, scopeKey) => values.get(`${itemId}|${scopeKey}`),
    setValue: (itemId, scopeKey, value) => values.set(`${itemId}|${scopeKey}`, value),
    updateValueLive: () => {},
    clearValues: () => {},
  };
}

function makeRecord(rootPath, overrides = {}) {
  return {
    decl: {
      pluginId: "acme.tools",
      rootPath,
      dataPath: join(rootPath, "data"),
      main: "index.mjs",
      activationEvents: ["onAvailable"],
      commands: ["hello"],
      views: [],
      slotItems: [],
      ...overrides,
    },
    declKey: "{}",
    activationEvents: new Set(["onAvailable"]),
    state: "resolved",
    activation: null,
    context: null,
    module: null,
    commands: new Map(),
    views: new Map(),
    itemIds: new Set(),
  };
}

function tempPlugin(source) {
  const dir = mkdtempSync(join(tmpdir(), "acode-ext-test-"));
  writeFileSync(join(dir, "index.mjs"), source);
  return dir;
}

test("激活事务：合法入口激活成功，命令注册进 record，状态快照按序推", async () => {
  const dir = tempPlugin(
    "export function activate(ctx) { ctx.commands.register('hello', () => 'hi'); }",
  );
  try {
    const host = makeHost();
    const record = makeRecord(dir);
    await runExtensionActivation(host, null, record, "index.mjs", "onAvailable");
    assert.equal(record.state, "active");
    assert.ok(record.commands.has("hello"));
    assert.deepEqual(host.snapshots, ["activating acme.tools", "activated acme.tools"]);
    // ctx 冻结：激活后注册命令抛 disposed 之外，直接改 ctx 抛 TypeError
    assert.throws(() => {
      record.context.ctx.extension.id = "other";
    }, TypeError);
    record.context.dispose();
    assert.equal(record.context.disposed, true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("激活事务：入口不导出 activate → failed，本进程不再激活", async () => {
  const dir = tempPlugin("export const x = 1;");
  try {
    const host = makeHost();
    const record = makeRecord(dir);
    await runExtensionActivation(host, null, record, "index.mjs", "onAvailable");
    assert.equal(record.state, "failed");
    assert.match(record.reason, /activate/);
    assert.ok(host.failedReasons.has("acme.tools"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("激活事务：注册未声明的命令 → 激活失败（not-declared）", async () => {
  const dir = tempPlugin(
    "export function activate(ctx) { ctx.commands.register('nope', () => 1); }",
  );
  try {
    const host = makeHost();
    const record = makeRecord(dir);
    await runExtensionActivation(host, null, record, "index.mjs", "onAvailable");
    assert.equal(record.state, "failed");
    assert.match(record.reason, /not declared/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("激活事务：activate 抛错 → failed，事务里的注册不生效", async () => {
  const dir = tempPlugin(
    "export function activate(ctx) { ctx.commands.register('hello', () => 'hi'); throw new Error('boom'); }",
  );
  try {
    const host = makeHost();
    const record = makeRecord(dir);
    await runExtensionActivation(host, null, record, "index.mjs", "onAvailable");
    assert.equal(record.state, "failed");
    assert.equal(record.commands.size, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("监管器 env：白名单过滤 + 设置页代理归一化 + Windows 大小写去重", () => {
  const env = buildExtensionHostEnv(
    { PATH: "/bin", SECRET_TOKEN: "x", http_proxy: "http://shell:1" },
    "linux",
    { httpProxy: "127.0.0.1:7890", noProxy: " a.com , ,b.com ", caCertPath: "/ca.pem" },
  );
  assert.equal(env.PATH, "/bin");
  assert.equal(env.SECRET_TOKEN, undefined);
  // shell 的代理不进白名单；只来自设置页，裸 host:port 补 http://
  assert.equal(env.http_proxy, "http://127.0.0.1:7890");
  assert.equal(env.HTTP_PROXY, "http://127.0.0.1:7890");
  assert.equal(env.NO_PROXY, "a.com,b.com");
  assert.equal(env.NODE_EXTRA_CA_CERTS, "/ca.pem");
  assert.equal(env.ACODE_PROCESS_LABEL, "extension-host");

  const win = buildExtensionHostEnv({ PATH: "C:\\x" }, "win32", { httpProxy: "h:1" });
  // Windows 变量名不分大小写：代理只写一份
  const proxyKeys = Object.keys(win).filter((k) => k.toUpperCase() === "HTTP_PROXY");
  assert.equal(proxyKeys.length, 1);
});

test("监管器日志缓冲：超限截断、sinceSeq 切片、同轮批量推送", async () => {
  const batches = [];
  const lines = [];
  const buffer = createExtensionLogBuffer({
    logger: { info: (m) => lines.push(m), warn: (m) => lines.push(m), error: (m) => lines.push(m) },
    prefix: (gen) => `[extension-host] gen=${gen}`,
    currentGen: () => 7,
    push: (entries) => batches.push(entries),
  });
  buffer.log("info", "hello", { pluginId: "acme.tools" });
  buffer.log("warn", "second");
  // 同轮事件循环：两条合一批
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(batches.length, 1);
  assert.equal(batches[0].length, 2);
  assert.equal(batches[0][0].gen, 7);
  assert.equal(batches[0][0].pluginId, "acme.tools");
  // 写盘行带插件前缀
  assert.match(lines[0], /gen=7 \[acme\.tools\] hello/);
  const all = buffer.snapshot(undefined);
  assert.equal(all.entries.length, 2);
  assert.equal(all.lastSeq, 2);
  const tail = buffer.snapshot(1);
  assert.equal(tail.entries.length, 1);
  assert.equal(tail.entries[0].message, "second");
  // 超过 4KB 的消息在缓冲里被截断
  buffer.log("info", "x".repeat(8192));
  const after = buffer.snapshot(undefined);
  assert.ok(after.entries.at(-1).message.length <= 4096 + 16);
});
