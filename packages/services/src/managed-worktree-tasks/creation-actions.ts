// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename; split leaf (400-line gate) — 启动入口（幂等登记 +
// 新建/fork 参数校验 + 创建记录初始化）；共享状态在 creation-context，执行流在
// creation-flow，失败恢复在 creation-recovery。
// Spec: apps/acode-cli/specs/managed-worktree-port.md.
import { randomUUID } from "node:crypto";
import { isSamePath } from "@acode/shared/managed-worktree";
import { errorOf } from "#src/managed-worktree-tasks/removal.js";
import type { CreationContext } from "./creation-context.js";
import { createCreationFlow } from "./creation-flow.js";
import { createCreationRecovery } from "./creation-recovery.js";
import { SESSION_ID_PREFIX, sessionIdOf, type CreationState } from "./creation-state.js";
import type {
  IManagedWorktreeService,
  StartManagedWorktreeCreationResult,
} from "./contract.js";

export function createManagedWorktreeCore(ctx: CreationContext) {
  const { ports, creations, now } = ctx;
  const flow = createCreationFlow(ctx);
  const recovery = createCreationRecovery(ctx);
  const { run, sendLocal } = flow;
  const { discardWorktree, resolvePreviousAttempt } = recovery;

  function findByCommand(commandId: string): CreationState | undefined {
    return [...creations.values()].find((state) => state.envelope.commandId === commandId);
  }

  function begin(state: CreationState): StartManagedWorktreeCreationResult {
    creations.set(state.record.id, state);
    ctx.publish();
    void run(state);
    return { ok: true, creationId: state.record.id };
  }

  /** 同一 commandId 只启动一次创建：在第一次 await 之前同步登记，并发重放复用同一结果。 */
  const pendingStarts = new Map<string, Promise<StartManagedWorktreeCreationResult>>();
  function startOnce(
    commandId: string,
    start: () => Promise<StartManagedWorktreeCreationResult>,
  ): Promise<StartManagedWorktreeCreationResult> {
    const existing = findByCommand(commandId);
    if (existing) return Promise.resolve({ ok: true, creationId: existing.record.id });
    const pending = pendingStarts.get(commandId);
    if (pending) return pending;
    const started = start().finally(() => pendingStarts.delete(commandId));
    pendingStarts.set(commandId, started);
    return started;
  }

  async function startNewTaskNow(
    params: Parameters<IManagedWorktreeService["startNewTask"]>[0],
  ): Promise<StartManagedWorktreeCreationResult> {
    if (params.workspaceIdentity?.trim()) return { ok: false, error: errorOf("local-only") };
    const { envelope } = params;
    const payload = envelope.payload as { firstInput?: { text?: unknown } } | null;
    if (envelope.type !== "createSession" || !payload?.firstInput)
      throw new Error("worktree.invalid-command");
    const project = await ctx.requireProject(params.projectId);
    // worktree 只从项目主目录检出；其他目录说明草稿与项目不一致。
    const primary = project.roots.find((root) => root.isPrimary)?.rootPath;
    if (!primary || !isSamePath(primary, params.workspacePath))
      throw new Error("worktree.not-primary-root");
    if (!(await ctx.supports(params))) return { ok: false, error: errorOf("unsupported-agent") };
    return begin({
      record: {
        id: randomUUID(),
        kind: "new-task",
        projectId: params.projectId,
        workspacePath: params.workspacePath,
        phase: "creating",
        ref: params.ref,
        worktreePath: null,
        output: "",
        error: null,
        promptText: typeof payload.firstInput.text === "string" ? payload.firstInput.text : "",
        parentSessionId: null,
        createdAt: now(),
      },
      envelope,
      sourcePath: params.workspacePath,
      created: null,
      sessionId: sessionIdOf(envelope) ?? `${SESSION_ID_PREFIX}${randomUUID()}`,
      sentCommand: null,
      commandId: envelope.commandId,
      localMode: false,
      running: false,
    });
  }

  async function forkToWorktreeNow(
    params: Parameters<IManagedWorktreeService["forkToWorktree"]>[0],
  ): Promise<StartManagedWorktreeCreationResult> {
    if (!ports.isLocalHost || params.workspaceIdentity?.trim())
      return { ok: false, error: errorOf("local-only") };
    const { envelope } = params;
    if (envelope.type !== "forkAssistant" || !envelope.sessionId)
      throw new Error("worktree.invalid-command");
    if (!(await ctx.supports(params))) return { ok: false, error: errorOf("unsupported-agent") };
    // 父任务的 cwd 与项目取任务库（不信任 UI 传入）。
    const parent = (await ports.repository()).resolveSessionDirectories({
      workspacePath: params.workspacePath,
      taskId: envelope.sessionId,
    });
    if (!parent.projectId) throw new Error("worktree.requires-project");
    return begin({
      record: {
        id: randomUUID(),
        kind: "fork",
        projectId: parent.projectId,
        workspacePath: params.workspacePath,
        phase: "creating",
        ref: null,
        worktreePath: null,
        output: "",
        error: null,
        promptText: null,
        parentSessionId: envelope.sessionId,
        createdAt: now(),
      },
      envelope,
      // worktree 从父任务 cwd 检出（父任务本身可能在另一个 worktree 中）。
      sourcePath: parent.cwd ?? parent.workspacePath,
      created: null,
      sessionId: `${SESSION_ID_PREFIX}${randomUUID()}`,
      sentCommand: null,
      commandId: envelope.commandId,
      localMode: false,
      running: false,
    });
  }

  return {
    run,
    sendLocal,
    resolvePreviousAttempt,
    discardWorktree,
    startNewTaskNow,
    forkToWorktreeNow,
    startOnce,
  };
}

export type ManagedWorktreeCore = ReturnType<typeof createManagedWorktreeCore>;