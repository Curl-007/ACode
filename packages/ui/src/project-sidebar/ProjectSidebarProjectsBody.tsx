// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: 侧栏「项目」分区的项目层主体，从上游 `index.tsx` 的 projects 分支抽出
// （400 行门禁 + 复用 ACode 现有 WorkspacePurposeSection 外壳）。去掉远端设备选择与手机远控入口；
// 受管 worktree 弹窗已恢复（spec: packages/ui/specs/managed-worktrees-dialog.md）。
import { useCallback, useMemo, useState } from "react";
import type { VirtualProject } from "@/project-sidebar/contract.js";
import { buildRemoteHostWorkspaceIdentity } from "@/project-sidebar/contract.js";
import { ManagedWorktreesDialog } from "@/managed-worktrees/ManagedWorktreesDialog.js";
import { useManagedWorktreeService } from "@/managed-worktrees/useManagedWorktreeList.js";
import { ProjectSidebarNode } from "@/project-sidebar/ProjectSidebarNode.js";
import { ProjectTaskRows } from "@/project-sidebar/ProjectTaskRows.js";
import { SortableProjects } from "@/project-sidebar/SortableProjects.js";
import { ProjectEditor } from "@/project-sidebar/ProjectEditor.js";
import { ProjectManagementDialog } from "@/project-sidebar/ProjectManagementDialog.js";
import { FolderCog } from "lucide-react";
import { useProjectDirectory } from "@/project-sidebar/ProjectDirectoryProvider.js";
import { useProjectPinIntent } from "@/project-sidebar/useProjectPinIntent.js";
import { ProjectTaskListContext } from "@/project-sidebar/ProjectTaskListContext.js";
import { projectHasUnread, projectKey, selectProjectRows } from "@/project-sidebar/view.js";
import { useACodeIntl } from "@/i18n/IntlProvider.js";
import { Plus, MessageCirclePlus, ListChevronsDownUp, ListChevronsUpDown } from "lucide-react";
import { Button } from "@/components/ui/button.js";
import { ControlHintTooltip } from "@/ControlHintTooltip.js";
import { WorkspacePurposeSection } from "@/WorkspaceSidebar/WorkspacePurposeSection.js";

export interface ProjectSidebarProjectsBodyProps {
  /** 与 ACode 侧栏既有行选择签名一致（第四个参数是 unreadAt，不是 remoteSessionId）。 */
  onSelectTask: (
    workspacePath: string,
    taskId: string,
    workspaceIdentity?: string,
    expectedUnreadAt?: number,
  ) => void;
  /** 只交付目标 workspace；项目 ID 不进入会话创建（CLI 不接收项目 ID）。 */
  onCreateTask: (target: { workspacePath: string; workspaceIdentity?: string }) => void;
  onReconnectRemoteWorkspace(workspaceKey: string): Promise<void>;
  onOpenFileManager(target: {
    workspacePath: string;
    workspaceName: string;
    workspaceIdentity?: string;
    workspaceRemoteSessionId?: string;
  }): void;
  onAddProject(): void;
  /** 受管 worktree 只由本地桌面 Host 管理；非桌面不显示入口。 */
  isDesktop?: boolean;
  expanded: boolean;
  onExpandedChange(open: boolean): void;
}

