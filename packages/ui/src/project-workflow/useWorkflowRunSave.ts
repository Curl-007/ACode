// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: 去掉 workflowRunSavedStore 与「交给模型提炼」分支，状态留在 hook 内；
// 「再次运行」改发父会话的 startSavedWorkflow 而不是新建会话（spec §4）。
//
// run 详情侧板的「保存 / 再次运行」控制器。
//
// 上游用 workflowRunSavedStore 做全局缓存（多张卡共享同一答案）。本仓首版没有同屏多卡的
// 场景——run 详情侧板同一时刻只开一个——因此状态留在 hook 内，落地后若真出现多卡再抽
// store。这一点写进 spec §4，不是遗漏。
//
// spec: packages/ui/specs/workflow-run-save.md
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  V4SavedWorkflowEntry,
  V4SavedWorkflowMeta,
  V4SavedWorkflowScope,
  V4WorkflowsForRunResult,
  V4WorkflowsSaveResult,
} from "@acode/shared/acode-protocol-v4";
import { createCommandEnvelope } from "@/v4/commandFactory.js";
import { useV4Conversation } from "@/v4/V4ConversationContext.js";
import { useWorkspaceServicesResolution } from "@/hooks/useWorkspaceServices.js";
import {
  mapSavedWorkflowLaunchError,
  type SavedWorkflowLaunchErrorReason,
} from "@/settings/saved-workflows/useSavedWorkflowLauncher.js";
import { logger } from "@/logger.js";
import { savedWorkflowEntryFromRunSave } from "./workflowRunSaveView.js";

export interface WorkflowRunSaveTarget {
  workspacePath: string;
  workspaceIdentity?: string;
  remoteSessionId?: string;
  /** run 所在的父会话：「再次运行」把启动卡发回这条会话，而不是另起一个空会话。 */
  parentSessionId: string;
  runId: string;
}

export interface WorkflowRunSaveController {
  /** 还没查回来是 undefined；查回来没有对应定义就是 null。 */
  state: V4WorkflowsForRunResult | null | undefined;
  entry: V4SavedWorkflowEntry | undefined;
  /** 这次 run 跑过的实参，给「再次运行」预填。 */
  runArgs: Record<string, unknown> | undefined;
  saving: boolean;
  saveError: string | null;
  save: (input: {
    name: string;
    meta: V4SavedWorkflowMeta;
    scope: V4SavedWorkflowScope;
    overwrite?: boolean;
  }) => Promise<V4WorkflowsSaveResult>;
  launching: boolean;
  launchError: SavedWorkflowLaunchErrorReason | null;
  /** 「再次运行」：按 entry 启动，实参用这次 run 跑过的那份。 */
  launch: () => Promise<void>;
}

