// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: 从 useProjectTree 拆出（400 行门禁），行为不变。
import type { ProjectAvailability, ProjectTaskRef, ProjectTree } from "@/project-sidebar/contract.js";
import { areStabilizedValuesEquivalent } from "@/v4/taskListItemStabilization.js";

/** 读取层发布的成功 host 集合与错误表按内容比较，内容不变就保留原引用。 */
export function sameReadErrors(
  left: ReadonlyMap<string, string>,
  right: ReadonlyMap<string, string>,
): boolean {
  return left.size === right.size && [...left].every(([hostId, message]) => right.get(hostId) === message);
}

export function sameOnlineHostIds(
  left: ReadonlySet<string>,
  right: ReadonlySet<string>,
): boolean {
  return left.size === right.size && [...right].every((hostId) => left.has(hostId));
}

export function sameAvailability(
  left: ReadonlyMap<string, ProjectAvailability>,
  right: ReadonlyMap<string, ProjectAvailability>,
): boolean {
  return (
    left.size === right.size &&
    [...right].every(([key, value]) => areStabilizedValuesEquivalent(left.get(key), value))
  );
}

export interface AcceptedSnapshot {
  tree: ProjectTree;
  errors: ReadonlyMap<string, string>;
}

const treeTaskKey = (task: ProjectTree["tasks"][number]) =>
  JSON.stringify([
    task.hostId,
    task.workspaceIdentity?.trim() || task.workspacePath,
    task.taskId,
  ]);

const navigationKey = (target: Pick<ProjectTaskRef, "workspacePath" | "workspaceIdentity" | "taskId">) =>
  JSON.stringify([target.workspaceIdentity?.trim() || target.workspacePath, target.taskId]);

/**
 * 自动归档只改 Host `archived`，没有走手动归档的 UI 清理，会留下「列表消失、详情残留」。
 * 只处理已接受快照里的明确 false→true 转换；首次已归档、离线缺行与迟到响应都不是归档事件。
 *
 * 读取是 single-flight，读取期间的新变化只排到下一轮，接受的快照可能已经过期：插件在约 10ms 内
 * 「归档 → 取消归档 → 打开」时，快照在「打开」提交之后才被接受，清理会把刚打开的会话撤出窗格，
 * 下一轮读到 archived=false 也撤不回来。读取期间已导航打开的任务这一轮不清理——之后的导航是
 * 更新的意图；任务确实仍是归档态时，就和显式打开归档历史一样照常显示。
 */
export function collectArchivedTaskCleanups(params: {
  previous: AcceptedSnapshot | null;
  next: ProjectTree;
  navigatedDuringRead: ReadonlySet<string>;
}): Array<{ task: ProjectTree["tasks"][number]; navigated: boolean }> {
  if (!params.previous) return [];
  const before = new Map(params.previous.tree.tasks.map((task) => [treeTaskKey(task), task]));
  const cleanups: Array<{ task: ProjectTree["tasks"][number]; navigated: boolean }> = [];
  for (const task of params.next.tasks) {
    if (!task.archived || before.get(treeTaskKey(task))?.archived !== false) continue;
    cleanups.push({ task, navigated: params.navigatedDuringRead.has(navigationKey(task)) });
  }
  return cleanups;
}

/** 已接受快照里主目录状态发生变化的项目（仅诊断日志用）。 */
export function collectPrimaryRootChanges(previous: AcceptedSnapshot | null, next: ProjectTree) {
  if (!previous) return [];
  const changes: Array<{ projectId: string; hostId: string; previous: unknown; current: unknown }> =
    [];
  for (const project of next.projects) {
    const before = previous.tree.projects.find(
      (item) => item.id === project.id && item.hostId === project.hostId,
    );
    if (before && before.primaryRootStatus !== project.primaryRootStatus)
      changes.push({
        projectId: project.id,
        hostId: project.hostId,
        previous: before.primaryRootStatus,
        current: project.primaryRootStatus,
      });
  }
  return changes;
}

/** 新快照里已确认存在的首发目标（真实行到达才提交组织动作与详情提升）。 */
export function selectConfirmedCommitTargets<
  T extends { target: Pick<ProjectTaskRef, "workspacePath" | "workspaceIdentity" | "taskId"> },
>(pending: Iterable<T>, tree: ProjectTree): T[] {
  const keys = new Set(tree.tasks.map((task) => navigationKey(task)));
  return [...pending].filter(({ target }) => keys.has(navigationKey(target)));
}

export { navigationKey as projectTaskNavigationKey };

/** 目录读取的 scope 集合：任务身份、项目 root 身份与本地 workspace tab，去重后按身份排序。 */
export function collectProjectScopes(params: {
  tree: ProjectTree;
  tabs: ReadonlyArray<{
    workspacePath: string;
    workspaceIdentity?: string;
    remoteSessionId?: string;
  }>;
  buildRemoteIdentity: (hostId: string, rootPath: string) => string;
  includeRemoteIdentities: boolean;
}): Array<{ workspacePath: string; workspaceIdentity?: string }> {
  const byKey = new Map<string, { workspacePath: string; workspaceIdentity?: string }>();
  for (const task of params.tree.tasks)
    byKey.set(task.workspaceIdentity || task.workspacePath, task);
  for (const project of params.tree.projects)
    for (const root of project.roots) {
      const identity =
        params.includeRemoteIdentities && project.hostId !== "local"
          ? params.buildRemoteIdentity(project.hostId, root.rootPath)
          : undefined;
      byKey.set(identity || root.rootPath, {
        workspacePath: root.rootPath,
        ...(identity ? { workspaceIdentity: identity } : {}),
      });
    }
  for (const tab of params.tabs)
    if (!tab.workspaceIdentity && !tab.remoteSessionId)
      byKey.set(tab.workspacePath, { workspacePath: tab.workspacePath });
  return [...byKey.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, { workspacePath, workspaceIdentity }]) => ({
      workspacePath,
      ...(workspaceIdentity ? { workspaceIdentity } : {}),
    }));
}
