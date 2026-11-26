// 从 WorkspaceSidebar 拆出（god-component 行数棘轮）：Host 未提供项目层时的 workspace 平铺
// 回退分支。行为与拆分前逐字一致；项目层可用时由 ProjectSidebarProjectsBody 取代。
import { createPortal } from "react-dom";
import { Cloud, FolderOpen, Plus } from "lucide-react";
import {
  DndContext,
  DragOverlay,
  closestCenter,
  type DragCancelEvent,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import {
  TID_PROJECT_ADD,
  TID_PROJECT_SECTION,
  TID_WORKSPACE_LIST,
  type ACodeTaskMeta,
} from "@acode/shared";
import { ControlHintTooltip } from "@/ControlHintTooltip.js";
import { Button } from "@/components/ui/button.js";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu.js";
import { useACodeIntl } from "@/i18n/IntlProvider.js";
import { WorkspacePurposeSection } from "@/WorkspaceSidebar/WorkspacePurposeSection.js";
import { SortableWorkspaceSidebarItem } from "@/SortableWorkspaceSidebar.js";
import { WorkspaceDragOverlay } from "@/WorkspaceSidebar/sidebarChrome.js";
import { restrictVerticalDragWithinContainer } from "@/SortableWorkspaceSidebar.js";
import { resolveWorkspaceDragExpanded } from "@/lib/workspaceSidebarDrag.js";
import { buildTaskWorkspaceKey } from "@/lib/taskQueryCache.js";
import type { WorkspaceTabState } from "@/store/tabStore.js";
import type { RemoteConnectionLogEntry } from "@/hooks/useRemoteConnectionLogs.js";
import type { SidebarFileTreeTarget } from "@/project-sidebar/contract.js";

const EMPTY_WORKSPACE_TASK_ITEMS: ACodeTaskMeta[] = [];

export interface LegacyProjectsSectionProps {
  sortableId: string;
  expanded: boolean;
  onExpandedChange(open: boolean): void;
  onOpenFolderFromWorkspaceMenu(): void;
  onOpenRemoteWorkspace?: () => void;
  projectWorkspaceTabs: WorkspaceTabState[];
  workspacePath: string;
  workspaceSensors: ReturnType<typeof import("@dnd-kit/core").useSensors>;
  onDragStart(event: DragStartEvent): void;
  onDragEnd(event: DragEndEvent): void;
  onDragCancel(event: DragCancelEvent): void;
  workspaceTaskGroupByKey: Map<
    string,
    { items: ACodeTaskMeta[]; hasMore?: boolean; hasUnread?: boolean; liveWorkflowCount?: number }
  >;
  workspaceTaskLists: { loadingByWorkspaceKey: Record<string, boolean> };
  activeWorkspaceDragId: string | null;
  expandedWorkspacePaths: ReadonlySet<string>;
  activateTab(tabId: string): void;
  closeTab(tabId: string): void;
  toggleWorkspaceExpanded(workspacePath: string): void;
  onSelectTask: (
    workspacePath: string,
    taskId: string,
    workspaceIdentity?: string,
    expectedUnreadAt?: number,
  ) => void;
  onStartDraftInWorkspace(workspacePath: string, workspaceIdentity?: string): void;
  onShowMoreWorkspaceTasks(workspaceKey: string): void;
  reconnectingRemoteWorkspaceKeys: string[];
  remoteWorkspaceErrorByWorkspaceKey: Record<string, string>;
  reconnectingRemoteWorkspaceLogsByWorkspaceKey: Record<string, RemoteConnectionLogEntry[]>;
  onReconnectRemoteWorkspace(workspaceKey: string): Promise<void>;
  onOpenFileTree(target: SidebarFileTreeTarget): void;
  activeWorkspaceDragTab: WorkspaceTabState | null;
  activeWorkspaceDragWidth: number | null;
}

export function LegacyProjectsSection(props: LegacyProjectsSectionProps) {
  const { intl } = useACodeIntl();
  const tabs = props.projectWorkspaceTabs;
  return (
    <WorkspacePurposeSection
      sortableId={props.sortableId}
      dragHandleLabel={intl.formatMessage(
        { id: "workspaceSidebar.reorderSection" },
        { section: intl.formatMessage({ id: "workspaceSidebar.projectsSection" }) },
      )}
      title={intl.formatMessage({ id: "workspaceSidebar.projectsSection" })}
      open={props.expanded}
      onOpenChange={props.onExpandedChange}
      testId={TID_PROJECT_SECTION}
      action={
        <DropdownMenu>
          <ControlHintTooltip title={intl.formatMessage({ id: "workspaceSidebar.addProject" })}>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="text-foreground-subtle hover:text-foreground data-[state=open]:text-foreground"
                aria-label={intl.formatMessage({ id: "workspaceSidebar.addProject" })}
                data-testid={TID_PROJECT_ADD}
              >
                <Plus className="size-3.5" />
              </Button>
            </DropdownMenuTrigger>
          </ControlHintTooltip>
          <DropdownMenuContent align="end" className="min-w-44">
            <DropdownMenuItem onSelect={props.onOpenFolderFromWorkspaceMenu}>
              <FolderOpen className="size-4" />
              {intl.formatMessage({ id: "workspace.openFolder" })}
            </DropdownMenuItem>
            {props.onOpenRemoteWorkspace ? (
              <DropdownMenuItem onSelect={props.onOpenRemoteWorkspace}>
                <Cloud className="size-4" />
                {intl.formatMessage({ id: "remote.trigger" })}
              </DropdownMenuItem>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      }
    >
      {tabs.length === 0 ? (
        <div className="px-3 py-2 text-ui-base text-foreground-subtle">
          {intl.formatMessage({ id: "workspaceSidebar.noProjects" })}
        </div>
      ) : (
        <DndContext
          sensors={props.workspaceSensors}
          collisionDetection={closestCenter}
          modifiers={[restrictVerticalDragWithinContainer]}
          onDragStart={props.onDragStart}
          onDragEnd={props.onDragEnd}
          onDragCancel={props.onDragCancel}
        >
          <SortableContext items={tabs.map((tab) => tab.id)} strategy={verticalListSortingStrategy}>
            <ul data-testid={TID_WORKSPACE_LIST} className="space-y-2 pb-4">
              {tabs.map((tab) => {
                const workspaceKey = buildTaskWorkspaceKey(
                  tab.workspacePath,
                  tab.workspaceIdentity,
                );
                const taskGroup = props.workspaceTaskGroupByKey.get(workspaceKey);
                const taskLoading =
                  props.workspaceTaskLists.loadingByWorkspaceKey[workspaceKey] ?? false;
                return (
                  <SortableWorkspaceSidebarItem
                    key={tab.id}
                    tab={tab}
                    isActiveWorkspace={tab.workspacePath === props.workspacePath}
                    isExpanded={resolveWorkspaceDragExpanded({
                      activeDragId: props.activeWorkspaceDragId,
                      expanded: props.expandedWorkspacePaths.has(tab.workspacePath),
                      tabId: tab.id,
                    })}
                    activateTab={props.activateTab}
                    closeTab={props.closeTab}
                    toggleWorkspaceExpanded={props.toggleWorkspaceExpanded}
                    onSelectTask={props.onSelectTask}
                    onStartDraftInWorkspace={props.onStartDraftInWorkspace}
                    taskItems={taskGroup?.items ?? EMPTY_WORKSPACE_TASK_ITEMS}
                    taskListLoading={taskLoading}
                    taskListHasMore={taskGroup?.hasMore ?? false}
                    taskListHasUnread={taskGroup?.hasUnread ?? false}
                    taskListLiveWorkflowCount={taskGroup?.liveWorkflowCount ?? 0}
                    workspaceKey={workspaceKey}
                    onShowMoreWorkspaceTasks={props.onShowMoreWorkspaceTasks}
                    reconnectingRemoteWorkspaceKeys={props.reconnectingRemoteWorkspaceKeys}
                    remoteWorkspaceErrorByWorkspaceKey={props.remoteWorkspaceErrorByWorkspaceKey}
                    reconnectingRemoteWorkspaceLogsByWorkspaceKey={
                      props.reconnectingRemoteWorkspaceLogsByWorkspaceKey
                    }
                    onReconnectRemoteWorkspace={props.onReconnectRemoteWorkspace}
                    onOpenFileTree={props.onOpenFileTree}
                  />
                );
              })}
            </ul>
          </SortableContext>
          {typeof document === "undefined"
            ? null
            : createPortal(
                <DragOverlay>
                  {props.activeWorkspaceDragTab ? (
                    <WorkspaceDragOverlay
                      tab={props.activeWorkspaceDragTab}
                      width={props.activeWorkspaceDragWidth}
                    />
                  ) : null}
                </DragOverlay>,
                document.body,
              )}
        </DndContext>
      )}
    </WorkspacePurposeSection>
  );
}
