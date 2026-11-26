// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: 上游是设置页「项目」分区（ProjectManagement + Row + view 三文件 ~900 行）；
// ACode 的 SettingsPage 已到 god-component 行数棘轮上限，项目批量管理改为项目分区菜单
// 打开的本机对话框，只保留三条真实动作：软删、恢复、清理已删项目数据。
// ACode 无设备全集/远端批量移除，只列本机项目。
import { useCallback, useEffect, useMemo, useState } from "react";
import { FolderX, LoaderCircle, RotateCcw, Trash2 } from "lucide-react";
import type { IProjectService, VirtualProject } from "@/project-sidebar/contract.js";
import { Button } from "@/components/ui/button.js";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog.js";
import { useConfirmDialog } from "@/hooks/useConfirmDialog.js";
import { useACodeIntl } from "@/i18n/IntlProvider.js";
import { toast } from "@/components/ui/toast.js";
import { logger } from "@/logger.js";
import { formatProjectError } from "@/project-sidebar/view.js";

function formatBytes(bytes: number): string {
  if (bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(value >= 10 || unit === 0 ? 0 : 1)} ${units[unit]}`;
}

export function ProjectManagementDialog({
  service,
  projects,
  refresh,
  onClose,
}: {
  service: IProjectService;
  projects: VirtualProject[];
  refresh(): Promise<void>;
  onClose(): void;
}) {
  const { intl } = useACodeIntl();
  const confirm = useConfirmDialog();
  const msg = (id: string) => intl.formatMessage({ id: `project.${id}` });
  const local = useMemo(() => projects.filter((project) => project.hostId === "local"), [projects]);
  const [sizes, setSizes] = useState<ReadonlyMap<string, number>>(new Map());
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const report = useCallback(
    (cause: unknown) => setError(formatProjectError(cause, intl.formatMessage)),
    [intl],
  );
  useEffect(() => {
    let active = true;
    void service
      .measureProjectData(local.map((project) => project.id))
      .then((result) => {
        if (!active) return;
        setSizes(new Map(result.projects.map((measure) => [measure.id, measure.sessionBytes])));
      })
      .catch((cause) => {
        // 体积只是辅助信息；不可用时列表照常可操作。
        logger.warn("[project-sidebar] 读取项目数据量失败", cause);
      });
    return () => {
      active = false;
    };
  }, [service, local]);
  const restore = useCallback(
    async (project: VirtualProject) => {
      setBusyId(project.id);
      setError(null);
      try {
        await service.restoreProject(project.id, project.hostId);
        await refresh();
      } catch (cause) {
        report(cause);
      } finally {
        setBusyId(null);
      }
    },
    [service, refresh, report],
  );
  const remove = useCallback(
    async (project: VirtualProject) => {
      const accepted = await confirm({
        title: msg("deleteConfirmTitle"),
        description: msg("deleteConfirmDescription"),
        confirmVariant: "destructive",
      });
      if (!accepted) return;
      setBusyId(project.id);
      setError(null);
      try {
        await service.deleteProject(project.id, project.hostId);
        await refresh();
      } catch (cause) {
        report(cause);
      } finally {
        setBusyId(null);
      }
    },
    [confirm, service, refresh, report, msg],
  );
  const purge = useCallback(
    async (project: VirtualProject) => {
      const accepted = await confirm({
        title: msg("purgeDataConfirmTitle"),
        description: msg("purgeDataConfirmDescription"),
        confirmVariant: "destructive",
      });
      if (!accepted) return;
      setBusyId(project.id);
      setError(null);
      try {
        const result = await service.deleteProjectData(project.id, project.hostId);
        if (result.runningSessions || result.referencedSessions || result.failed)
          toast(
            intl.formatMessage(
              { id: "project.purgeDataPartial" },
              {
                running: String(result.runningSessions),
                referenced: String(result.referencedSessions),
                failed: String(result.failed),
              },
            ),
          );
        await refresh();
      } catch (cause) {
        report(cause);
      } finally {
        setBusyId(null);
      }
    },
    [confirm, service, refresh, report, intl, msg],
  );
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-dvh overflow-y-auto sm:max-w-2xl">
        <DialogTitle className="pr-8 text-ui-lg font-semibold">{msg("manage")}</DialogTitle>
        <DialogDescription className="sr-only">{msg("manageDescription")}</DialogDescription>
        <ul className="grid min-w-0 gap-1.5" data-testid="project-management-list">
          {local.map((project) => {
            const busy = busyId === project.id;
            const size = sizes.get(project.id);
            return (
              <li
                key={project.id}
                data-testid="project-management-row"
                data-deleted={project.deleted ? "true" : "false"}
                className="flex min-w-0 items-center gap-2 rounded-md border border-border px-2 py-1.5"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-ui-base">{project.name}</span>
                  <span className="block truncate font-mono text-ui-sm text-foreground-subtle">
                    {project.roots.map((root) => root.rootPath).join(", ")}
                  </span>
                </span>
                {size !== undefined ? (
                  <span className="shrink-0 text-ui-sm text-foreground-subtle">
                    {formatBytes(size)}
                  </span>
                ) : null}
                <Button
                  variant="ghost"
                  size="icon-sm"
                  disabled={busy}
                  aria-label={project.deleted ? msg("restore") : msg("delete")}
                  data-testid="project-management-toggle"
                  onClick={() => void (project.deleted ? restore(project) : remove(project))}
                >
                  {busy ? (
                    <LoaderCircle className="size-3.5 animate-spin" />
                  ) : project.deleted ? (
                    <RotateCcw className="size-3.5" />
                  ) : (
                    <FolderX className="size-3.5" />
                  )}
                </Button>
                {project.deleted ? (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    disabled={busy}
                    className="text-destructive"
                    aria-label={msg("purgeData")}
                    data-testid="project-management-purge"
                    onClick={() => void purge(project)}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
        {error ? (
          <p role="alert" className="text-ui-sm text-destructive">
            {error}
          </p>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
