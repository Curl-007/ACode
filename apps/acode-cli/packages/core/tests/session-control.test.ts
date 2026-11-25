// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: 测试由 vitest 改写为 node:test，会话工具接线用 ACode 的 ToolRegistry/executor 结构。
// ============================================================
// CLI 会话控制模型工具接线单测（上游 zai-org/ZCode v4.0.0 → ACode 移植）
// ============================================================
// 覆盖四个移植要点：未绑定不注册/不可调用、retryOf→requestId 注入、工具 schema
// 不向模型暴露 requestId/session 引用、子代理 runtimeScope 拒绝。
// 测试场景移植自上游 core/src/tool/session-control/contract.test.ts，运行时改用 node:test。
import test from "node:test";
import assert from "node:assert/strict";
import { SessionControlError, type CliSessionControl } from "@acode/session-control/contracts";
import { ToolRegistryImpl } from "../src/tool/registry.js";
import { registerBuiltInTools } from "../src/tool/handlers/index.js";
import {
  SESSION_CONTROL_TOOL_NAMES,
  sessionControlTools,
  sessionControlToolsByKind,
} from "../src/tool/session-control/index.js";
import {
  sessionControlForRuntime,
  type SessionControlBinding,
} from "../src/tool/session-control/contract.js";
import type { ToolEntry, ToolExecutionContext } from "../src/tool/types.js";

const ROOT_SESSION = { kind: "cli", workspacePath: "/workspace", sessionId: "sess_root" } as const;
/**
 * ACode 会话舰队族（specs/session-fleet.md R1）早于本移植就占用了这两个名字。
 * 未绑定时它们必须是舰队实现；绑定后由会话控制变体接管（本测试只覆盖「未绑定不变」）。
 */
const FLEET_OWNED_NAMES = new Set(["ListSessions", "SendToSession"]);
const CLI_TOOL_NAMES = sessionControlToolsByKind.cli.map((entry) => entry.metadata.name);
const APP_ONLY_NAMES = sessionControlTools
  .map((entry) => entry.metadata.name)
  .filter((name) => !CLI_TOOL_NAMES.includes(name));

function findEntry(name: string, kind: "cli" | "app" = "cli"): ToolEntry {
  const entry = sessionControlToolsByKind[kind].find((item) => item.metadata.name === name);
  assert.ok(entry, `tool entry ${name} for ${kind} must exist`);
  return entry;
}

/** 可信上下文：binding 的根会话与执行会话必须一致（上游 requireBinding 的同一复验）。 */
function cliBinding(control: CliSessionControl): SessionControlBinding {
  return {
    kind: "cli",
    control,
    context() {
      return {
        callerId: ROOT_SESSION.sessionId,
        rootSession: { ...ROOT_SESSION },
        allowedScopes: [{ ...ROOT_SESSION }],
      };
    },
  };
}

interface CapturedCall {
  method: string;
  input: Record<string, unknown>;
}

/** 只回 SendToSession 回执的控制桩；其余方法记录调用后回等价空结果。 */
function fakeCliControl(calls: CapturedCall[]): CliSessionControl {
  return new Proxy(
    {},
    {
      get: (_target, method) => async (_ctx: unknown, input: unknown) => {
        const methodName = String(method);
        calls.push({ method: methodName, input: input as Record<string, unknown> });
        if (methodName === "sendToSession") {
          const sessionId = String(input.sessionId);
          const session = { kind: "cli", workspacePath: "/workspace", sessionId } as const;
          return {
            requestId: String(input.requestId),
            session,
            operation: { session, sessionId, commandId: "cmd_target" },
            admission: "accepted" as const,
            delivery: "start_now" as const,
          };
        }
        return { ok: true };
      },
    },
  ) as unknown as CliSessionControl;
}

function executionContext(overrides: Partial<ToolExecutionContext> = {}): ToolExecutionContext {
  const controller = new AbortController();
  return {
    toolCallId: "call_default",
    traceId: "trace_test",
    abortSignal: controller.signal,
    workingDirectory: "/workspace",
    workspaceRoot: "/workspace",
    sessionId: "sess_root" as unknown as ToolExecutionContext["sessionId"],
    ...overrides,
  } as ToolExecutionContext;
}

async function rejectsWithForbidden(promise: Promise<unknown>): Promise<void> {
  await assert.rejects(
    promise,
    (error: unknown) => error instanceof SessionControlError && error.code === "forbidden",
    "must reject with a forbidden SessionControlError",
  );
}

// -----------------------------------------------
// 1. 未绑定不注册 / 不可调用
// -----------------------------------------------

test("tool contract: App is a strict superset of the standalone CLI name set", () => {
  const cli = sessionControlToolsByKind.cli.map((entry) => entry.metadata.name);
  const app = sessionControlToolsByKind.app.map((entry) => entry.metadata.name);
  assert.equal(cli.length, 8);
  assert.equal(app.length, 12);
  assert.equal(
    cli.every((name) => app.includes(name)),
    true,
  );
  assert.equal(new Set(sessionControlTools.map((entry) => entry.metadata.name)).size, 12);
});

test("session control tools are not registered without a trusted surface", () => {
  const registry = new ToolRegistryImpl();
  registerBuiltInTools(registry, {});

  // 会话控制专有名字（不含与舰队族同名的 ListSessions / SendToSession）必须全部缺席。
  for (const name of SESSION_CONTROL_TOOL_NAMES) {
    if (FLEET_OWNED_NAMES.has(name)) continue;
    assert.equal(registry.has(name), false, `${name} must be absent without a binding`);
  }
});

