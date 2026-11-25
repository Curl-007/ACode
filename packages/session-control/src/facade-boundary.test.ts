// B3-a 用例边界测试：可信上下文与端口幂等键不出现在模型工具 schema（spec: session-control-port.md）。
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cliCreateSessionInputSchema,
  cliListSessionsInputSchema,
  cliReadSessionInputSchema,
  type CliSessionControlDependencies,
  type CliSessionRef,
} from "../src/contract.js";
import { createCliSessionControl } from "../src/application/cli/index.js";

const workspace = { kind: "cli" as const, workspacePath: "/workspace" };
const target = { ...workspace, sessionId: "sess_target" };
const ctx = {
  callerId: "caller",
  rootSession: { ...workspace, sessionId: "sess_root" },
  allowedScopes: [workspace],
};

test("模型 schema 只有业务字段与裸 sessionId，拒绝身份、权限、trace 与端口幂等键", () => {
  for (const schema of [cliCreateSessionInputSchema, cliReadSessionInputSchema]) {
    assert.ok(!("workspace" in schema.tool.shape));
    assert.ok(!("cwd" in schema.tool.shape));
    assert.ok(!("session" in schema.tool.shape));
    assert.ok(!("requestId" in schema.tool.shape));
    assert.ok(!("traceId" in schema.tool.shape));
  }
  assert.deepEqual(Object.keys(cliListSessionsInputSchema.shape), ["query", "cursor", "limit"]);
  assert.deepEqual(Object.keys(cliCreateSessionInputSchema.tool.shape), [
    "prompt",
    "model",
    "retryOf",
  ]);
  assert.deepEqual(Object.keys(cliReadSessionInputSchema.tool.shape), [
    "sessionId",
    "view",
    "cursor",
    "limit",
  ]);
  assert.equal(
    cliReadSessionInputSchema.tool.safeParse({
      sessionId: "sess_target",
      view: "summary",
      session: target,
    }).success,
    false,
  );
  assert.equal(
    cliReadSessionInputSchema.tool.safeParse({
      sessionId: "sess_target",
      view: "summary",
      requestId: "invented",
    }).success,
    false,
  );
});

test("CLI facade 用可信端口解析完整引用，再授权；取消与未知目标 fail closed", async () => {
  const actions: string[] = [];
  const calls: string[] = [];
  const ports: CliSessionControlDependencies = {
    access: {
      async authorize(_ctx, request) {
        actions.push(request.action);
        return { scope: request.scope, fence: "fence" };
      },
    },
    sessions: {
      async resolveSession(_ctx, sessionId) {
        calls.push(sessionId);
        return sessionId === target.sessionId ? target : undefined;
      },
      async listSessions() {
        return { sessions: [] };
      },
      async readSession(_ctx, input) {
        return {
          view: "summary",
          summary: {
            session: input.session,
            title: "Target",
            status: "idle",
            availableActions: ["readSession"],
          },
        };
      },
    },
    execution: {} as never,
    observations: {} as never,
    deadlines: { create: () => ({ expired: new Promise(() => {}), close() {} }) },
  };
  const facade = createCliSessionControl(ports);
  const result = await facade.readSession(ctx, { sessionId: target.sessionId, view: "summary" });
  assert.equal(result.view, "summary");
  if (result.view === "summary") assert.deepEqual(result.summary.session, target);
  assert.deepEqual(calls, [target.sessionId]);
  assert.deepEqual(actions, ["readSession"]);
  await assert.rejects(facade.readSession(ctx, { sessionId: "sess_unknown", view: "summary" }), {
    code: "forbidden",
  });
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    facade.readSession(
      { ...ctx, signal: controller.signal },
      { sessionId: target.sessionId, view: "summary" },
    ),
    { code: "cancelled" },
  );
  assert.deepEqual(calls, [target.sessionId, "sess_unknown"]);
});
