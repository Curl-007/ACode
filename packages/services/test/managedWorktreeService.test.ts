// 受管 worktree 编排（上游 v4 A1，specs/managed-worktree-port.md §6）：
// 幂等启动 / 创建→预留→盖章命令 / 失败重试确认 / 删除占用门。端口全部替身，无 git/CLI 依赖。
import assert from "node:assert/strict";
import { join, sep } from "node:path";
import { test } from "node:test";
import type { CommandAck, CommandEnvelope } from "@acode/shared/acode-protocol-v4";
import { createManagedWorktreeService } from "../src/managed-worktree-tasks/service.js";
import { createWorktreeRemovalGate } from "../src/managed-worktree-tasks/removal-gate.js";
import type { ManagedWorktreeServicePorts } from "../src/managed-worktree-tasks/ports.js";
import type { GitWorktreeRepo } from "../src/git/managed-worktree/contract.js";

const PROJECT = join(sep, "projects", "repo");
const WT = join(sep, "data", ".acode", "worktrees", "0a3f", "repo");
const SHA = "a".repeat(40);

function createSessionEnvelope(commandId: string): CommandEnvelope {
  return {
    type: "createSession",
    commandId,
    clientId: "test-client",
    payload: { firstInput: { text: "hello" } },
  } as unknown as CommandEnvelope;
}

function acceptedAck(sessionId: string): CommandAck {
  return {
    status: "accepted",
    commandId: "cmd",
    result: { type: "createSession", sessionId },
  } as unknown as CommandAck;
}

function makePorts(overrides: {
  git?: Partial<GitWorktreeRepo>;
  sendCommand?: ManagedWorktreeServicePorts["agent"]["sendCommand"];
  repository?: Partial<Awaited<ReturnType<ManagedWorktreeServicePorts["repository"]>>>;
  releaseSessionsUnder?: ManagedWorktreeServicePorts["runtime"]["releaseSessionsUnder"];
  hasTerminalsUnder?: ManagedWorktreeServicePorts["runtime"]["hasTerminalsUnder"];
}) {
  const reserved: Array<Record<string, unknown>> = [];
  const released: Array<Record<string, unknown>> = [];
  const tasksByWorktree: Array<{ taskId: string; workspacePath: string; title: string; archived: boolean }> = [];
  const repository = {
    readTree: () => ({
      projects: [
        { id: "p1", deleted: false, roots: [{ rootPath: PROJECT, isPrimary: true }] },
      ],
      tasks: [],
    }),
    reserveCreatedTask: (input: Record<string, unknown>) => {
      reserved.push(input);
      return { taskId: "sess_x", workspacePath: PROJECT, additionalDirectories: [] };
    },
    releaseReservedTask: (input: Record<string, unknown>) => {
      released.push(input);
      return "released" as const;
    },
    resolveSessionDirectories: () => ({
      workspacePath: PROJECT,
      projectId: "p1",
      additionalDirectories: [],
    }),
    listTasksByWorktree: () => tasksByWorktree,
    readTaskCwd: () => WT,
    ...overrides.repository,
  };
  const git: GitWorktreeRepo = {
    list: async () => ({ sourceRoot: PROJECT, worktrees: [] }),
    create: async (_request, options) => {
      options?.onPathAllocated?.(WT);
      options?.onOutput?.("created\n");
      return {
        ok: true,
        worktree: {
          path: WT,
          bucket: "0a3f",
          sourceRoot: PROJECT,
          head: SHA,
          branchName: null,
          state: "ok",
          dirty: false,
        },
        cwd: WT,
      };
    },
    remove: async () => ({ ok: true }),
    prune: async () => undefined,
    listStartRefs: async () => null,
    isDirty: async () => false,
    resolveManagedWorktree: async () => ({ worktreeRoot: WT, sourceRoot: PROJECT }),
    ...overrides.git,
  };
  const ports: ManagedWorktreeServicePorts = {
    isLocalHost: true,
    repository: async () => repository as unknown as Awaited<ReturnType<ManagedWorktreeServicePorts["repository"]>>,
    git,
    removalGate: createWorktreeRemovalGate(),
    runtime: {
      hasTerminalsUnder: overrides.hasTerminalsUnder ?? (async () => false),
      releaseSessionsUnder:
        overrides.releaseSessionsUnder ?? (async () => ({ released: [], busy: [] })),
    },
    agent: {
      supportsWorktreeCwd: async () => true,
      sendCommand:
        overrides.sendCommand ?? (async (command) => acceptedAck(String((command.envelope.payload as { sessionId?: string }).sessionId ?? "sess_x"))),
      queryCommandResult: async () => "unknown",
    },
  };
  return { ports, reserved, released, tasksByWorktree, repository };
}

test("startNewTask：幂等（同 commandId 复用）→ 预留任务行（cwd/worktreeRoot）→ 命令带 cwd+worktreeCreation", async () => {
  const sent: CommandEnvelope[] = [];
  const { ports, reserved } = makePorts({
    sendCommand: async (command) => {
      sent.push(command.envelope);
      return acceptedAck(String((command.envelope.payload as { sessionId?: string }).sessionId));
    },
  });
  const service = createManagedWorktreeService(ports);
  const envelope = createSessionEnvelope("cmd-1");
  const first = await service.startNewTask({ workspacePath: PROJECT, projectId: "p1", ref: null, envelope });
  assert.ok(first.ok);
  const second = await service.startNewTask({ workspacePath: PROJECT, projectId: "p1", ref: null, envelope });
  assert.ok(second.ok && second.creationId === first.creationId);
  // 等后台 run 完成（settle 后 creations 清空）。
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(sent.length, 1);
  const payload = sent[0]!.payload as { cwd?: string; worktreeCreation?: { path: string; sha: string } };
  assert.equal(payload.cwd, WT);
  assert.equal(payload.worktreeCreation?.path, WT);
  assert.equal(payload.worktreeCreation?.sha, SHA);
  assert.equal(reserved.length, 1);
  assert.equal(reserved[0]!.cwd, WT);
  assert.equal(reserved[0]!.worktreeRoot, WT);
  assert.deepEqual(await service.listCreations(), []);
});

