// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode:
// - 复用 ACode 既有 `TaskList`（无 `organizationActions` / `mobileActiveTaskKey` /
//   `taskRowVariant` / `hoverEnabled` / `renameOnDoubleClick`），行操作走 `TaskList` 自带菜单。
// - 去掉 `TaskGroupTaskMenu`（ACode 分组菜单由 `WorkspaceGroupedTasksSection` 持有）。
import { Fragment, memo, useCallback, useContext, useMemo, useState } from "react";
import type { ProjectTask } from "@/project-sidebar/contract.js";
import { TaskList } from "@/TaskList.js";
import { Button } from "@/components/ui/button.js";
import { useProjectTaskActions } from "@/project-sidebar/useProjectTaskActions.js";
import { ProjectTaskListContext } from "@/project-sidebar/ProjectTaskListContext.js";
import { compareProjectTaskRows } from "@/project-sidebar/view.js";
import { selectWorkspaceACodeState, useACodeSessionStore } from "@/store/acodeSessionStore.js";
import { useACodeIntl } from "@/i18n/IntlProvider.js";
import { timelineDateHeadings } from "@/project-sidebar/timelineDates.js";
import { buildTaskEntityKey } from "@/lib/taskQueryCache.js";

const EMPTY: ProjectTask[] = [];

export const ProjectTaskRow = memo(function Row({
  task,
  onSelect,
  refresh,
  showFiles,
}: {
  task: ProjectTask;
  onSelect: (
    workspacePath: string,
    taskId: string,
    workspaceIdentity?: string,
    expectedUnreadAt?: number,
  ) => void;
  refresh(): Promise<void>;
  showFiles: boolean;
}) {
  const presentation = useContext(ProjectTaskListContext);
  const { remoteSessionId, pin, archive, unread } = useProjectTaskActions(task, refresh);
  const workspaceKey = task.workspaceIdentity?.trim() || task.workspacePath;
  // 原因：每行订阅完整 activeTaskId 会让同工作区所有行随选择更新；只订阅自身选中态。
  const isActive = useACodeSessionStore(
    (state) =>
      selectWorkspaceACodeState(state, task.workspacePath, task.workspaceIdentity).activeTaskId ===
      task.taskId,
  );
  const rows = useMemo(() => [task], [task]);
  const select = useCallback(
    () => onSelect(task.workspacePath, task.taskId, task.workspaceIdentity, task.unreadAt),
    [onSelect, task],
  );
  // ACode 的 TaskList 没有文件树入口参数；项目行负责「查看文件」，任务行只保留组织操作。
  void showFiles;
  // ACode 的 TaskList 没有改名回调之外的组织菜单；文件入口复用其 pin/archive 行操作位。
  const onSetTaskPinned = useCallback(
    (taskId: string, pinned: boolean) => pin(taskId, pinned),
    [pin],
  );
  return (
    <div className="py-px" data-project-task-row={task.taskId}>
      <TaskList
        workspacePath={task.workspacePath}
        workspaceIdentity={task.workspaceIdentity}
        remoteSessionId={remoteSessionId ?? undefined}
        tasks={rows}
        pinnedTasks={task.pinned ? rows : EMPTY}
        activeTaskId={isActive ? task.taskId : null}
        isWorkspaceActive={presentation.activeWorkspaceKey === workspaceKey}
        showCreateButton={false}
        showFooter={false}
        showEmptyState={false}
        sortBy="updated"
        onSelectTask={select}
        onRenameTask={async () => null}
        onSetTaskPinned={onSetTaskPinned}
        onArchiveTask={archive}
        onSetTaskUnread={unread}
      />
    </div>
  );
});

export function ProjectTaskRows({
  tasks,
  onSelect,
  refresh,
  kind = "project",
  showEmptyState = true,
}: {
  showEmptyState?: boolean;
  kind?: "project" | "pinned" | "timeline" | "unread";
  tasks: ProjectTask[];
  onSelect: (
    workspacePath: string,
    taskId: string,
    workspaceIdentity?: string,
    expectedUnreadAt?: number,
  ) => void;
  refresh(): Promise<void>;
}) {
  const { intl, locale } = useACodeIntl();
  const chronological = kind === "timeline" || kind === "unread";
  const pageSize = chronological ? 20 : 5;
  const [limit, setLimit] = useState(pageSize);
  const [showAll, setShowAll] = useState(false);
  const ordered = useMemo(
    () => [...tasks].sort((a, b) => compareProjectTaskRows(a, b, kind)),
    [tasks, kind],
  );
  const visible =
    kind === "pinned" ? (showAll ? ordered : ordered.slice(0, 20)) : ordered.slice(0, limit);
  const hasMore = kind === "pinned" ? ordered.length > 20 : ordered.length > limit;
  const headings = chronological
    ? timelineDateHeadings(
        visible.map((task) => task.updatedAt),
        Date.now(),
        locale,
      )
    : [];
  // 原因：逐行复用 TaskList 后，空数组不再挂载旧空态；列表 owner 统一展示一次。
  if (!tasks.length)
    return kind === "pinned" || !showEmptyState ? null : (
      <div
        className="px-8.5 py-2 text-ui-base text-foreground-subtlest"
        data-testid="project-no-tasks"
      >
        {intl.formatMessage({
          id: kind === "unread" ? "taskList.noUnreadTasks" : "taskList.noTasks",
        })}
      </div>
    );
  return (
    <div
      className={kind === "pinned" || chronological ? "px-2" : undefined}
      data-testid={
        kind === "pinned"
          ? "project-pinned-tasks"
          : chronological
            ? `project-${kind}-tasks`
            : undefined
      }
    >
      {kind === "pinned" ? (
        <h3 className="px-2.5 py-1 text-ui-base font-medium text-foreground-subtlest">
          {intl.formatMessage({ id: "taskList.pinnedSection" })}
        </h3>
      ) : null}
      {visible.map((task, index) => (
        // 日期标题与行共用完整任务 key；跨日期段更新不能重挂载正在操作的任务行。
        <Fragment key={JSON.stringify([task.hostId, buildTaskEntityKey(task)])}>
          {headings[index] ? (
            <h3
              data-timeline-date-heading={headings[index]!.key}
              className="px-2.5 pt-2 pb-1 text-ui-base font-medium text-foreground-subtle"
            >
              {intl.formatMessage({ id: headings[index]!.id }, headings[index]!.values)}
            </h3>
          ) : null}
          <ProjectTaskRow
            task={task}
            onSelect={onSelect}
            refresh={refresh}
            showFiles={kind === "pinned"}
          />
        </Fragment>
      ))}
      {hasMore ? (
        <Button
          data-task-list-show-more="true"
          variant="ghost"
          size="sm"
          className="ml-8.5 h-auto p-0 text-ui-base text-foreground-subtlest hover:bg-transparent focus-visible:text-foreground"
          onClick={() =>
            kind === "pinned" ? setShowAll((value) => !value) : setLimit((n) => n + pageSize)
          }
        >
          {intl.formatMessage({
            id: kind === "pinned" && showAll ? "taskList.showLess" : "taskList.showMore",
          })}
        </Button>
      ) : null}
    </div>
  );
}
