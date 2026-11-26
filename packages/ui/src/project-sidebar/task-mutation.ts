// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: 品牌归一（zcode→acode）。
//
// ACode 差异（apps/acode-cli/specs/project-sidebar-port.md §7）：
// - 去掉归档批删预检与永久删除：ACode 无 `previewArchivedTaskDeletion(s)` /
//   `permanentlyDeleteArchivedTask`，侧栏因此不提供批量永久删除入口。
// - 去掉 `readProjectTaskMeta`：它只服务于「手机远控正在查看」的自动已读，ACode 无该平台
//   能力；ACode 的 `IWindowControllerService` 也没有 `getTaskMeta`，回落 base 服务会在
//   远端任务上打到错误的 Host，因此不保留这条读取路径。
// - 地址不含 `sourceServerId`：ACode 的 `WindowHostTaskAddress` 只有
//   workspacePath / workspaceIdentity / remoteSessionId / taskId。
import type {
  IACodeTaskService,
  IWindowControllerService,
  WindowHostControllerMutation,
  WindowHostTaskAddress,
  ProjectTaskRef,
} from "@/project-sidebar/contract.js";

// ACode 的 `WindowHostControllerMutation` 没有 `rename`（上游有）。改名必须走 workspace
// 作用域的服务，本模块的 ports 是窗口 base 服务，对远端任务会写错 Host，因此不在此转发；
// 侧栏改名继续用 `WorkspaceSidebarItem` 等既有入口。
export type ProjectTaskMutation = Exclude<
  WindowHostControllerMutation,
  { kind: "open" | "resume" | "delete-archived" }
>;

export interface ProjectTaskPorts {
  service: IACodeTaskService;
  controller?: IWindowControllerService;
}

function taskAddress(task: ProjectTaskRef, remoteSessionId?: string | null): WindowHostTaskAddress {
  return {
    workspacePath: task.workspacePath,
    taskId: task.taskId,
    ...(task.workspaceIdentity ? { workspaceIdentity: task.workspaceIdentity } : {}),
    // 协议 schema 要求 remoteSessionId 必须与 workspaceIdentity 同时出现。
    ...(remoteSessionId && task.workspaceIdentity ? { remoteSessionId } : {}),
  };
}

/** 两个列表入口共用完整地址与命令路由；组织态和 CLI 事实仍各自只由原 owner 写入。 */
export async function mutateProjectTask(
  ports: ProjectTaskPorts,
  task: ProjectTaskRef,
  mutation: ProjectTaskMutation,
  remoteSessionId?: string | null,
) {
  const target = {
    taskId: task.taskId,
    workspacePath: task.workspacePath,
    ...(task.workspaceIdentity ? { workspaceIdentity: task.workspaceIdentity } : {}),
  };
  if (ports.controller)
    return ports.controller.mutateTask({
      address: taskAddress(task, remoteSessionId),
      mutation,
    });
  switch (mutation.kind) {
    case "archive":
      return mutation.archived
        ? ports.service.archiveTask(target)
        : ports.service.unarchiveTask(target);
    case "delete":
      await ports.service.deleteTask(target);
      return null;
    case "pin":
      return ports.service.setTaskPinned({ ...target, pinned: mutation.pinned });
    case "mark-read":
      return ports.service.setTaskUnread({
        ...target,
        unread: false,
        expectedUnreadAt: mutation.expectedUnreadAt,
      });
    case "mark-unread":
      return ports.service.setTaskUnread({ ...target, unread: true });
  }
}
