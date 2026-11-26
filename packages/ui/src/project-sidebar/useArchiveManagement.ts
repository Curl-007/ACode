// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: 删除链路换成既有 deleteArchivedTasks（上游的 sessionDeletionPreview
// 预览面本仓不存在）；unarchive 走既有 mutateProjectTask。语义差异见
// packages/ui/specs/settings-archives.md §2「与上游的关键差异：删除链路」。
import { useEffect, useRef, useState } from "react";
import { useProjectDirectory } from "@/project-sidebar/ProjectDirectoryProvider.js";
import { mutateProjectTask } from "@/project-sidebar/task-mutation.js";
import { archiveTaskKey } from "@/project-sidebar/archive-view.js";
import { remoteHostLabel } from "@/project-sidebar/remoteHostLabel.js";
import { useBaseWorkspaceServices } from "@/hooks/useWorkspaceServices.js";
import { useConfirmDialog } from "@/hooks/useConfirmDialog.js";
import { useACodeIntl } from "@/i18n/IntlProvider.js";
import type { ProjectTask } from "@/project-sidebar/contract.js";
import { logger } from "@/logger.js";

export type ArchiveOperation = "unarchive" | "delete";

export interface ArchiveOperationResult {
  succeeded: number;
  failed: number;
  skipped: number;
  details: string[];
}

/** 已确认批次被外部改写时的拒因（与上游 reason.* 词表同名）。 */
export type ArchiveSkipReason = "not-archived" | "unavailable";

/** 确认弹窗里最多逐条列出多少个任务名；其余折成一句「另有 N 项」。 */
const CONFIRM_LIST_LIMIT = 20;

/**
 * 归档管理的数据编排。读走 ProjectDirectory（与侧栏同一份事实），写只走两条既有命令：
 * 取消归档 = `mutateProjectTask`，永久删除 = `deleteArchivedTasks`。
 *
 * 写命令的服务来自 `useBaseWorkspaceServices()`（与 `useProjectTaskActions` 同一来源）——
 * `directory.service` 是 projectService，不是 taskService，不能拿来调任务命令。
 */
