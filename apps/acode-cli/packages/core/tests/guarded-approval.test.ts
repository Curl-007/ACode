// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: vitest -> node:test（手写 harness，语义覆盖上游 guarded-approval 核心：
// 单次确认生命周期 / yolo 对照 / 预览不越权 / PreTool hook 不替代批准 / 无持久授权 /
// escalate 与持久 updates 拒绝 / 取消清场）。Spec: guarded-collaboration-mode-port.md。
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createSessionId,
  createToolCallId,
  SessionEventType,
  type CollaborationMode,
  type ExecutionShellSelection,
  type PermissionBrokerRequest,
  type PermissionBrokerResult,
  type SessionEvent,
} from "@acode/contracts";
import { createToolExecutor } from "../src/tool/executor.js";
import { createToolRegistry } from "../src/tool/registry.js";
import { bashToolEntry } from "../src/tool/handlers/bash.js";
import { PermissionService } from "../src/permission/service.js";
import { createManualPermissionBroker } from "../src/permission/broker.js";

const POSIX: ExecutionShellSelection = {
  dialect: "posix",
  source: "auto-detected",
  display: { name: "bash" },
};

function harness(
  options: {
    mode?: CollaborationMode;
    answer?: (request: PermissionBrokerRequest) => Promise<PermissionBrokerResult>;
    prepareApproval?: () => { gate: "proceed" } | { gate: "ask" };
    permissionHookAllow?: boolean;
  } = {},
) {
  const registry = createToolRegistry();
  const handlerCalls: unknown[] = [];
  registry.register({
    ...bashToolEntry,
    handler: async (input: unknown) => {
      handlerCalls.push(input);
      return { stdout: "controlled handler result", stderr: "", exitCode: 0, interrupted: false };
    },
    outputSchema: undefined,
    ...(options.prepareApproval ? { prepareApproval: options.prepareApproval } : {}),
  });
  const events: SessionEvent[] = [];
  const requests: PermissionBrokerRequest[] = [];
  const shell = structuredClone(POSIX);
  const mode = options.mode ?? "guarded";
  const hookCalls: unknown[] = [];
  const saveProjectPermissionCalls: unknown[] = [];
  const broker = createManualPermissionBroker({
    onRequest: (request) => {
      requests.push(request);
    },
  });
  const executor = createToolExecutor({
    registry,
    getMode: () => mode,
    getWorkingDirectory: () => "/workspace/original",
    sessionId: createSessionId("guarded"),
    permissionService: new PermissionService(),
    sessionStore: {
      getSession: async () => ({ projectID: "guarded-project" }),
      getProjectPermission: async () => ({ allow: [{ toolName: "Bash" }] }),
      saveProjectPermission: async (value: unknown) => {
        saveProjectPermissionCalls.push(value);
      },
    } as never,
    hookRunner: {
      run: async (input: unknown) => {
        hookCalls.push(input);
        return {
          additionalContexts: [],
          permissionBehavior: "allow" as const,
          ...(options.permissionHookAllow &&
          (input as { hookEventName?: string }).hookEventName === "PermissionRequest"
            ? {
                permissionRequestResult: {
                  behavior: "allow" as const,
                  updatedPermissions: [],
                },
              }
            : {}),
        };
      },
    },
    getBashShellSelection: () => shell,
    permissionBroker: options.answer
      ? {
          requestPermission: async (request: PermissionBrokerRequest) => {
            requests.push(request);
            return options.answer!(request);
          },
        }
      : broker,
    emitEvent: async (event) => {
      events.push(event);
    },
  } as never);
  const execute = (command = "rm -rf build", signal?: AbortSignal) =>
    executor.execute(
      { id: createToolCallId("guarded"), name: "Bash", input: { command } },
      { signal },
    );
  return {
    execute,
    handlerCalls,
    hookCalls,
    broker,
    requests,
    events,
    shell,
    saveProjectPermissionCalls,
  };
}

