// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode:
// - `zcodeTaskService` 语义的 Host 服务改为 ACode 的 `IProjectService`。
// - 去掉 `useZCodeStoreWithDefault(hideProjectDeviceNames)`：ACode 无该偏好，设备名始终显示。
// - 去掉 `setPendingSettingsSectionIntent("remoteDevices")` 的设备设置跳转
//   （ACode 设置页无 remoteDevices 分区）。
// - 恢复 worktree 入口（spec: packages/ui/specs/managed-worktrees-dialog.md）；入口是否出现
//   由调用方按「本机项目 + 本地桌面 + Host 提供服务」决定。
import { memo } from "react";
import { shallow } from "zustand/shallow";
import { FolderGit2, Plug } from "lucide-react";
import type {
  IProjectService,
  IRemoteProjectService,
  ProjectRowAction,
  ProjectTask,
  ProjectTaskRef,
  VirtualProject,
} from "@/project-sidebar/contract.js";
import { buildRemoteHostWorkspaceIdentity } from "@/project-sidebar/contract.js";
import { ProjectNode } from "@/project-sidebar/ProjectNode.js";
import type { ProjectNodeProps } from "@/project-sidebar/ProjectNodeContent.js";
import { useConfirmDialog } from "@/hooks/useConfirmDialog.js";
import { useACodeIntl } from "@/i18n/IntlProvider.js";
import { toast } from "@/components/ui/toast.js";
import { logger } from "@/logger.js";

export function runProjectAction(body: () => Promise<void>) {
  void body().catch((cause) => {
    logger.error("[project-sidebar] 操作失败", cause);
    toast(String(cause));
  });
}

type Props = Pick<
  ProjectNodeProps,
  | "project"
  | "remoteHost"
  | "deviceLabel"
  | "diagnostics"
  | "expanded"
  | "hasUnread"
  | "availability"
  | "tasks"
  | "onSelect"
  | "refresh"
> & {
  service?: IProjectService;
  remoteService?: IRemoteProjectService;
  onCreateTask(project: VirtualProject): void;
  onReconnectRemoteWorkspace(workspaceKey: string): Promise<void>;
  onExpandedChange(project: VirtualProject, expanded: boolean): void;
  onEdit(value: { project: VirtualProject }): void;
  onViewFiles(project: VirtualProject, rootPath: string): Promise<void>;
  remoteActions(project: VirtualProject): ProjectRowAction[];
  /** 缺省表示不显示「受管 worktree」入口（非桌面 / 远端项目 / Host 不提供服务）。 */
  onOpenWorktrees?(project: VirtualProject): void;
};

// Bug 根因：任务活动每秒更新目录，父组件随之重建所有项目的菜单与回调，穿透内容层 memo。
// 按项目隔离装配；数组只比较元素与顺序，其余属性完整比较，真实状态和回调变化仍需更新。
export const ProjectSidebarNode = memo(
  function ProjectSidebarNode({
    project,
    remoteHost,
    service,
    remoteService,
    onCreateTask,
    onReconnectRemoteWorkspace,
    onExpandedChange,
    onEdit,
    onViewFiles,
    remoteActions,
    onOpenWorktrees,
    ...display
  }: Props) {
    const { intl } = useACodeIntl();
    const confirm = useConfirmDialog();
    const msg = (id: string) => intl.formatMessage({ id: `project.${id}` });
    const { refresh, availability } = display;
    return (
      <ProjectNode
        {...display}
        project={project}
        remoteHost={remoteHost}
        additionalActions={[
          ...remoteActions(project),
          // worktree 只由本机 Host 管理；远程项目与手机远控不显示入口。
          ...(onOpenWorktrees && !remoteHost && project.hostId === "local"
            ? [
                {
                  id: "worktrees",
                  label: msg("worktrees"),
                  icon: FolderGit2,
                  run: () => onOpenWorktrees(project),
                },
              ]
            : []),
          ...(remoteHost && remoteHost.connectionStatus !== "online"
            ? [
                {
                  id: "connect",
                  label: msg("connect"),
                  icon: Plug,
                  run: () =>
                    runProjectAction(async () => {
                      // 远端连接仍经现有意图分派，保留缺凭据、安装和升级流程。
                      if (project.roots[0]) {
                        await onReconnectRemoteWorkspace(
                          buildRemoteHostWorkspaceIdentity(
                            project.hostId,
                            project.roots[0].rootPath,
                          ),
                        );
                      } else if (remoteService) {
                        await remoteService.connectHost(project.hostId);
                      }
                      await refresh();
                    }),
                },
              ]
            : []),
        ]}
        onExpandedChange={(expanded) => onExpandedChange(project, expanded)}
        onRemoveEntry={() =>
          runProjectAction(async () => {
            const entryId = availability?.entryId;
            if (!entryId || !remoteService) throw new Error("remote-project.entry-not-found");
            await remoteService.removeEntry(entryId);
            await refresh();
          })
        }
        onCreate={() => onCreateTask(project)}
        onEdit={() => onEdit({ project })}
        onViewFiles={(rootPath) => runProjectAction(() => onViewFiles(project, rootPath))}
        onDelete={() =>
          runProjectAction(async () => {
            await service!.deleteProject(project.id, project.hostId);
            await refresh();
          })
        }
        onPin={() =>
          runProjectAction(async () => {
            await service!.saveProject({
              id: project.id,
              hostId: project.hostId,
              pinned: !project.pinned,
            });
            await refresh();
          })
        }
        onMove={(task: ProjectTaskRef) =>
          runProjectAction(async () => {
            if (!service) return;
            try {
              await service.moveTask({ task, projectId: project.id, hostId: project.hostId });
            } catch (cause) {
              if (
                project.hostId !== "local" ||
                !String(cause).includes("project.root-confirmation-required")
              )
                throw cause;
              if (!(await confirm({ title: msg("addFolder"), description: task.workspacePath })))
                return;
              await service.moveTask({
                task,
                projectId: project.id,
                hostId: project.hostId,
                addMissingRoot: true,
              });
            }
            await refresh();
          })
        }
      />
    );
  },
  (previous, next) => {
    const { tasks: previousTasks, ...previousProps } = previous;
    const { tasks: nextTasks, ...nextProps } = next;
    return shallow(previousProps, nextProps) && shallow(previousTasks, nextTasks);
  },
);

export type { ProjectTask };
