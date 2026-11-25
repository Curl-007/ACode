// B3-b App-control Host 端口测试：可信绑定、发现范围、只读投影与 V4 来源注入。
import { test } from "node:test";
import assert from "node:assert/strict";
import { createAppControlService } from "../src/app-control/index.js";

const workspacePath = process.cwd();
const root = {
  workspacePath,
  taskId: "sess_root",
  hostId: "local",
  projectId: "project-1",
  title: "Root",
  status: "idle",
  pinned: false,
  archived: false,
  updatedAt: 2,
};
const target = { ...root, taskId: "sess_target", title: "Target", projectId: null };
const project = { id: "project-1", hostId: "local", name: "Project", deleted: false, roots: [] };

function binding(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    sourceServerId: "local",
    workspacePath,
    callerSessionId: "sess_root",
    connectionId: "connection-1",
    signal: new AbortController().signal,
    assertCurrent() {},
    ...overrides,
  };
}
function harness() {
  const calls: Array<{ type: string; params: unknown }> = [];
  const reads: string[] = [];
  const deps = {
    sourceServerId: "local",
    projects: {
      async readTree() {
        reads.push("tree");
        return { projects: [project], tasks: [root, target] };
      },
      async readProjects() {
        return [project];
      },
    },
    tasks: {
      async renameTask() {},
      async setTaskPinned() {},
      async archiveTask() {},
      async unarchiveTask() {},
    },
    agent: {
      async readSessionMessages() {
        reads.push("messages");
        return [
          {
            info: { messageId: "msg_1", role: "user" },
            parts: [{ type: "text", text: "hello" }],
          },
        ];
      },
      async readSession() {
        throw Object.assign(new Error("no runtime"), { code: "ACODE_AGENT_RUNTIME_UNAVAILABLE" });
      },
      async sendConversationCommandV4(params: unknown) {
        calls.push({ type: "command", params });
        return {
          commandId: (params as { envelope: { commandId: string } }).envelope.commandId,
          status: "accepted",
          revisionAtDecision: 1,
          result: { type: "inputAccepted", inputId: "x", delivery: "startNow" },
        };
      },
      onDynamicConversationFrame() {
        return () => ({ dispose() {} });
      },
      onAgentRuntimeRestarted() {
        return { dispose() {} };
      },
    },
    models: {
      async getView() {
        return { revision: 1, providers: [] };
      },
    },
  };
  const service = createAppControlService(deps as never);
  return { service, calls, reads, deps };
}

test("bind：只接受本 Host 的真实根会话；source 不匹配与未知会话 fail closed", async () => {
  const h = harness();
  const bound = await h.service.bind(binding() as never);
  assert.equal(bound.caller, "session");
  assert.equal(bound.rootSession.sessionId, "sess_root");
  await assert.rejects(h.service.bind(binding({ sourceServerId: "remote" }) as never), {
    code: "forbidden",
  });
  await assert.rejects(h.service.bind(binding({ callerSessionId: "sess_missing" }) as never), {
    code: "forbidden",
  });
});

test("bindClient：客户端身份必须规范；clientId 进入 callerId 与幂等键", async () => {
  const h = harness();
  const context = await h.service.bindClient({
    ...binding(),
    kind: "client",
    clientId: "extension:demo",
    connectionId: "connection-2",
  } as never);
  assert.equal(context.caller, "client");
  assert.equal(context.callerId, "local:client:extension:demo");
  assert.equal(context.rootSession, undefined);
  await assert.rejects(
    h.service.bindClient({
      ...binding(),
      kind: "client",
      clientId: " extension:demo",
      connectionId: "connection-2",
    } as never),
    { code: "forbidden" },
  );
  await assert.rejects(
    h.service.bindClient({
      ...binding(),
      kind: "client",
      clientId: "",
      connectionId: "connection-2",
    } as never),
    { code: "forbidden" },
  );
});

test("发现与只读：列表带 searchScope；summary 无 runtime 不伪造执行；正文只读现有快照", async () => {
  const h = harness();
  const context = await h.service.bind(binding() as never);
  const list = await h.service.control.listSessions(context as never, {});
  assert.deepEqual(list.sessions.map((item) => item.session.sessionId).sort(), [
    "sess_root",
    "sess_target",
  ]);
  assert.deepEqual(list.searchScope.scopes, [
    { kind: "app", scope: "host", sourceServerId: "local" },
  ]);
  const read = await h.service.control.readSession(context as never, {
    sessionId: "sess_target",
    view: "summary",
  });
  assert.equal(read.view, "summary");
  if (read.view === "summary") {
    assert.equal(read.summary.status, "unknown");
    assert.equal(read.summary.availableActions.includes("interruptSession"), false);
  }
  const messages = await h.service.control.readSession(context as never, {
    sessionId: "sess_target",
    view: "messages",
  });
  assert.equal(messages.view, "messages");
  if (messages.view === "messages")
    assert.deepEqual(messages.messages, [{ id: "msg_1", role: "user", text: "hello" }]);
  assert.ok(h.reads.includes("messages"));
});

test("sendToSession：命令走已有 V4 准入并注入可信 session 来源，客户端无来源时拒绝", async () => {
  const h = harness();
  const context = await h.service.bind(binding() as never);
  const result = await h.service.control.sendToSession(context as never, {
    sessionId: "sess_target",
    prompt: "Run checks",
    requestId: "request-1",
  });
  assert.equal(result.admission, "accepted");
  assert.equal(result.delivery, "start_now");
  assert.equal(h.calls.length, 1);
  const params = h.calls[0]!.params as {
    envelope: { clientId: string; type: string; payload: { source?: unknown; text: string } };
  };
  assert.equal(params.envelope.type, "sendText");
  assert.deepEqual(params.envelope.payload.source, { kind: "session", sessionId: "sess_root" });
  assert.equal(params.envelope.payload.text, "Run checks");

  const clientContext = await h.service.bindClient({
    ...binding(),
    kind: "client",
    clientId: "extension:demo",
    connectionId: "connection-2",
  } as never);
  await assert.rejects(
    h.service.control.sendToSession(clientContext as never, {
      sessionId: "sess_target",
      prompt: "No source",
      requestId: "request-2",
    }),
    { code: "unavailable" },
  );
});

test("rename/archive/pin：统一经 Host 组织态 owner，不写 CLI 数据库；请求回执带身份", async () => {
  const h = harness();
  const context = await h.service.bind(binding() as never);
  assert.deepEqual(
    await h.service.control.renameSession(context as never, {
      sessionId: "sess_target",
      title: "Renamed",
      requestId: "request-r",
    }),
    { requestId: "request-r", status: "applied" },
  );
  assert.deepEqual(
    await h.service.control.setSessionArchived(context as never, {
      sessionId: "sess_target",
      archived: true,
      requestId: "request-a",
    }),
    { requestId: "request-a", status: "applied" },
  );
  assert.deepEqual(
    await h.service.control.setSessionPinned(context as never, {
      sessionId: "sess_target",
      pinned: true,
      requestId: "request-p",
    }),
    { requestId: "request-p", status: "applied" },
  );
});
