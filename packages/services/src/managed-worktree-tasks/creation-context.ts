// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename; split leaf (400-line gate) — 创建记录的共享状态与
// 发布/失败/收口小工具集中在这里，actions/flow/recovery 三个叶经同一 context 协作。
// Spec: apps/acode-cli/specs/managed-worktree-port.md.
import { stat } from "node:fs/promises";
import { Emitter } from "@acode/rpc";
import {
  MANAGED_WORKTREE_OUTPUT_LIMIT,
  type ManagedWorktreeCreation,
  type ManagedWorktreeCreationSettlement,
  type ManagedWorktreeError,
} from "@acode/shared";
import { isSamePath, mapProjectRootsIntoWorktree } from "@acode/shared/managed-worktree";
import { createServiceLogger } from "#src/logger/serviceLogger.js";
import type { ManagedWorktreeServicePorts } from "#src/managed-worktree-tasks/ports.js";
import { createWorktreeRemoval } from "#src/managed-worktree-tasks/removal.js";
import type { ManagedWorktreeWorkspace } from "./contract.js";
import type { CreationState } from "./creation-state.js";

const log = createServiceLogger("managed-worktree");

export function createCreationContext(ports: ManagedWorktreeServicePorts) {
  const now = ports.now ?? Date.now;
  const creations = new Map<string, CreationState>();
  const changeEmitter = new Emitter<ManagedWorktreeCreation[]>();
  const settleEmitter = new Emitter<ManagedWorktreeCreationSettlement>();

  function snapshot(): ManagedWorktreeCreation[] {
    return [...creations.values()].map((state) => ({ ...state.record }));
  }

  function publish(): void {
    changeEmitter.fire(snapshot());
    ports.reportCreatingCount?.(
      [...creations.values()].filter((state) => state.record.phase !== "failed").length,
    );
  }

  function appendOutput(state: CreationState, text: string): void {
    const output = state.record.output + text;
    state.record.output =
      output.length > MANAGED_WORKTREE_OUTPUT_LIMIT
        ? output.slice(output.length - MANAGED_WORKTREE_OUTPUT_LIMIT)
        : output;
    publish();
  }

  function fail(state: CreationState, error: ManagedWorktreeError): void {
    state.record.phase = "failed";
    state.record.error = error;
    log.warn(undefined, "worktree 创建失败", {
      creationId: state.record.id,
      kind: state.record.kind,
      code: error.code,
      // detail 是结构化原因码或 git stderr 摘要，不含用户输入。
      detail: error.detail,
    });
    publish();
  }

  function settle(state: CreationState, settlement: ManagedWorktreeCreationSettlement): void {
    creations.delete(state.record.id);
    // 先发结束事件再推送列表：renderer 先切到真实会话，避免创建视图消失后闪出空草稿。
    settleEmitter.fire(settlement);
    publish();
    void ports.afterChange?.();
  }

  function settleStarted(state: CreationState, sessionId: string): void {
    log.info(undefined, "worktree 任务已启动", {
      creationId: state.record.id,
      kind: state.record.kind,
      sessionId,
    });
    settle(state, {
      creationId: state.record.id,
      outcome: "session-started",
      workspacePath: state.record.workspacePath,
      sessionId,
    });
  }

  function assertLocal(): void {
    if (!ports.isLocalHost) throw new Error("worktree.local-only");
  }

  async function requireProject(projectId: string) {
    assertLocal();
    const project = (await ports.repository())
      .readTree({ includeTasks: false })
      .projects.find((item) => item.id === projectId && !item.deleted);
    if (!project) throw new Error("project.not-found");
    return project;
  }

  /**
   * worktree 任务的附加目录：源仓库内的 root 映射到 worktree 中对应的路径，
   * 起点中不存在的目录不加入；worktree 任务不能拿到源仓库主 checkout 的写权限。
   */
  async function explicitDirectories(
    projectId: string,
    placement: { sourceRoot: string; worktreeRoot: string; cwd: string },
  ): Promise<string[]> {
    const project = await requireProject(projectId);
    const candidates = mapProjectRootsIntoWorktree(
      project.roots.map((root) => root.rootPath),
      placement,
    );
    const exists = await Promise.all(
      candidates.map((path) =>
        stat(path).then(
          (stats) => stats.isDirectory(),
          () => false,
        ),
      ),
    );
    return candidates.filter((_, index) => exists[index]);
  }

  const removal = createWorktreeRemoval({
    ports,
    requireProject,
    // 创建中的 worktree 由创建记录的「放弃」处理，不允许从管理弹窗删除。
    isCreatingAt: (worktreeRoot) =>
      [...creations.values()].some(
        (state) =>
          state.record.worktreePath !== null && isSamePath(state.record.worktreePath, worktreeRoot),
      ),
  });

  function requireState(creationId: string): CreationState {
    const state = creations.get(creationId);
    if (!state) throw new Error("worktree.creation-not-found");
    return state;
  }

  function assertFailed(state: CreationState): void {
    if (state.record.phase !== "failed" || state.running)
      throw new Error("worktree.creation-not-failed");
  }

  async function supports(target: ManagedWorktreeWorkspace): Promise<boolean> {
    if (!ports.isLocalHost || target.workspaceIdentity?.trim()) return false;
    return await ports.agent.supportsWorktreeCwd(target);
  }

  return {
    ports,
    now,
    creations,
    changeEmitter,
    settleEmitter,
    snapshot,
    publish,
    appendOutput,
    fail,
    settle,
    settleStarted,
    assertLocal,
    requireProject,
    explicitDirectories,
    removal,
    requireState,
    assertFailed,
    supports,
  };
}

export type CreationContext = ReturnType<typeof createCreationContext>;