async function waitForPending(h: ReturnType<typeof harness>): Promise<void> {
  for (let i = 0; i < 200; i++) {
    if (h.broker.listPendingRequests().length === 1) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  assert.equal(h.broker.listPendingRequests().length, 1, "permission request not published");
}

const LIFECYCLE_CASES = [
  ["posix", "rm -r tree", "remove-critical-path"],
  ["git-bash", "rm first second", "remove-critical-path"],
  ["cmd", "rd /S tree", "cmd-remove-tree"],
  ["cmd", "erase /P file", "cmd-delete-files"],
  ["posix", "find . -type f -delete", "find-delete"],
  ["posix", "git clean -f", "git-clean-force"],
  ["git-bash", "robocopy src dst /MIR", "robocopy-delete"],
  ["posix", "rm first --help", "remove-critical-path"],
  ["cmd", "rd target/s/q", "cmd-remove-tree"],
  ["cmd", "del/q target\\one.txt", "cmd-delete-files"],
] as const;

describe("Guarded executor authorization boundary", () => {
  for (const [dialect, command, rule] of LIFECYCLE_CASES) {
    for (const [mode, decision, success, requestCount] of [
      ["guarded", "deny", false, 1],
      ["guarded", "allow", true, 1],
      ["yolo", "deny", true, 0],
    ] as const) {
      it(`deletion lifecycle ${dialect}/${command}: ${mode}/${decision}`, async () => {
        const h = harness({ mode });
        h.shell.dialect = dialect;
        const pending = h.execute(command);
        if (requestCount) {
          await waitForPending(h);
          assert.equal(h.handlerCalls.length, 0);
          assert.equal(
            h.broker.resolvePermission(h.requests[0]!.requestId, {
              decision,
              reason: "Keep deletion fixture",
            }),
            true,
          );
        }
        const result = await pending;
        assert.equal(result.success, success);
        assert.equal(h.requests.length, requestCount);
        if (requestCount) {
          assert.equal(h.requests[0]!.approvalMode, "user-once");
          assert.equal(h.requests[0]!.ruleId, `safety.bash.${rule}`);
          assert.deepEqual(h.requests[0]!.input, { command });
          // 单次确认结算后不可重复应答
          assert.equal(
            h.broker.resolvePermission(h.requests[0]!.requestId, { decision: "allow" }),
            false,
          );
        }
        assert.equal(h.handlerCalls.length, success ? 1 : 0);
        if (success) assert.deepEqual(h.handlerCalls[0], { command });
        else assert.ok(result.error?.message.includes("Keep deletion fixture"));
        assert.ok(h.hookCalls.length > 0, "PreToolUse allow 不能替代用户批准");
        assert.equal(h.saveProjectPermissionCalls.length, 0);
        assert.deepEqual(h.broker.listPendingRequests(), []);
      });
    }
  }

  it("glob force refspec is a single-use ask in guarded and free in yolo", async () => {
    const command = "git push origin +refs/heads/*:refs/heads/*";
    for (const [mode, decision, success, requestCount] of [
      ["guarded", "deny", false, 1],
      ["guarded", "allow", true, 1],
      ["yolo", "deny", true, 0],
    ] as const) {
      const h = harness({ mode, answer: async () => ({ decision }) });
      const result = await h.execute(command);
      assert.equal(result.success, success);
      assert.equal(h.requests.length, requestCount);
      if (requestCount) {
        assert.equal(h.requests[0]!.approvalMode, "user-once");
        assert.equal(h.requests[0]!.ruleId, "safety.bash.git-push-force");
      }
      assert.equal(h.saveProjectPermissionCalls.length, 0);
    }
  });

  it("单次确认不会被工具预览的 proceed 放行", async () => {
    let previewCalls = 0;
    const h = harness({
      prepareApproval: () => {
        previewCalls++;
        return { gate: "proceed" as const };
      },
      answer: async () => ({ decision: "deny" }),
    });
    assert.equal((await h.execute()).success, false);
    assert.equal(h.requests.length, 1);
    assert.equal(previewCalls, 0);
    assert.equal(h.handlerCalls.length, 0);
  });

  it("PermissionRequest hook 的 allow 不能替用户放行危险命令", async () => {
    const h = harness({ permissionHookAllow: true });
    const pending = h.execute();
    await waitForPending(h);
    // hook 已跑但不得结算：broker 请求仍挂起，等待真实用户
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.equal(h.broker.listPendingRequests().length, 1);
    assert.equal(h.handlerCalls.length, 0);
    h.broker.resolvePermission(h.requests[0]!.requestId, { decision: "deny" });
    assert.equal((await pending).success, false);
  });

  it("单次确认拒绝 escalate 与任何持久/会话授权（应答边界）", async () => {
    for (const bad of [
      { decision: "escalate" as const },
      {
        decision: "allow" as const,
        permissionUpdates: [
          { type: "addRules" as const, behavior: "allow" as const, rules: [{ toolName: "Bash" }] },
        ],
      },
      {
        decision: "allow" as const,
        sessionPermissionUpdates: [
          { type: "addRules" as const, behavior: "allow" as const, rules: [{ toolName: "Bash" }] },
        ],
      },
    ]) {
      const h = harness({ answer: async () => bad as PermissionBrokerResult });
      const result = await h.execute();
      assert.equal(result.success, false, JSON.stringify(bad));
      assert.equal(h.handlerCalls.length, 0);
    }
  });

  it("取消 keeps files unexecuted and clears the real broker", async () => {
    const h = harness();
    const controller = new AbortController();
    const pending = h.execute("rm -rf build", controller.signal);
    await waitForPending(h);
    controller.abort();
    assert.equal((await pending).success, false);
    assert.equal(h.handlerCalls.length, 0);
    assert.equal(h.saveProjectPermissionCalls.length, 0);
    assert.deepEqual(h.broker.listPendingRequests(), []);
  });

  it("guarded 输入是冻结快照：审批后引用改写不影响已确认输入", async () => {
    const h = harness({ answer: async () => ({ decision: "allow" }) });
    const result = await h.execute("rm -rf build");
    assert.equal(result.success, true);
    assert.deepEqual(h.handlerCalls[0], { command: "rm -rf build" });
    assert.ok(Object.isFrozen(h.handlerCalls[0]));
  });

  it("PermissionRequested 事件带 approvalMode，供投影收窄选项", async () => {
    const h = harness({ answer: async () => ({ decision: "deny" }) });
    await h.execute();
    const requested = h.events.find((e) => e.type === SessionEventType.PermissionRequested);
    assert.ok(requested);
    assert.equal((requested.payload as { approvalMode?: string }).approvalMode, "user-once");
  });
});