/** 只读目录 owner；项目/任务行不持有 Host 事实。 */
export function ProjectSidebarProjectsBody({
  onSelectTask,
  onCreateTask,
  onReconnectRemoteWorkspace,
  onOpenFileManager,
  onAddProject,
  isDesktop = false,
  expanded,
  onExpandedChange,
}: ProjectSidebarProjectsBodyProps) {
  const { intl } = useACodeIntl();
  // 侧栏分区外壳沿用 ACode 现有 WorkspacePurposeSection；标题与拖拽标签在内部取文案，
  // 侧栏调用点只传状态与命令（god-component 行数棘轮要求调用点保持最小）。
  const sectionTitle = intl.formatMessage({ id: "workspaceSidebar.projectsSection" });
  const dragHandleLabel = intl.formatMessage(
    { id: "workspaceSidebar.reorderSection" },
    { section: sectionTitle },
  );
  const directory = useProjectDirectory();
  const {
    tree: authoritativeTree,
    availability,
    service,
    remoteService,
    refresh,
    loading,
  } = directory;
  const { tree, pin } = useProjectPinIntent(authoritativeTree);
  const [editor, setEditor] = useState<{ project: VirtualProject | null } | null>(null);
  const [managing, setManaging] = useState(false);
  const [worktreeProject, setWorktreeProject] = useState<VirtualProject | null>(null);
  const managedWorktreeService = useManagedWorktreeService();
  // 入口条件：本地桌面 + Host 提供服务；是否 Git 仓库交给弹窗空态表达。
  const canManageWorktrees = Boolean(managedWorktreeService && isDesktop);
  const msg = (id: string) => intl.formatMessage({ id: `project.${id}` });
  const preferences = directory.preferences;
  const projects = preferences.sort(authoritativeTree.projects.filter((p) => !p.deleted));
  const expandableProjects = projects.filter(
    (project) => availability.get(projectKey(project))?.online !== false,
  );
  const hasExpandedProjects = expandableProjects.some(preferences.isExpanded);
  const reorder = useCallback(
    (active: string, over: string) => {
      const source = projects.find((item) => projectKey(item) === active);
      const target = projects.find((item) => projectKey(item) === over);
      if (!source || !target || source.pinned !== target.pinned) return;
      preferences.reorder(
        projects.filter((item) => item.pinned === source.pinned),
        active,
        over,
      );
    },
    [preferences, projects],
  );
  // 远端项目的 workspace 身份由 Host 规则派生；不能用 rootPath 冒充身份（同路径不同设备会串桶）。
  const targetOf = useCallback((project: VirtualProject, rootPath: string) => {
    return {
      workspacePath: rootPath,
      ...(project.hostId !== "local"
        ? { workspaceIdentity: buildRemoteHostWorkspaceIdentity(project.hostId, rootPath) }
        : {}),
    };
  }, []);
  const createIn = useCallback(
    (project: VirtualProject | null) => {
      const rootPath =
        project?.roots.find((root) => root.isPrimary)?.rootPath ?? project?.roots[0]?.rootPath;
      if (project && rootPath) onCreateTask(targetOf(project, rootPath));
      else onCreateTask({ workspacePath: "" });
    },
    [onCreateTask, targetOf],
  );
  const openFiles = useCallback(
    async (project: VirtualProject, rootPath: string) => {
      onOpenFileManager({
        workspaceName: rootPath,
        ...targetOf(project, rootPath),
      });
    },
    [onOpenFileManager, targetOf],
  );
  // 行内 pin 走同一份在途意图：命令与权威刷新都在 useProjectPinIntent 内串行。
  const taskPresentation = useMemo(() => ({ activeWorkspaceKey: undefined, onPin: pin }), [pin]);
  const renderProject = (project: VirtualProject) => (
    <ProjectSidebarNode
      key={projectKey(project)}
      project={project}
      remoteHost={directory.directory.hosts.find((host) => host.id === project.hostId)}
      expanded={preferences.isExpanded(project)}
      onExpandedChange={preferences.setExpanded}
      hasUnread={projectHasUnread(authoritativeTree, project)}
      availability={availability.get(projectKey(project))}
      tasks={selectProjectRows(tree, {
        kind: "project",
        projectId: project.id,
        hostId: project.hostId,
      })}
      onSelect={onSelectTask}
      refresh={refresh}
      service={service}
      remoteService={remoteService}
      onCreateTask={createIn}
      onReconnectRemoteWorkspace={onReconnectRemoteWorkspace}
      onEdit={setEditor}
      onViewFiles={openFiles}
      remoteActions={() => []}
      onOpenWorktrees={canManageWorktrees ? setWorktreeProject : undefined}
    />
  );
  const localTasks = selectProjectRows(tree, { kind: "project", projectId: null }).filter(
    (task) => task.hostId === "local",
  );
  return (
    <ProjectTaskListContext.Provider value={taskPresentation}>
      <WorkspacePurposeSection
        sortableId="projects"
        dragHandleLabel={dragHandleLabel}
        title={sectionTitle}
        open={expanded}
        onOpenChange={onExpandedChange}
        testId="project-section"
        action={
          <>
            <ControlHintTooltip title={msg(hasExpandedProjects ? "collapseAll" : "expandAll")}>
              <Button
                variant="ghost"
                size="icon-sm"
                className="text-foreground-subtle hover:text-foreground"
                data-testid="virtual-project-toggle-all"
                aria-label={msg(hasExpandedProjects ? "collapseAll" : "expandAll")}
                disabled={!expandableProjects.length}
                onClick={() => preferences.setAllExpanded(expandableProjects, !hasExpandedProjects)}
              >
                {hasExpandedProjects ? (
                  <ListChevronsDownUp className="size-3.5" />
                ) : (
                  <ListChevronsUpDown className="size-3.5" />
                )}
              </Button>
            </ControlHintTooltip>
            <ControlHintTooltip title={msg("new")}>
              <Button
                variant="ghost"
                size="icon-sm"
                className="text-foreground-subtle hover:text-foreground"
                data-testid="virtual-project-add"
                aria-label={msg("new")}
                onClick={onAddProject}
              >
                <Plus className="size-3.5" />
              </Button>
            </ControlHintTooltip>
            <ControlHintTooltip title={msg("manage")}>
              <Button
                variant="ghost"
                size="icon-sm"
                className="text-foreground-subtle hover:text-foreground"
                data-testid="virtual-project-manage"
                aria-label={msg("manage")}
                onClick={() => setManaging(true)}
              >
                <FolderCog className="size-3.5" />
              </Button>
            </ControlHintTooltip>
            <ControlHintTooltip title={msg("createTask")}>
              <Button
                variant="ghost"
                size="icon-sm"
                className="text-foreground-subtle hover:text-foreground"
                data-testid="virtual-project-new-task"
                aria-label={msg("createTask")}
                onClick={() => createIn(null)}
              >
                <MessageCirclePlus className="size-3.5" />
              </Button>
            </ControlHintTooltip>
          </>
        }
      >
        <div className="flex flex-col gap-2">
          <ProjectTaskRows
            kind="pinned"
            tasks={selectProjectRows(tree, { kind: "pinned" })}
            onSelect={onSelectTask}
            refresh={refresh}
          />
          <SortableProjects
            projects={projects.filter((project) => project.pinned)}
            renderProject={renderProject}
            onReorder={reorder}
          />
          <SortableProjects
            projects={projects.filter((project) => !project.pinned)}
            renderProject={renderProject}
            onReorder={reorder}
          />
          <div className="pl-2">
            <ProjectTaskRows
              tasks={localTasks}
              onSelect={onSelectTask}
              refresh={refresh}
              showEmptyState={!loading}
            />
          </div>
        </div>
      </WorkspacePurposeSection>
      {managing && service ? (
        <ProjectManagementDialog
          service={service}
          projects={tree.projects}
          refresh={refresh}
          onClose={() => setManaging(false)}
        />
      ) : null}
      {editor && service ? (
        <ProjectEditor
          key={editor.project?.id ?? "new"}
          project={editor.project}
          projects={tree.projects}
          service={service}
          onClose={() => setEditor(null)}
          onSaved={async () => {
            await refresh();
          }}
        />
      ) : null}
      {worktreeProject && managedWorktreeService ? (
        <ManagedWorktreesDialog
          key={projectKey(worktreeProject)}
          project={worktreeProject}
          service={managedWorktreeService}
          onClose={() => setWorktreeProject(null)}
          onOpenTask={onSelectTask}
        />
      ) : null}
    </ProjectTaskListContext.Provider>
  );
}
