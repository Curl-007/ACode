// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode:
// - 去掉 `useTaskGroups`（上游接 `services/src/task-groups`，ACode 无此包；分组改由
//   `useGroupedTaskView` + `ACodeTaskGroup` 提供，见 spec §3.4）。
// - 去掉 `useSourceServerDisplayNames`：ACode 无 `sourceServerManagementService` 名称注册表，
//   设备标签直接取 `RemoteProjectHost` 自身的投影。
// - 去掉 `useProjectDisplayOrderSync`：ACode 的 `IWindowControllerService` 无
//   `setProjectDisplayOrder`（手机远控排序上报），无该命令就不发。
// - 任务栏/Dock 角标不在这里写：ACode 的 `syncWindowUnreadCount` 已由
//   `root/useRootPlatformEffects.ts` 单写者驱动，再加一条写入路径会互相覆盖。
import { createContext, useContext, useMemo, type ReactNode } from "react";
import { useProjectTree } from "@/project-sidebar/useProjectTree.js";
import { useProjectSidebarPreferences } from "@/project-sidebar/useProjectSidebarPreferences.js";
import { selectSortedProjects } from "@/project-sidebar/view.js";
import { useRemoteProjectEntrySync } from "@/project-sidebar/useRemoteProjectEntrySync.js";

type DirectoryState = ReturnType<typeof useDirectoryState>;

function useDirectoryState() {
  // 已连接的远端 tab 投影为项目层入口（幂等）；没有远程服务时是 no-op。
  useRemoteProjectEntrySync();
  const result = useProjectTree();
  const sortedProjects = useMemo(
    () => selectSortedProjects(result.factTree),
    [result.factTree.projects],
  );
  const preferences = useProjectSidebarPreferences(
    sortedProjects,
    result.loading,
    result.availability,
  );
  const projects = useMemo(() => {
    const sorted = preferences.sort(sortedProjects);
    return [...sorted.filter((p) => p.pinned), ...sorted.filter((p) => !p.pinned)];
  }, [sortedProjects, preferences]);
  // Context 不受消费方 memo 保护；父级更新 children 时，等价目录不能再次广播。
  return useMemo(() => ({ ...result, preferences, projects }), [result, preferences, projects]);
}

const Context = createContext<DirectoryState | null>(null);

type DirectoryActions = {
  commitCreatedTask: DirectoryState["commitCreatedTask"];
};
const ActionsContext = createContext<DirectoryActions | null>(null);

type ProjectSelection = Pick<
  DirectoryState,
  "projects" | "availability" | "directory" | "error" | "service" | "remoteService" | "refresh"
> & { allProjects: DirectoryState["tree"]["projects"] };
const ProjectSelectionContext = createContext<ProjectSelection | null>(null);

/** 侧栏和 composer 共享读取与偏好，避免各自订阅后出现两份项目目录。 */
export function ProjectDirectoryProvider({ children }: { children: ReactNode }) {
  const existing = useContext(Context);
  return existing ? children : <DirectoryOwner>{children}</DirectoryOwner>;
}

function DirectoryOwner({ children }: { children: ReactNode }) {
  const directory = useDirectoryState();
  // 全量目录 Context 会让任务活动穿透 memo；在同一 owner 上按消费职责拆分广播。
  const {
    commitCreatedTask,
    projects,
    availability,
    directory: remoteDirectory,
    error,
    service,
    remoteService,
    refresh,
    tree,
  } = directory;
  const actions = useMemo(() => ({ commitCreatedTask }), [commitCreatedTask]);
  const projectSelection = useMemo(
    () => ({
      projects,
      allProjects: tree.projects,
      availability,
      directory: remoteDirectory,
      error,
      service,
      remoteService,
      refresh,
    }),
    [
      projects,
      tree.projects,
      availability,
      remoteDirectory,
      error,
      service,
      remoteService,
      refresh,
    ],
  );
  return (
    <Context.Provider value={directory}>
      <ActionsContext.Provider value={actions}>
        <ProjectSelectionContext.Provider value={projectSelection}>
          {children}
        </ProjectSelectionContext.Provider>
      </ActionsContext.Provider>
    </Context.Provider>
  );
}

export function useProjectDirectory() {
  const directory = useContext(Context);
  if (!directory) throw new Error("project.directory-provider-required");
  return directory;
}

/** 嵌入式 pane 可无侧栏；完整 Shell 必须使用同一目录 owner。 */
export function useOptionalProjectDirectory() {
  return useContext(Context);
}

/** 只发送目录命令，不订阅任务活动。嵌入 pane 允许没有目录 owner。 */
export function useOptionalProjectDirectoryActions() {
  return useContext(ActionsContext);
}

/** 工作区选择器只读取项目与设备信息，任务状态不属于它的展示输入。 */
export function useProjectSelectionDirectory() {
  const selection = useOptionalProjectSelectionDirectory();
  if (!selection) throw new Error("project.directory-provider-required");
  return selection;
}

/** 标题只读项目/设备信息；全量目录的展开偏好曾让无关 session 标题重渲染。 */
export function useOptionalProjectSelectionDirectory() {
  return useContext(ProjectSelectionContext);
}