test("startNewTask：非项目主目录 / 远程 identity / CLI 不支持 → 结构化拒绝", async () => {
  const { ports } = makePorts({});
  const service = createManagedWorktreeService(ports);
  await assert.rejects(
    service.startNewTask({
      workspacePath: join(sep, "elsewhere"),
      projectId: "p1",
      ref: null,
      envelope: createSessionEnvelope("cmd-a"),
    }),
    /worktree.not-primary-root/,
  );
  const remote = await service.startNewTask({
    workspacePath: PROJECT,
    workspaceIdentity: "remote:wsl:Ubuntu:/home/u/repo",
    projectId: "p1",
    ref: null,
    envelope: createSessionEnvelope("cmd-b"),
  });
  assert.ok(!remote.ok && remote.error.code === "local-only");
  const unsupported = makePorts({});
  unsupported.ports.agent.supportsWorktreeCwd = async () => false;
  const result = await createManagedWorktreeService(unsupported.ports).startNewTask({
    workspacePath: PROJECT,
    projectId: "p1",
    ref: null,
    envelope: createSessionEnvelope("cmd-c"),
  });
  assert.ok(!result.ok && result.error.code === "unsupported-agent");
});

test("removeWorktree：terminal 占用 / CLI busy / dirty 分别拒绝，空闲放行", async () => {
  const terminalBlocked = makePorts({ hasTerminalsUnder: async () => true });
  const r1 = await createManagedWorktreeService(terminalBlocked.ports).removeWorktree({ projectId: "p1", path: WT });
  assert.ok(!r1.ok && r1.error.code === "worktree-in-use" && r1.error.detail === "terminal");

  const busy = makePorts({ releaseSessionsUnder: async () => ({ released: [], busy: ["sess_busy"] }) });
  const r2 = await createManagedWorktreeService(busy.ports).removeWorktree({ projectId: "p1", path: WT });
  assert.ok(!r2.ok && r2.error.detail === "running");

  const dirty = makePorts({ git: { isDirty: async () => true } });
  const r3 = await createManagedWorktreeService(dirty.ports).removeWorktree({ projectId: "p1", path: WT });
  assert.ok(!r3.ok && r3.error.code === "worktree-dirty");

  const clean = makePorts({});
  const r4 = await createManagedWorktreeService(clean.ports).removeWorktree({ projectId: "p1", path: WT });
  assert.ok(r4.ok);
});

test("removeWorktree：force 仍有任务行 / CLI 驻留 → 拒绝（镜像滞后保护）", async () => {
  const withTasks = makePorts({});
  withTasks.tasksByWorktree.push({ taskId: "sess_t", workspacePath: PROJECT, title: "t", archived: false });
  const r1 = await createManagedWorktreeService(withTasks.ports).removeWorktree({ projectId: "p1", path: WT, force: true });
  assert.ok(!r1.ok && r1.error.detail === "tasks");

  const resident = makePorts({ releaseSessionsUnder: async () => ({ released: ["sess_live"], busy: [] }) });
  const r2 = await createManagedWorktreeService(resident.ports).removeWorktree({ projectId: "p1", path: WT, force: true });
  assert.ok(!r2.ok && r2.error.detail === "tasks");
});

test("dismissCreation：失败记录放弃 → 撤销预留 + 强制删除残留 + settlement 交还草稿", async () => {
  const removedPaths: string[] = [];
  const { ports, released } = makePorts({
    sendCommand: async () => ({ status: "failed", reasonCode: "fault.test" }) as unknown as CommandAck,
    git: {
      remove: async (request) => {
        removedPaths.push(request.path);
        return { ok: true };
      },
    },
  });
  const service = createManagedWorktreeService(ports);
  const settlements: Array<{ outcome: string; promptText?: string | null }> = [];
  service.onDidSettleCreation((event) => settlements.push(event as { outcome: string }));
  const started = await service.startNewTask({
    workspacePath: PROJECT,
    projectId: "p1",
    ref: null,
    envelope: createSessionEnvelope("cmd-dismiss",),
  });
  assert.ok(started.ok);
  await new Promise((resolve) => setTimeout(resolve, 20));
  const creations = await service.listCreations();
  assert.equal(creations.length, 1);
  assert.equal(creations[0]!.phase, "failed");
  await service.dismissCreation({ creationId: started.creationId });
  // resolvePreviousAttempt 确认未执行时撤销一次预留并换新 ID；discardWorktree 再撤销新 ID 的预留。
  // 两次都作用于本创建记录，不触碰其他任务（上游 §3.5 顺序）。
  assert.equal(released.length, 2);
  assert.deepEqual(removedPaths, [WT]);
  assert.equal(settlements.length, 1);
  assert.equal(settlements[0]!.outcome, "dismissed");
  assert.equal(settlements[0]!.promptText, "hello");
  assert.deepEqual(await service.listCreations(), []);
});