export function useArchiveManagement() {
  const directory = useProjectDirectory();
  const { acodeTaskService: service, windowControllerService: controller } =
    useBaseWorkspaceServices();
  const confirm = useConfirmDialog();
  const { intl } = useACodeIntl();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ArchiveOperationResult | null>(null);
  const activeOperation = useRef<AbortController | null>(null);

  useEffect(
    () => () => {
      activeOperation.current?.abort();
      activeOperation.current = null;
    },
    [],
  );

  // 确认期间的目录快照：run 在 await 之后还要判「是否仍归档」，必须读最新的一份。
  const latest = useRef(directory);
  latest.current = directory;

  const run = async (tasks: ProjectTask[], operation: ArchiveOperation) => {
    if (activeOperation.current || !tasks.length) return;
    // 冻结确认时的身份集合：搜索变化、新归档与重复点击都不能扩充已确认的批次。
    const candidates = [
      ...new Map(tasks.filter((t) => t.archived).map((t) => [archiveTaskKey(t), t])).values(),
    ];
    if (!candidates.length) return;

    const operationLifetime = new AbortController();
    activeOperation.current = operationLifetime;
    setBusy(true);
    setResult(null);

    const msg = (id: string) => intl.formatMessage({ id: `archives.${id}` });
    const label = (task: ProjectTask) => {
      const project =
        latest.current.tree.projects.find((project) => project.id === task.projectId)?.name ??
        msg("unclassified");
      const host = latest.current.directory.hosts.find((host) => host.id === task.hostId);
      return `${task.title} · ${project} · ${host ? remoteHostLabel(host) : msg("localDevice")} · ${task.workspacePath}`;
    };
    const counts: ArchiveOperationResult = { succeeded: 0, failed: 0, skipped: 0, details: [] };

    try {
      if (operation === "delete") {
        // 本仓没有删除预览链路（spec §2），确认弹窗报数量 + 前 N 条名称 + 一条说明。
        const approved = await confirm(
          {
            title: intl.formatMessage({ id: "archives.deleteTitle" }, { count: candidates.length }),
            description: [
              msg("deleteDescription"),
              ...candidates.slice(0, CONFIRM_LIST_LIMIT).map((task) => `• ${label(task)}`),
              ...(candidates.length > CONFIRM_LIST_LIMIT
                ? [
                    intl.formatMessage(
                      { id: "archives.moreItems" },
                      { count: candidates.length - CONFIRM_LIST_LIMIT },
                    ),
                  ]
                : []),
            ].join("\n\n"),
            confirmLabel: intl.formatMessage(
              { id: "archives.deleteCount" },
              { count: candidates.length },
            ),
            confirmVariant: "destructive",
          },
          operationLifetime.signal,
        );
        if (!approved) return;
      }

      // 按 workspace 归组：同一 Host 一次 RPC，逐项事务在服务层完成。
      const byWorkspace = new Map<string, ProjectTask[]>();
      for (const task of candidates) {
        const key = JSON.stringify([
          task.hostId,
          task.workspaceIdentity?.trim() || task.workspacePath,
        ]);
        const bucket = byWorkspace.get(key) ?? [];
        bucket.push(task);
        byWorkspace.set(key, bucket);
      }

      for (const bucket of byWorkspace.values()) {
        if (operationLifetime.signal.aborted) return;
        // 每项都重查归档态：确认期间可能已被别处取消归档。
        const stillArchived: ProjectTask[] = [];
        for (const task of bucket) {
          if (
            latest.current.tree.tasks.some(
              (t) => archiveTaskKey(t) === archiveTaskKey(task) && t.archived,
            )
          ) {
            stillArchived.push(task);
          } else {
            counts.skipped++;
            counts.details.push(`${label(task)} — ${msg("reason.not-archived")}`);
          }
        }
        if (!stillArchived.length) continue;

        if (operation === "unarchive") {
          for (const task of stillArchived) {
            try {
              await mutateProjectTask({ service, controller }, task, {
                kind: "archive",
                archived: false,
              });
              counts.succeeded++;
            } catch (error) {
              counts.failed++;
              counts.details.push(`${label(task)} — ${msg("incomplete")}`);
              logger.error("[archive-management] 取消归档失败", {
                taskId: task.taskId,
                workspaceIdentity: task.workspaceIdentity,
                error,
              });
            }
          }
          continue;
        }

        // delete：一次 RPC 交整批，服务层逐项事务并回三段 id 列表。
        const first = stillArchived[0]!;
        try {
          const batch = await service.deleteArchivedTasks({
            workspacePath: first.workspacePath,
            ...(first.workspaceIdentity ? { workspaceIdentity: first.workspaceIdentity } : {}),
            taskIds: stillArchived.map((task) => task.taskId),
          });
          const deleted = new Set(batch.deletedTaskIds);
          const skippedIds = new Set(batch.skippedTaskIds);
          for (const task of stillArchived) {
            if (deleted.has(task.taskId)) {
              counts.succeeded++;
              counts.details.push(
                intl.formatMessage(
                  { id: "archives.deletedResult" },
                  { title: task.title, count: 0 },
                ),
              );
            } else if (skippedIds.has(task.taskId)) {
              counts.skipped++;
              counts.details.push(`${label(task)} — ${msg("reason.not-archived")}`);
            } else {
              counts.failed++;
              counts.details.push(`${label(task)} — ${msg("incomplete")}`);
            }
          }
        } catch (error) {
          counts.failed += stillArchived.length;
          counts.details.push(
            ...stillArchived.map((task) => `${label(task)} — ${msg("incomplete")}`),
          );
          logger.error("[archive-management] 批量删除失败", {
            workspaceIdentity: first.workspaceIdentity,
            count: stillArchived.length,
            error,
          });
        }
      }

      await latest.current
        .refresh()
        .catch((error) => logger.warn("[archive-management] 刷新失败", { error }));
      setResult(counts);
    } finally {
      if (activeOperation.current === operationLifetime) {
        activeOperation.current = null;
        setBusy(false);
      }
    }
  };

  return { ...directory, busy, result, run };
}
