// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: 分组结构改接 ACode 的 ACodeGroupedTaskViewStructure
// （topLevelOrders 而非 order，sortOrder 可为 null）。
import type {
  ACodeGroupedTaskViewStructure,
  ACodeGroupedTaskViewStructureTopOrder,
  ACodeTaskGroup,
} from "@acode/services";
import type { ProjectTask } from "@/project-sidebar/contract.js";

/** 组成员 join 键：服务端 workspaceKey 与客户端身份一致（identity ?? path）。 */
export function taskGroupKey(
  task: Pick<ProjectTask, "workspacePath" | "workspaceIdentity" | "taskId">,
) {
  return JSON.stringify([task.workspaceIdentity?.trim() || task.workspacePath, task.taskId]);
}

export type GroupedRow =
  | { type: "group"; key: string; group: ACodeTaskGroup }
  | { type: "task"; key: string; task: ProjectTask; groupId: string | null }
  | { type: "empty"; key: string; groupId: string };

/** sortOrder 为 null 表示尚未落库（新加入组）：按 addedAt 降序补内存序。 */
function memberOrder(member: { sortOrder: number | null; addedAt: number }): number {
  return member.sortOrder ?? Number.MAX_SAFE_INTEGER - member.addedAt;
}

/** 顶层节点：sortOrder 恒为数字；同序时保持稳定（分组在前）。 */
function topOrder(node: ACodeGroupedTaskViewStructureTopOrder): number {
  return node.sortOrder;
}

/** 任务存在性只来自 Host 树；分组结构保留不可见成员，投影不能反向删写。 */
export function projectGroupedNodes(
  tasks: ProjectTask[],
  structure: ACodeGroupedTaskViewStructure,
  collapsed: ReadonlySet<string>,
): GroupedRow[] {
  const visible = new Map(
    tasks
      .filter((task) => !task.pinned && !task.archived)
      .map((task) => [taskGroupKey(task), task]),
  );
  const groups = new Map(structure.groups.map((group) => [group.id, group]));
  const memberKeys = new Set<string>();
  const members = new Map<string, ProjectTask[]>();
  for (const member of [...structure.members].sort((a, b) => memberOrder(a) - memberOrder(b))) {
    if (!groups.has(member.groupId)) continue;
    const key = JSON.stringify([member.workspaceKey, member.taskId]);
    memberKeys.add(key);
    const task = visible.get(key);
    if (task) {
      const rows = members.get(member.groupId) ?? [];
      rows.push(task);
      members.set(member.groupId, rows);
    }
  }
  // 顶层顺序：已记录的节点按 sortOrder；未记录的分组与任务补在末尾。
  const root = [...structure.topLevelOrders].sort((a, b) => topOrder(a) - topOrder(b));
  const nodeKey = (node: ACodeGroupedTaskViewStructureTopOrder) =>
    node.type === "group"
      ? `group:${node.groupId}`
      : `task:${JSON.stringify([node.workspaceKey, node.taskId])}`;
  const ordered = new Set(root.map(nodeKey));
  const extraGroups: ACodeGroupedTaskViewStructureTopOrder[] = [];
  for (const group of structure.groups)
    if (!ordered.has(`group:${group.id}`))
      extraGroups.push({ type: "group", groupId: group.id, sortOrder: 0 });
  const extraTasks: ACodeGroupedTaskViewStructureTopOrder[] = [];
  for (const [key] of visible)
    if (!ordered.has(`task:${key}`) && !memberKeys.has(key))
      extraTasks.push({
        type: "task",
        workspaceKey: JSON.parse(key)[0],
        taskId: JSON.parse(key)[1],
        sortOrder: 0,
      });
  return [...root, ...extraGroups, ...extraTasks].flatMap((node): GroupedRow[] => {
    if (node.type === "task") {
      const key = JSON.stringify([node.workspaceKey, node.taskId]);
      const task = visible.get(key);
      return task && !memberKeys.has(key)
        ? [{ type: "task", key: `task:${key}`, task, groupId: null }]
        : [];
    }
    const group = groups.get(node.groupId);
    if (!group) return [];
    const header: GroupedRow = { type: "group", key: `group:${group.id}`, group };
    if (collapsed.has(group.id)) return [header];
    const children = members.get(group.id) ?? [];
    return [
      header,
      ...(children.length
        ? children.map(
            (task): GroupedRow => ({
              type: "task",
              key: `task:${taskGroupKey(task)}`,
              task,
              groupId: group.id,
            }),
          )
        : [{ type: "empty" as const, key: `empty:${group.id}`, groupId: group.id }]),
    ];
  });
}