test("without a binding the fleet tools keep their own implementations", () => {
  const registry = new ToolRegistryImpl();
  registerBuiltInTools(registry, {});

  for (const name of FLEET_OWNED_NAMES) {
    const entry = registry.get(name);
    assert.ok(entry, `${name} must stay registered as a fleet tool`);
    // 舰队实现不带会话控制的 permission 前缀（session_control.<method>）。
    assert.equal(
      entry.permission.permission.startsWith("session_control."),
      false,
      `${name} must remain the fleet implementation when unbound`,
    );
  }
});

test("session control tools register the CLI subset for cli and the full App set for app", () => {
  const cliRegistry = new ToolRegistryImpl();
  // 同名会话工具按 surface 选择变体，同名覆盖是设计内的同族重铸，静默覆盖告警。
  registerBuiltInTools(cliRegistry, { sessionControlKind: "cli", silentDuplicateWarnings: true });
  assert.deepEqual(
    sessionControlToolsByKind.cli
      .map((entry) => entry.metadata.name)
      .every((name) => cliRegistry.has(name)),
    true,
  );
  for (const name of APP_ONLY_NAMES) {
    assert.equal(cliRegistry.has(name), false, `${name} is App-only`);
  }

  const appRegistry = new ToolRegistryImpl();
  registerBuiltInTools(appRegistry, { sessionControlKind: "app", silentDuplicateWarnings: true });
  for (const name of SESSION_CONTROL_TOOL_NAMES) {
    assert.equal(appRegistry.has(name), true, `${name} must register for the App surface`);
  }
});

test("session control tool cannot be called without a binding on the execution context", async () => {
  const entry = findEntry("SendToSession");
  await rejectsWithForbidden(
    entry.handler(
      { sessionId: "sess_target", prompt: "run checks" },
      executionContext({ sessionControl: undefined }),
    ),
  );
});

test("sessionControlForRuntime filters binding, task type and session id", () => {
  const control = fakeCliControl([]);
  const binding = cliBinding(control);

  assert.equal(sessionControlForRuntime(binding, "interactive", ROOT_SESSION.sessionId), binding);
  // 子会话类型不继承控制权。
  assert.equal(
    sessionControlForRuntime(binding, "subagent_child", ROOT_SESSION.sessionId),
    undefined,
  );
  assert.equal(
    sessionControlForRuntime(binding, "workflow_child", ROOT_SESSION.sessionId),
    undefined,
  );
  // 绑定根会话与执行会话不一致时不收口。
  assert.equal(sessionControlForRuntime(binding, "interactive", "sess_other"), undefined);
  assert.equal(
    sessionControlForRuntime(undefined, "interactive", ROOT_SESSION.sessionId),
    undefined,
  );
});

// -----------------------------------------------
// 2. retryOf → requestId 注入
// -----------------------------------------------

test("sendToSession injects requestId from retryOf when the model replays a receipt", async () => {
  const calls: CapturedCall[] = [];
  const entry = findEntry("SendToSession");

  const result = await entry.handler(
    { sessionId: "sess_target", prompt: "run checks", retryOf: "req_previous" },
    executionContext({ sessionControl: cliBinding(fakeCliControl(calls)) }),
  );

  assert.equal(calls.length, 1);
  assert.equal(calls[0].input.requestId, "req_previous");
  assert.equal(calls[0].input.retryOf, undefined);
  assert.equal(
    (result as { requestId: string }).requestId,
    "req_previous",
    "receipt keeps the replayed identity",
  );
});

test("sendToSession falls back to the tool call id when no retryOf is supplied", async () => {
  const calls: CapturedCall[] = [];
  const entry = findEntry("SendToSession");

  await entry.handler(
    { sessionId: "sess_target", prompt: "run checks" },
    executionContext({
      toolCallId: "call_retry_fallback",
      sessionControl: cliBinding(fakeCliControl(calls)),
    }),
  );

  assert.equal(calls[0].input.requestId, "call_retry_fallback");
});

// -----------------------------------------------
// 3. 工具 schema 不暴露 requestId / session 引用
// -----------------------------------------------

test("session control input schemas expose neither requestId nor full session references", () => {
  for (const kind of ["cli", "app"] as const) {
    for (const entry of sessionControlToolsByKind[kind]) {
      const properties = entry.inputSchema.properties as Record<string, unknown> | undefined;
      assert.ok(properties, `${entry.metadata.name} must have JSON schema properties`);
      assert.equal(
        properties.requestId,
        undefined,
        `${entry.metadata.name} must not expose requestId to the model`,
      );
      assert.equal(
        properties.session,
        undefined,
        `${entry.metadata.name} must not expose a full session reference to the model`,
      );
    }
  }

  const sendEntry = findEntry("SendToSession");
  const properties = sendEntry.inputSchema.properties as Record<string, unknown>;
  assert.ok(properties.sessionId, "model-facing input keeps the bare sessionId");
  assert.ok(properties.retryOf, "model-facing input keeps retryOf for replays");
});

// -----------------------------------------------
// 4. 子代理 runtimeScope 拒绝
// -----------------------------------------------

test("session control rejects subagent runtime scope even with a trusted binding", async () => {
  const calls: CapturedCall[] = [];
  const entry = findEntry("SendToSession");

  await rejectsWithForbidden(
    entry.handler(
      { sessionId: "sess_target", prompt: "run checks" },
      executionContext({
        sessionControl: cliBinding(fakeCliControl(calls)),
        runtimeScope: "subagent",
      }),
    ),
  );
  assert.equal(calls.length, 0, "no control call may leave a subagent runtime");
});

test("session control rejects a binding whose root session is not the executing session", async () => {
  const entry = findEntry("SendToSession");
  const binding = cliBinding(fakeCliControl([]));

  await rejectsWithForbidden(
    entry.handler(
      { sessionId: "sess_target", prompt: "run checks" },
      executionContext({ sessionControl: binding, sessionId: "sess_other" as never }),
    ),
  );
});
