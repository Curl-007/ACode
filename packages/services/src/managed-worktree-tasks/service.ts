// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename; core/recovery 拆叶（400 行门）；命令发送不带 projectId
// （ACode sendConversationCommandV4 无该字段，项目归属由任务行预留承载）。
// Spec: apps/acode-cli/specs/managed-worktree-port.md.
// 受管 worktree 的编排公开面。本服务是 worktree 生命周期的唯一执行者；git 操作、任务行、
// 会话命令、终端查询都经注入端口完成。创建记录只在内存中；renderer 只订阅，不推算。
import { randomUUID } from "node:crypto";
import { isPathInside, isSamePath } from "@acode/shared/managed-worktree";
import type { ManagedWorktreeServicePorts } from "#src/managed-worktree-tasks/ports.js";
import { errorOf } from "#src/managed-worktree-tasks/removal.js";
import {
  REJECTED_ACTION_ERRORS,
  SESSION_ID_PREFIX,
} from "./creation-state.js";
import { createManagedWorktreeCore } from "./creation-actions.js";
import { createCreationContext } from "./creation-context.js";
import type {
  IManagedWorktreeService,
  ManagedWorktreeGroup,
} from "./contract.js";

export function createManagedWorktreeService(
  ports: ManagedWorktreeServicePorts,
): IManagedWorktreeService {
  const ctx = createCreationContext(ports);
  const core = createManagedWorktreeCore(ctx);
  const {
    creations,
    snapshot,
    fail,
    settle,
    settleStarted,
    requireProject,
    requireState,
    assertFailed,
    supports,
    removal,
    changeEmitter,
    settleEmitter,
  } = ctx;
  const {
    run,
    sendLocal,
    resolvePreviousAttempt,
    discardWorktree,
    startNewTaskNow,
    forkToWorktreeNow,
    startOnce,
  } = core;

  return {
    startNewTask: (params) => startOnce(params.envelope.commandId, () => startNewTaskNow(params)),

    forkToWorktree: (params) =>
      startOnce(params.envelope.commandId, () => forkToWorktreeNow(params)),

    async retryCreation({ creationId }) {
      const state = requireState(creationId);
      assertFailed(state);
      // 重发前确认上一次命令：已执行则直接打开，确认未执行则换新命令 ID。
      state.running = true;
      try {
        if (await resolvePreviousAttempt(state)) return;
      } finally {
        state.running = false;
      }
      // 项目主目录模式下重试的是主目录发送，不再创建 worktree。
      if (!state.localMode) {
        await run(state);
        return;
      }
      state.running = true;
      try {
        await sendLocal(state);
      } catch (error) {
        fail(
          state,
          errorOf("session-failed", error instanceof Error ? error.message : String(error)),
        );
      } finally {
        state.running = false;
      }
    },

    async continueWithoutWorktree({ creationId }) {
      const state = requireState(creationId);
      assertFailed(state);
      if (state.record.kind !== "new-task") throw new Error("worktree.invalid-command");
      state.running = true;
      try {
        // 会话其实已创建时不能再发一次首条消息。
        if (await resolvePreviousAttempt(state)) return;
        if (!(await discardWorktree(state))) {
          settleStarted(state, state.sessionId);
          return;
        }
        // 切换为项目主目录模式：换新的会话 ID（旧 ID 的预留指向 worktree cwd）与命令 ID。
        if (!state.localMode) {
          state.localMode = true;
          state.sessionId = `${SESSION_ID_PREFIX}${randomUUID()}`;
          state.commandId = randomUUID();
        }
        await sendLocal(state);
      } catch (error) {
        // 操作被拒绝（无法确认、worktree 正在使用、卸载会话失败）不是启动失败：
        // 原样抛给调用方按各自原因提示，记录保持原来的失败状态。
        if (error instanceof Error && REJECTED_ACTION_ERRORS.has(error.message)) throw error;
        fail(
          state,
          errorOf("session-failed", error instanceof Error ? error.message : String(error)),
        );
      } finally {
        state.running = false;
      }
    },

    async dismissCreation({ creationId }) {
      const state = requireState(creationId);
      assertFailed(state);
      state.running = true;
      try {
        if (await resolvePreviousAttempt(state)) return;
        if (!(await discardWorktree(state))) {
          settleStarted(state, state.sessionId);
          return;
        }
      } finally {
        state.running = false;
      }
      settle(state, {
        creationId,
        outcome: "dismissed",
        workspacePath: state.record.workspacePath,
        promptText: state.record.promptText,
      });
    },

    async listCreations() {
      return ports.isLocalHost ? snapshot() : [];
    },

    onDidChangeCreations: changeEmitter.event,
    onDidSettleCreation: settleEmitter.event,

    async listWorktrees(params) {
      const project = await requireProject(params.projectId);
      const repository = await ports.repository();
      const groups = new Map<string, ManagedWorktreeGroup>();
      const owned = [...creations.values()]
        .map((state) => state.record.worktreePath)
        .filter((path): path is string => Boolean(path));
      // 项目可有多个 root 属于同一仓库；按源仓库去重，每个仓库只列一次。
      for (const root of project.roots) {
        const listed = await ports.git.list({ sourcePath: root.rootPath }).catch(() => null);
        if (!listed?.sourceRoot || groups.has(listed.sourceRoot)) continue;
        groups.set(listed.sourceRoot, {
          sourceRoot: listed.sourceRoot,
          worktrees: listed.worktrees.map((worktree) => ({
            ...worktree,
            creating: owned.some((path) => isSamePath(path, worktree.path)),
            tasks: repository
              .listTasksByWorktree({ worktreeRoot: worktree.path })
              .map(({ taskId, workspacePath, workspaceIdentity, title, archived }) => ({
                taskId,
                workspacePath,
                ...(workspaceIdentity ? { workspaceIdentity } : {}),
                title,
                archived,
              })),
          })),
        });
      }
      return { groups: [...groups.values()] };
    },

    removeWorktree: (params) => removal.removeWorktree(params),

    async pruneWorktrees(params) {
      const project = await requireProject(params.projectId);
      if (!project.roots.some((root) => isPathInside(params.sourceRoot, root.rootPath)))
        throw new Error("worktree.not-managed");
      await ports.git.prune({ sourcePath: params.sourceRoot });
    },

    async listStartRefs(params) {
      const project = await requireProject(params.projectId);
      const primary = project.roots.find((root) => root.isPrimary)?.rootPath;
      return primary ? await ports.git.listStartRefs({ sourcePath: primary }) : null;
    },

    async isWorktreeAvailable(params) {
      if (!ports.isLocalHost) return true;
      return (await ports.git.resolveManagedWorktree(params.worktreeRoot)) !== null;
    },

    async supportsWorktreeCwd(params) {
      return await supports(params);
    },
  };
}
