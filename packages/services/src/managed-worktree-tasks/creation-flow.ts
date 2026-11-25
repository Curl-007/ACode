// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename; split leaf (400-line gate)；命令发送不带 projectId
// （ACode sendConversationCommandV4 无该字段，项目归属由任务行预留承载）。
// Spec: apps/acode-cli/specs/managed-worktree-port.md §4。
// 创建执行流：git create → 任务行预留 → 盖章命令发送 → settle；主目录降级发送同在此。
import type { CommandEnvelope } from "@acode/shared/acode-protocol-v4";
import { errorOf } from "#src/managed-worktree-tasks/removal.js";
import type { CreationContext } from "./creation-context.js";
import { isAccepted, startedSessionId, type CreationState } from "./creation-state.js";

export function createCreationFlow(ctx: CreationContext) {
  const { ports } = ctx;

  /** 在项目主目录发送首条消息（「不使用 worktree」与它之后的重试）。 */
  async function sendLocal(state: CreationState): Promise<void> {
    const commandId = state.commandId;
    state.record.phase = "starting-session";
    state.record.error = null;
    ctx.publish();
    state.sentCommand = { key: { sessionId: null, commandId }, sessionId: state.sessionId };
    const ack = await ports.agent.sendCommand({
      workspacePath: state.record.workspacePath,
      envelope: {
        ...state.envelope,
        commandId,
        payload: {
          ...(state.envelope.payload as Record<string, unknown>),
          sessionId: state.sessionId,
        },
      },
    });
    if (!isAccepted(ack)) {
      ctx.fail(state, errorOf("session-failed", ack.reasonCode ?? ack.status));
      return;
    }
    ctx.settleStarted(state, startedSessionId(ack, state.sessionId));
  }

  async function createWorktree(state: CreationState): Promise<boolean> {
    const created = await ports.git.create(
      {
        sourcePath: state.sourcePath,
        ...(state.record.ref ? { startRef: state.record.ref } : {}),
        // fork 的新 worktree 是父任务 cwd 当前状态的副本，带入未提交改动。
        ...(state.record.kind === "fork" ? { carryChanges: true } : {}),
      },
      {
        onOutput: (text) => ctx.appendOutput(state, text),
        onPathAllocated: (path) => {
          state.record.worktreePath = path;
          ctx.publish();
        },
      },
    );
    if (!created.ok) {
      state.record.worktreePath = null;
      ctx.fail(state, created.error);
      return false;
    }
    state.created = created;
    state.record.worktreePath = created.worktree.path;
    return true;
  }

  async function startSession(state: CreationState): Promise<void> {
    const created = state.created!;
    state.record.phase = "starting-session";
    state.record.error = null;
    ctx.publish();
    const repository = await ports.repository();
    const worktreeCreation = {
      path: created.worktree.path,
      sha: created.worktree.head ?? "",
      ref: state.record.ref,
      output: state.record.output,
    };
    // 先于 CLI 写入任务行：workspace = 项目，cwd 与 worktree 根只在这里写一次。
    repository.reserveCreatedTask({
      task: {
        workspacePath: state.record.workspacePath,
        ...(state.workspaceIdentity ? { workspaceIdentity: state.workspaceIdentity } : {}),
        taskId: state.sessionId,
      },
      projectId: state.record.projectId,
      cwd: created.cwd,
      worktreeRoot: created.worktree.path,
      additionalDirectories: await ctx.explicitDirectories(state.record.projectId, {
        sourceRoot: created.worktree.sourceRoot,
        worktreeRoot: created.worktree.path,
        cwd: created.cwd,
      }),
    });
    const payload = state.envelope.payload as Record<string, unknown>;
    const envelope: CommandEnvelope =
      state.record.kind === "new-task"
        ? {
            ...state.envelope,
            commandId: state.commandId,
            payload: { ...payload, sessionId: state.sessionId, cwd: created.cwd, worktreeCreation },
          }
        : {
            ...state.envelope,
            commandId: state.commandId,
            payload: {
              ...payload,
              targetCwd: { cwd: created.cwd, childSessionId: state.sessionId, worktreeCreation },
            },
          };
    state.sentCommand = {
      key: {
        sessionId: state.record.kind === "new-task" ? null : (state.envelope.sessionId ?? null),
        commandId: envelope.commandId,
      },
      sessionId: state.sessionId,
    };
    const ack = await ports.agent.sendCommand({
      workspacePath: state.record.workspacePath,
      ...(state.workspaceIdentity ? { workspaceIdentity: state.workspaceIdentity } : {}),
      envelope,
    });
    if (!isAccepted(ack)) {
      // worktree 保留：重试只重做会话创建，重发前先向 CLI 确认这次命令的结果。
      ctx.fail(state, errorOf("session-failed", ack.reasonCode ?? ack.status));
      return;
    }
    ctx.settleStarted(state, startedSessionId(ack, state.sessionId));
  }

  async function run(state: CreationState): Promise<void> {
    if (state.running) return;
    state.running = true;
    try {
      if (!state.created) {
        state.record.phase = "creating";
        state.record.error = null;
        ctx.publish();
        if (!(await createWorktree(state))) return;
      }
      await startSession(state);
    } catch (error) {
      ctx.fail(
        state,
        errorOf("session-failed", error instanceof Error ? error.message : String(error)),
      );
    } finally {
      state.running = false;
    }
  }

  return { sendLocal, run };
}