export function useWorkflowRunSave(target: WorkflowRunSaveTarget): WorkflowRunSaveController {
  const { workspacePath, workspaceIdentity, remoteSessionId, parentSessionId, runId } = target;
  const resolution = useWorkspaceServicesResolution(
    workspacePath,
    remoteSessionId ?? null,
    workspaceIdentity,
  );
  const { rpcReady, services } = resolution;
  const agentService = services.acodeAgentService;
  const { sendCommand } = useV4Conversation();

  const workspace = useMemo(
    () => ({
      workspacePath,
      ...(workspaceIdentity ? { workspaceIdentity } : {}),
      ...(resolution.remoteSessionId ? { remoteSessionId: resolution.remoteSessionId } : {}),
    }),
    [workspacePath, workspaceIdentity, resolution.remoteSessionId],
  );

  const [state, setState] = useState<V4WorkflowsForRunResult | null | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  // 卸载后不再写状态：旧请求可能还在飞。
  const alive = useRef(true);
  // 同一个组件实例会随 tab 切换复用：写回前必须确认「答的还是当前这条 run」。
  const currentRunId = useRef(runId);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    currentRunId.current = runId;
  }, [runId]);

  useEffect(() => {
    // 远端未连接不发查询；切换 run 时先清空，避免上一张卡的答案落到这一张。
    setState(undefined);
    if (!rpcReady) return;
    let cancelled = false;
    void agentService.findSavedWorkflowForRun({ ...workspace, runId }).then(
      (next) => {
        if (!cancelled && alive.current) setState(next);
      },
      (error: unknown) => {
        // 查不到不算错误：卡面按「未保存」渲染，保存仍是可用动作。
        logger.warn("[workflow-run-save] 查询 run 对应的已保存工作流失败", {
          runId,
          error: error instanceof Error ? error.message : String(error),
        });
        if (!cancelled && alive.current) setState(null);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [agentService, workspace, rpcReady, runId]);

  const save = useCallback(
    async (input: {
      name: string;
      meta: V4SavedWorkflowMeta;
      scope: V4SavedWorkflowScope;
      overwrite?: boolean;
    }) => {
      setSaving(true);
      setSaveError(null);
      try {
        const result = await agentService.saveSavedWorkflowFromRun({
          ...workspace,
          runId,
          name: input.name,
          meta: input.meta,
          scope: input.scope,
          ...(input.overwrite === undefined ? {} : { overwrite: input.overwrite }),
        });
        if (result.ok && alive.current && currentRunId.current === runId) {
          // 刚写成的那一份立刻摆上去（卡面翻成「已保存 / 再次运行」）。
          setState((previous) => ({
            ...previous,
            entry: savedWorkflowEntryFromRunSave(result, input.meta),
            match: "candidate",
          }));
        } else if (!result.ok && currentRunId.current === runId) {
          setSaveError(result.reason);
        }
        return result;
      } catch (error: unknown) {
        // 传输层失败不在结果的闭集里：按通用错误展示，弹层留在原处。
        logger.warn("[workflow-run-save] 保存请求抛错", {
          runId,
          error: error instanceof Error ? error.message : String(error),
        });
        if (alive.current && currentRunId.current === runId) setSaveError("generic");
        throw error;
      } finally {
        if (alive.current) setSaving(false);
      }
    },
    [agentService, workspace, runId],
  );

  const entry = state?.entry;
  const runArgs = state?.runArgs;
  const [launching, setLaunching] = useState(false);
  const [launchError, setLaunchError] = useState<SavedWorkflowLaunchErrorReason | null>(null);
  const launch = useCallback(async () => {
    if (!entry) return;
    setLaunching(true);
    setLaunchError(null);
    try {
      // 与中枢「运行」同一条命令（startSavedWorkflow），但发进**这条 run 所在的会话**：
      // 用户要的是「再跑一遍」，启动卡就该出现在眼前的对话里。会话正忙会被拒
      // （session_busy），由下面同一套词表回显，不再另造路径。
      const ack = await sendCommand(
        createCommandEnvelope({
          type: "startSavedWorkflow",
          payload: {
            name: entry.name,
            scope: entry.scope,
            ...(runArgs && Object.keys(runArgs).length > 0 ? { args: runArgs } : {}),
          },
          sessionId: parentSessionId,
        }),
      );
      if (ack.status !== "accepted" && ack.status !== "noop") {
        const mapped = mapSavedWorkflowLaunchError(ack);
        if (currentRunId.current === runId) setLaunchError(mapped.reason);
        logger.warn("[workflow-run-save] 再次运行失败", {
          name: entry.name,
          reason: mapped.reason,
          code: mapped.code,
        });
      }
    } catch (error: unknown) {
      if (currentRunId.current === runId) setLaunchError("generic");
      logger.warn("[workflow-run-save] 再次运行抛错", {
        name: entry.name,
        error: error instanceof Error ? error.message : String(error),
      });
    } finally {
      if (alive.current) setLaunching(false);
    }
  }, [entry, parentSessionId, runArgs, runId, sendCommand]);

  return {
    state,
    entry,
    runArgs,
    saving,
    saveError,
    save,
    launching,
    launchError,
    launch,
  };
}
