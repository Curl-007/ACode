// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: 无 createTestAgentRuntime 基建（memory-dream.test.ts 同款裁决），
// 上游全 runtime 集成用例改写为「子代理 broker 包装 + guarded executor」组合直测：
// 危险命令经包装路由到父会话、origin 保留 child 归属、approvalMode 原样透传、
// 单次确认结算后不可重复应答。Spec: guarded-collaboration-mode-port.md。
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createSessionId,
  createToolCallId,
  type PermissionBrokerRequest,
  type SessionEvent,
} from "@acode/contracts";
import { createToolExecutor } from "../src/tool/executor.js";
import { createToolRegistry } from "../src/tool/registry.js";
import { bashToolEntry } from "../src/tool/handlers/bash.js";
import { PermissionService } from "../src/permission/service.js";
import { createManualPermissionBroker } from "../src/permission/broker.js";
import { createSubagentInteractionBroker } from "../src/runtime/helpers/subagent-interaction-broker.js";

describe("guarded subagent ingress", () => {
  for (const agentType of ["Explore", "general-purpose", "custom"]) {
    it(`${agentType} routes a dangerous-command request to its parent with child origin`, async () => {
      const requests: PermissionBrokerRequest[] = [];
      const events: SessionEvent[] = [];
      const parentSessionId = createSessionId("guarded-parent");
      const childSessionId = createSessionId("guarded-child");
      const broker = createManualPermissionBroker({
        onRequest: (request) => {
          requests.push(request);
        },
      });
      const wrapped = createSubagentInteractionBroker(broker, {
        agentId: "agent-1",
        agentType,
        childSessionId,
        description: "fixture child",
        parentSessionId,
      });
      const registry = createToolRegistry();
      let handlerCalls = 0;
      registry.register({
        ...bashToolEntry,
        handler: async () => {
          handlerCalls++;
          throw new Error("Must not execute");
        },
        outputSchema: undefined,
      });
      const executor = createToolExecutor({
        registry,
        getMode: () => "guarded" as const,
        getWorkingDirectory: () => "/workspace/guarded-fixture",
        sessionId: childSessionId,
        permissionService: new PermissionService(),
        sessionStore: {
          getSession: async () => ({ projectID: "guarded-project" }),
          getProjectPermission: async () => ({ version: 1 }),
        } as never,
        getBashShellSelection: () => ({
          dialect: "posix" as const,
          source: "auto-detected" as const,
          display: { name: "bash" },
        }),
        permissionBroker: wrapped,
        emitEvent: async (event) => {
          events.push(event);
        },
      } as never);
      const pending = executor.execute({
        id: createToolCallId("guarded-child-rm"),
        name: "Bash",
        input: { command: "rm -rf fixture" },
      });
      for (let i = 0; i < 200 && requests.length === 0; i++) {
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      assert.equal(requests.length, 1);
      assert.equal(requests[0]!.mode, "guarded");
      assert.equal(requests[0]!.approvalMode, "user-once");
      // 路由到父会话，origin 保留 child 归属
      assert.equal(requests[0]!.sessionId, parentSessionId);
      assert.equal(requests[0]!.origin?.kind, "subagent");
      assert.equal(
        (requests[0]!.origin as { childSessionId?: string }).childSessionId,
        childSessionId,
      );
      assert.equal(handlerCalls, 0);
      const id = requests[0]!.requestId;
      assert.equal(broker.listPendingRequests().length, 1);
      assert.equal(
        broker.resolvePermission(id, { decision: "deny", reason: "test denied" }),
        true,
      );
      // 单次确认结算后不可重复应答
      assert.equal(broker.resolvePermission(id, { decision: "allow" }), false);
      const result = await pending;
      assert.equal(result.success, false);
      assert.ok(result.error?.message.includes("test denied"));
      assert.equal(handlerCalls, 0);
      assert.deepEqual(broker.listPendingRequests(), []);
    });
  }
});