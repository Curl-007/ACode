// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename; split leaf (400-line gate) — 失败恢复路径
// （卸载残留会话 / 放弃 worktree / 上一次命令裁决）集中在这里。
// Spec: apps/acode-cli/specs/managed-worktree-port.md §1.7。
import { randomUUID } from "node:crypto";
import { COMMAND_QUERY_UNAVAILABLE_REASON } from "@acode/shared/acode-protocol-v4";
import { createServiceLogger } from "#src/logger/serviceLogger.js";
import type { ManagedWorktreeServicePorts } from "#src/managed-worktree-tasks/ports.js";
import type { CreationContext } from "./creation-context.js";
import {
  COMMAND_UNCONFIRMED_ERROR,
  SESSION_CLOSE_FAILED_ERROR,
  SESSION_ID_PREFIX,
  WORKTREE_IN_USE_ERROR,
  isAccepted,
  startedSessionId,
  type CreationState,
} from "./creation-state.js";

const log = createServiceLogger("managed-worktree");

export function createCreationRecovery(ctx: CreationContext) {
  const { ports } = ctx;
  const releaseCliSessionsUnder = ctx.removal.releaseCliSessionsUnder;
  const settleStarted = ctx.settleStarted;

  /** 卸载这条创建记录的 worktree 中由失败的会话命令留下的驻留会话。 */
  async function unloadFailedSessionsIn(state: CreationState, worktreePath: string): Promise<void> {
    let cli: { released: string[]; busy: string[] };
    try {
      cli = await releaseCliSessionsUnder(
        state.record.projectId,
        [{ workspacePath: state.record.workspacePath }],
        worktreePath,
      );
    } catch (error) {
      log.warn(undefined, "卸载残留 worktree 中的会话失败", {
        creationId: state.record.id,
        error: String(error),
      });
      throw new Error(SESSION_CLOSE_FAILED_ERROR);
    }
    if (cli.busy.length > 0) throw new Error(WORKTREE_IN_USE_ERROR);
  }

  /**
   * 创建失败后残留的 worktree；它没有可见任务（只有尚无 CLI 事实的预留行），可以强制删除。
   * 预留行已有 CLI 事实时说明会话已存在：不删除 worktree，返回 false。
   */
  async function discardWorktree(state: CreationState): Promise<boolean> {
    // 先撤销预留，再删除目录：预留行带着 worktree_root 保留时，删除检查把它当作使用中的任务。
    const release = (await ports.repository()).releaseReservedTask({
      task: {
        workspacePath: state.record.workspacePath,
        ...(state.workspaceIdentity ? { workspaceIdentity: state.workspaceIdentity } : {}),
        taskId: state.sessionId,
      },
    });
    // 只有 kept（行已有 CLI 事实）说明会话已存在；absent（从未预留或已撤销）可以继续清理。
    if (release === "kept") return false;
    const path = state.created?.worktree.path ?? state.record.worktreePath;
    if (!path) return true;
    // 失败的 createSession 可能已在 CLI 中留下草稿会话。删除目录前先请 CLI 卸载驻留会话。
    await unloadFailedSessionsIn(state, path);
    const result = await ports.git.remove({ path, force: true });
    if (!result.ok && result.error.code !== "not-managed")
      log.warn(undefined, "清理残留 worktree 失败，保留给管理弹窗处理", {
        creationId: state.record.id,
        code: result.error.code,
      });
    state.created = null;
    state.record.worktreePath = null;
    return true;
  }

  /** 查询上一次会话命令的裁决；查询请求本身抛错统一为「无法确认」。 */
  async function queryPreviousCommand(
    target: Parameters<ManagedWorktreeServicePorts["agent"]["queryCommandResult"]>[0],
  ) {
    try {
      return await ports.agent.queryCommandResult(target);
    } catch (error) {
      log.warn(undefined, "查询会话命令结果失败", { error: String(error) });
      throw new Error(COMMAND_UNCONFIRMED_ERROR);
    }
  }

  /**
   * 放弃、「不使用 worktree」或重试之前，向 CLI 确认最后一次发出的会话命令是否已执行。
   * 「会话启动失败」可能只是结果未知（请求异常、连接中断），CLI 是唯一能回答的一方；不用超时推断。
   * 已执行 → settle 返回 true；无法确认 → 抛出；确认未成功 → 换新会话 ID 与命令 ID 返回 false。
   */
  async function resolvePreviousAttempt(state: CreationState): Promise<boolean> {
    const sent = state.sentCommand;
    if (!sent) return false;
    const result = await queryPreviousCommand({
      workspacePath: state.record.workspacePath,
      ...(state.workspaceIdentity ? { workspaceIdentity: state.workspaceIdentity } : {}),
      key: sent.key,
    });
    if (result !== "unknown" && isAccepted(result)) {
      settleStarted(state, startedSessionId(result, sent.sessionId));
      return true;
    }
    // CLI 读取命令记录失败时返回 failed + queryUnavailable，而不是抛错；
    // 无法确认时不做破坏性清理（可能删掉真实会话的 cwd）。
    if (result !== "unknown" && result.reasonCode === COMMAND_QUERY_UNAVAILABLE_REASON)
      throw new Error(COMMAND_UNCONFIRMED_ERROR);
    // 确认没有成功：换新的会话 ID 与命令 ID（CLI 的 createSession 先建记录再发首条消息，
    // 首条消息失败时记录不清理，沿用旧 ID 重发会报会话已存在）。
    const release = (await ports.repository()).releaseReservedTask({
      task: {
        workspacePath: state.record.workspacePath,
        ...(state.workspaceIdentity ? { workspaceIdentity: state.workspaceIdentity } : {}),
        taskId: state.sessionId,
      },
    });
    if (release === "kept") {
      settleStarted(state, state.sessionId);
      return true;
    }
    // 确认不是真实任务之后，worktree 模式再卸载失败留下的草稿（与 discardWorktree 同一顺序）。
    // 主目录中的会话不能按目录整体卸载，不处理。
    if (!state.localMode && state.created)
      await unloadFailedSessionsIn(state, state.created.worktree.path);
    state.sessionId = `${SESSION_ID_PREFIX}${randomUUID()}`;
    state.commandId = randomUUID();
    // 上一次命令已有结论，之后不再按它查询。
    state.sentCommand = null;
    return false;
  }

  return { unloadFailedSessionsIn, discardWorktree, resolvePreviousAttempt };
}