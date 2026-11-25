// B1-d 会话读连接：登记上限与不可用收敛（spec: apps/acode-cli/specs/extension-host-port.md §10）。
// 覆盖：没有 agent 时 readRows 以 unavailable 结束、每插件 8 个会话上限、非本机会话 forbidden、
// 交互类缺 controlScope 时 forbidden、换代（detach）让一次性读取以 cancelled 结束。
import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_SESSION_SUBSCRIPTIONS_PER_PLUGIN } from "@acode/shared/extension-host";
import { createSessionReads } from "../src/extensions/sessionReads.js";
import type { SessionsBackend } from "../src/extensions/sessionsBackend.js";

const nullLogger = { info() {}, warn() {}, error() {}, debug() {} };

const localSession = (sessionId: string) => ({
  kind: "app" as const,
  sourceServerId: "local",
  workspacePath: "/w",
  sessionId,
});

function fakeSessions(overrides: Record<string, unknown> = {}): SessionsBackend {
  return {
    run: async (_call: unknown, _capabilityId: string, invoke: (ctx: unknown, control: unknown) => Promise<unknown>) =>
      invoke({ callerId: "extension:acme" }, {
        readSession: async (_ctx: unknown, input: { sessionId: string }) => ({
          view: "summary",
          summary: { session: localSession(input.sessionId), title: input.sessionId, status: "idle", availableActions: [] },
        }),
      }),
    abortPlugin() {},
    abortAll() {},
    ...overrides,
  } as unknown as SessionsBackend;
}

test("没有 agent 时读正文与订阅都以 unavailable 结束，不伪造事件", async () => {
  const reads = createSessionReads({
    agent: undefined,
    sessions: fakeSessions(),
    taskRows: undefined,
    localSourceServerId: () => "local",
    currentGen: () => 1,
    logger: nullLogger,
  });
  await assert.rejects(reads.readRows({ pluginId: "acme", gen: 1 }, { sessionId: "s1", limit: 10 }), {
    code: "unavailable",
  });
  const errors: unknown[] = [];
  reads.onDidChangeRows({ pluginId: "acme", gen: 1 }, { sessionId: "s1" })(() => {}, (error) => {
    errors.push(error);
  });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(errors.length, 1);
  assert.equal((errors[0] as { code?: string }).code, "unavailable");
  reads.dispose();
});

test("每插件同时订阅的不同会话不超过上限：超出的登记以 limit-exceeded 结束", async () => {
  const reads = createSessionReads({
    agent: undefined,
    sessions: fakeSessions(),
    taskRows: undefined,
    localSourceServerId: () => "local",
    currentGen: () => 1,
    logger: nullLogger,
  });
  const errors: unknown[] = [];
  const subscriptions = [];
  for (let index = 0; index < MAX_SESSION_SUBSCRIPTIONS_PER_PLUGIN + 1; index += 1) {
    subscriptions.push(
      reads.onDidChangeRows({ pluginId: "acme", gen: 1 }, { sessionId: `s${index}` })(
        () => {},
        (error) => errors.push(error),
      ),
    );
  }
  // 上限在解析前同步检查：第 9 个立刻失败，其余进入解析（agent 缺席 → unavailable）。
  assert.ok(
    errors.some((error) => (error as { code?: string }).code === "limit-exceeded"),
    "超上限的登记必须以 limit-exceeded 结束",
  );
  for (const subscription of subscriptions) subscription.dispose();
  reads.dispose();
});

test("非本机会话与缺 controlScope 的交互读取都报 forbidden", async () => {
  const remote = fakeSessions({
    run: async (_call: unknown, _capabilityId: string, invoke: (ctx: unknown, control: unknown) => Promise<unknown>) =>
      invoke({ callerId: "extension:acme" }, {
        readSession: async () => ({
          view: "summary",
          summary: {
            session: { kind: "app", sourceServerId: "other-host", workspacePath: "/w", sessionId: "s1" },
            title: "s1",
            status: "idle",
            availableActions: [],
          },
        }),
      }),
  });
  const reads = createSessionReads({
    agent: undefined,
    sessions: remote,
    taskRows: undefined,
    localSourceServerId: () => "local",
    currentGen: () => 1,
    logger: nullLogger,
  });
  await assert.rejects(reads.readRows({ pluginId: "acme", gen: 1 }, { sessionId: "s1", limit: 10 }), {
    code: "forbidden",
  });
  reads.dispose();

  const local = createSessionReads({
    agent: undefined,
    sessions: fakeSessions(),
    taskRows: undefined,
    localSourceServerId: () => "local",
    currentGen: () => 1,
    logger: nullLogger,
  });
  // 没有 controlScope：交互读取一律 forbidden（插件项目范围检查缺席）。
  await assert.rejects(local.readInteractions({ pluginId: "acme", gen: 1 }, "s1"), {
    code: "forbidden",
  });
  local.dispose();
});

test("detach 让在途的一次性读取以 cancelled 结束", async () => {
  // 解析永不返回：登记停在解析阶段，detach 时按换代以 cancelled 结束。
  const pending = fakeSessions({ run: () => new Promise(() => {}) });
  const reads = createSessionReads({
    agent: undefined,
    sessions: pending,
    taskRows: undefined,
    localSourceServerId: () => "local",
    currentGen: () => 1,
    logger: nullLogger,
  });
  const reading = reads.readInteractions({ pluginId: "acme", gen: 1 }, "s1");
  reads.detach();
  await assert.rejects(reading, { code: "cancelled" });
  reads.dispose();
});
