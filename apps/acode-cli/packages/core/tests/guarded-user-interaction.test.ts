// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: vitest -> node:test; the Hook-recheck case follows ACode's
// "guarded 不消费 hook modify" boundary (upstream rechecks, ACode keeps the user's
// answer authoritative — guarded-collaboration-mode-port.md §3).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createSessionId,
  createToolCallId,
  SessionEventType,
  type CollaborationMode,
  type PermissionBrokerRequest,
  type PermissionBrokerResult,
  type SessionEvent,
} from "@acode/contracts";
import { createToolExecutor } from "../src/tool/executor.js";
import { askUserQuestionToolEntry } from "../src/tool/handlers/ask-user-question.js";
import { createToolRegistry } from "../src/tool/registry.js";
import { PermissionService } from "../src/permission/service.js";

const QUESTION = "Which color should we use?";
const INPUT = {
  questions: [
    {
      header: "Color",
      question: QUESTION,
      options: [
        { label: "Blue", description: "Use blue" },
        { label: "Red", description: "Use red" },
      ],
    },
  ],
};

async function runQuestion(options: {
  mode?: CollaborationMode;
  answers?: unknown;
  deny?: boolean;
}) {
  const registry = createToolRegistry();
  let handlerCalls = 0;
  registry.register({
    ...askUserQuestionToolEntry,
    handler: async (input, context) => {
      handlerCalls++;
      return askUserQuestionToolEntry.handler(input, context);
    },
  });
  const requests: PermissionBrokerRequest[] = [];
  const events: SessionEvent[] = [];
  const executor = createToolExecutor({
    getMode: () => options.mode ?? "guarded",
    sessionId: createSessionId("guarded-question"),
    registry,
    permissionService: new PermissionService(),
    emitEvent: async (event) => {
      events.push(event);
    },
    permissionBroker: {
      async requestPermission(request): Promise<PermissionBrokerResult> {
        requests.push(request);
        // 有界失败：回归时立即报错，不让重复问答把测试挂死。
        if (requests.length > 1) {
          throw new Error("User answer must not reopen the interaction");
        }
        return options.deny
          ? { decision: "deny", reason: "No answer" }
          : { decision: "modify", modifiedInput: { ...INPUT, answers: options.answers } };
      },
    },
  } as never);
  const result = await executor.execute({
    id: createToolCallId("guarded-question"),
    name: "AskUserQuestion",
    input: INPUT,
  });
  return { result, requests, events, handlerCalls };
}

for (const mode of ["yolo", "guarded"] as const) {
  describe(`${mode} user interaction completion`, () => {
    for (const answer of ["Blue", "Custom teal", undefined]) {
      it(`returns ${answer ?? "(no answer)"} without reopening the question`, async () => {
        const answers = answer === undefined ? {} : { [QUESTION]: answer };
        const { result, requests, events, handlerCalls } = await runQuestion({ mode, answers });
        assert.equal(result.success, true);
        assert.deepEqual((result.output as { answers?: unknown }).answers, answers);
        assert.ok(
          String(result.modelContent).includes(answer ?? "The user did not provide answers"),
        );
        assert.equal(requests.length, 1);
        assert.equal(handlerCalls, 1);
        assert.deepEqual(
          events.map((event) => event.type),
          [
            SessionEventType.PermissionRequested,
            SessionEventType.PermissionResolved,
            SessionEventType.ToolCallStarted,
            SessionEventType.ToolCallResult,
          ],
        );
      });
    }

    it("still rejects invalid answers before the handler", async () => {
      const { result, requests, handlerCalls } = await runQuestion({ mode, answers: 42 });
      assert.equal(result.success, false);
      assert.equal(requests.length, 1);
      assert.equal(handlerCalls, 0);
    });

    it("still respects user denial", async () => {
      const { result, requests, handlerCalls } = await runQuestion({ mode, deny: true });
      assert.equal(result.success, false);
      assert.ok(result.error?.message.includes("No answer"));
      assert.equal(requests.length, 1);
      assert.equal(handlerCalls, 0);
    });
  });
}