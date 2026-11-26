// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: 品牌归一（zcode→acode、store 与 session 名）；拆出纯函数到
// project-tree-apply.ts 以满足 400 行门禁。
//
// ACode 差异（apps/acode-cli/specs/project-sidebar-port.md §7）：
// - 不调用 `useProjectUnreadSignals`：ACode 的未读写入已有唯一 owner
//   （`lib/taskStatusUnreadSync.ts` + `setActiveTaskId` 的 compare-and-clear），再挂一份
//   会形成第二条写入路径；ACode 也没有 `onDynamicTaskUnreadSignal` 与手机远控查看状态。
import { flushSync } from "react-dom";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type {
  ProjectTree,
  ProjectTaskRef,
  ProjectAvailability,
  RemoteProjectDirectory,
} from "@/project-sidebar/contract.js";
import { readProjectSidebarTree } from "@/project-sidebar/project-tree-reader.js";
import { stabilizeProjectTree, applyProjectTaskActivities } from "@/project-sidebar/view.js";
import {
  collectArchivedTaskCleanups,
  collectPrimaryRootChanges,
  collectProjectScopes,
  sameAvailability,
  sameOnlineHostIds,
  sameReadErrors,
  selectConfirmedCommitTargets,
  type AcceptedSnapshot,
} from "@/project-sidebar/project-tree-apply.js";
import { useBaseWorkspaceServices } from "@/hooks/useWorkspaceServices.js";
import { useTabStore } from "@/store/TabStoreProvider.js";
import { isWorkspaceTab } from "@/store/tabStore.js";
import { useACodeSessionStore } from "@/store/acodeSessionStore.js";
import { onTaskNavigationCommitted } from "@/store/acodeSessionStoreNavigation.js";
import { useWorkspaceSessionsIndexItems } from "@/v4/useWorkspaceSessionsIndexItems.js";
import { getTaskListRowActivity } from "@/v4/taskListRowActivity.js";
import { getWindowControllerTaskListRegistry } from "@/v4/windowControllerTaskListRegistry.js";
import { buildRemoteHostWorkspaceIdentity } from "@/project-sidebar/contract.js";
import { logger } from "@/logger.js";
import { areStabilizedValuesEquivalent } from "@/v4/taskListItemStabilization.js";

const subscribeToNothing = () => () => {};
const zeroRevision = () => 0;
const EMPTY: ProjectTree = { projects: [], tasks: [] };
const EMPTY_DIRECTORY: RemoteProjectDirectory = { hosts: [], entries: [] };

interface PendingCommit {
  target: ProjectTaskRef;
  commit(): void;
  organize?(): Promise<void>;
  finish(error?: unknown): void;
}

export function useProjectTree() {
  const services = useBaseWorkspaceServices();
  // 远端 bridge 的 base 服务属于 Source；侧栏读写与失效流必须整组来自窗口目录。
  const directoryServices = services.windowProjectDirectory ?? services;
  const service = directoryServices.projectService;
  const remoteService = directoryServices.remoteProjectService;
  const projectChanges = services.windowProjectDirectory?.changesService;
  const controller = services.windowControllerService;
  const registry = useMemo(
    () => (controller ? getWindowControllerTaskListRegistry(controller) : null),
    [controller],
  );
  const revision = useSyncExternalStore(
    registry?.subscribe ?? subscribeToNothing,
    registry?.getRevision ?? zeroRevision,
    registry?.getRevision ?? zeroRevision,
  );
  const directoryRevision = registry?.getDirectoryRevision() ?? 0;
  const sourceRevision = registry?.getSourceRevision() ?? 0;
  const tabs = useTabStore((state) => state.tabs);
  const version = useACodeSessionStore((state) =>
    Object.values(state.workspaces).reduce((n, workspace) => n + workspace.taskListVersion, 0),
  );
  const [tree, setTree] = useState<ProjectTree>(EMPTY);
  const [availability, setAvailability] = useState<ReadonlyMap<string, ProjectAvailability>>(
    new Map(),
  );
  const [directory, setDirectory] = useState<RemoteProjectDirectory>(EMPTY_DIRECTORY);
  // 本轮成功取得权威快照的 host（含空树 host）；不从树推断。
  const [onlineHostIds, setOnlineHostIds] = useState<ReadonlySet<string>>(new Set());
  // 按 Host 的最近一次项目读取失败；只作展示投影，不落盘，下一次成功读取即清除。
  const [hostReadErrors, setHostReadErrors] = useState<ReadonlyMap<string, string>>(new Map());
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const serial = useRef(0);
  const reads = useMemo(
    () => ({ flight: null as Promise<void> | null, dirty: false }),
    [service, remoteService],
  );
  const pendingCommits = useRef(new Set<PendingCommit>());
  const removeTaskState = useACodeSessionStore((state) => state.removeTaskState);
  const accepted = useRef<AcceptedSnapshot | null>(null);

  const publish = useCallback(
    (next: Awaited<ReturnType<typeof readProjectSidebarTree>>) => {
      setTree((previous) => stabilizeProjectTree(previous, next.tree));
      // 树已复用等价引用，但连接/入口每次 RPC 都是新对象，仍会广播整棵目录。
      // 在接收边界比较完整内容；连接变化与入口移除仍发布，不在组件 memo 中忽略字段。
      setAvailability((previous) =>
        sameAvailability(previous, next.availability) ? previous : next.availability,
      );
      setDirectory((previous) =>
        areStabilizedValuesEquivalent(previous, next.directory) ? previous : next.directory,
      );
      setOnlineHostIds((previous) =>
        sameOnlineHostIds(previous, next.onlineHostIds) ? previous : next.onlineHostIds,
      );
      setHostReadErrors((previous) =>
        sameReadErrors(previous, next.errors) ? previous : next.errors,
      );
      setError(null);
    },
    [],
  );

  const readOnce = useCallback(async () => {
    const request = serial.current;
    // 读取在途期间被导航打开的任务（身份 + taskId），见 project-tree-apply.ts 的归档清理说明。
    const navigatedDuringRead = new Set<string>();
    const navigation = onTaskNavigationCommitted((target) =>
      navigatedDuringRead.add(
        JSON.stringify([target.workspaceIdentity?.trim() || target.workspacePath, target.taskId]),
      ),
    );
    try {
      if (!service) throw new Error("project.service-unavailable");
      const result = await readProjectSidebarTree({
        projectService: service,
        remoteProjectService: remoteService,
      });
      if (request === serial.current) {
        const previous = accepted.current;
        for (const change of collectPrimaryRootChanges(previous, result.tree))
          logger.debug("[project-sidebar] 项目主目录状态变化", change);
        // 读取由事件触发，失败可能持续；只在错误变化时记录，避免同一故障反复刷日志。
        for (const [hostId, message] of result.errors)
          if (previous?.errors.get(hostId) !== message)
            logger.warn("[project-sidebar] 读取远端项目失败", { hostId, error: message });
        for (const { task, navigated } of collectArchivedTaskCleanups({
          previous,
          next: result.tree,
          navigatedDuringRead,
        })) {
          if (navigated) {
            logger.info("[project-sidebar] 读取期间已打开该任务，跳过归档清理", {
              taskId: task.taskId,
              workspacePath: task.workspacePath,
              workspaceIdentity: task.workspaceIdentity,
            });
            continue;
          }
          logger.info("[project-sidebar] 归档后清理任务展示", {
            taskId: task.taskId,
            workspacePath: task.workspacePath,
            workspaceIdentity: task.workspaceIdentity,
          });
          removeTaskState(task.workspacePath, task.taskId, task.workspaceIdentity);
        }
        accepted.current = { tree: result.tree, errors: result.errors };
        const ready = selectConfirmedCommitTargets(pendingCommits.current, result.tree);
        // 根因：把组织 RPC 放进共享读取屏障后，一个无回包请求会卡住整棵目录和所有首发。
        // 真实行确认后独立提交组织动作；目录发布、详情提升和导航取消都不等待它。
        for (const pending of ready) {
          if (pending.organize)
            void Promise.resolve()
              .then(pending.organize)
              .catch((cause) => logger.error("[project-sidebar] 首发组织提交失败", cause));
        }
        const commit = () => {
          publish(result);
          for (const pending of ready) {
            try {
              pending.commit();
              logger.info("[project-sidebar] 首发目录与详情提交", pending.target);
              pending.finish();
            } catch (cause) {
              pending.finish(cause);
              throw cause;
            }
          }
        };
        // Bug 根因：目录是 React state，详情绑定是外部 store；首发只靠事件先后不能
        // 保证同一可见帧。真实行到达后在这里一起提交，沿用原首发回调。
        if (ready.length) flushSync(commit);
        else commit();
      }
    } catch (cause) {
      if (request === serial.current) {
        setError(String(cause));
        for (const pending of pendingCommits.current) pending.finish(cause);
        logger.error("[project-sidebar] 读取项目树失败", cause);
      }
      // Bug 原因：读取先等远端入口目录；它在冷启动时持续失败（如 Source Directory 初始化失败），
      // 侧栏没有任何快照，本地项目也一起为空。没有成功快照时只补读本地树；已有快照时
      // 保持上一次完整树，避免远程项目一轮消失后取消进行中的远程导航、编辑和首发提交。
      if (service && request === serial.current && !accepted.current) {
        const local = await readProjectSidebarTree({ projectService: service }).catch(() => null);
        if (local && request === serial.current) {
          // 只读本地树每次返回新的 availability/directory 对象；目录持续失败时每次刷新
          // 都会重新广播整个侧栏。与成功路径用同一等价判断，内容不变就保留原引用。
          publish(local);
        }
      }
    } finally {
      navigation.dispose();
      if (request === serial.current) setLoading(false);
    }
  }, [service, remoteService, removeTaskState, publish]);

  const refresh = useCallback(() => {
    reads.dirty = true;
    if (reads.flight) return reads.flight;
    const generation = serial.current;
    const flight = (async () => {
      // 事实变化只标记下一次读取，不能反复废弃当前结果，否则连续变化会饿死列表。
      while (reads.dirty && generation === serial.current) {
        reads.dirty = false;
        await readOnce();
      }
    })().finally(() => {
      if (reads.flight === flight) reads.flight = null;
    });
    reads.flight = flight;
    return flight;
  }, [readOnce, reads]);

  const commitCreatedTask = useCallback(
    (
      target: ProjectTaskRef,
      commit: () => void,
      signal?: AbortSignal,
      organize?: () => Promise<void>,
    ) => {
      if (signal?.aborted && !organize) return Promise.resolve();
      return new Promise<void>((resolve, reject) => {
        const complete = (error?: unknown) => {
          signal?.removeEventListener("abort", cancel);
          if (error) reject(error);
          else resolve();
        };
        const cancel = () => {
          // 导航取消立即结束 UI 等待；尚未确认的组织意图保留到真实行到达，不丢掉已 accepted 的 placement。
          if (!organize) pendingCommits.current.delete(pending);
          complete();
        };
        const pending: PendingCommit = {
          target,
          organize,
          commit: () => {
            if (!signal?.aborted) commit();
          },
          finish(error?: unknown) {
            pendingCommits.current.delete(pending);
            complete(error);
          },
        };
        pendingCommits.current.add(pending);
        if (signal?.aborted) cancel();
        else signal?.addEventListener("abort", cancel, { once: true });
        void refresh();
      });
    },
    [refresh],
  );

  useEffect(
    () => () => {
      serial.current++;
      reads.flight = null;
      for (const pending of pendingCommits.current) pending.finish();
    },
    [reads],
  );
  useEffect(() => {
    void refresh();
  }, [refresh, version, tabs, directoryRevision]);

  const scopes = useMemo(
    () =>
      collectProjectScopes({
        tree,
        tabs: tabs.filter(isWorkspaceTab),
        buildRemoteIdentity: buildRemoteHostWorkspaceIdentity,
        includeRemoteIdentities: Boolean(registry),
      }),
    [tree, tabs, registry],
  );
  const scopeKey = JSON.stringify(scopes);
  const sourceVersion = JSON.stringify(
    directory.hosts.map((host) => [host.id, host.membershipId, host.connectionStatus]).sort(),
  );
  const observeSources = useCallback(async () => {
    if (!registry || !scopes.length) return;
    // 原来活动 revision 反复注册观察并重读目录；观察只随 scope/Source 换代。
    // 返回行不进入项目树，显式刷新仍能重试失败的注册。
    await registry
      .list(
        "project-sidebar-activity",
        {
          controllerRevision: sourceRevision,
          taskListVersionSignature: scopeKey,
          workspaceSourceGenerationSignature: `${sourceRevision}:${sourceVersion}`,
        },
        {
          kind: "timeline",
          workspaceScopes: JSON.parse(scopeKey),
          sortBy: "updated",
          limit: 0,
        },
      )
      .catch((cause) => logger.warn("[project-sidebar] Controller 活动订阅失败", cause));
  }, [registry, scopeKey, sourceRevision, sourceVersion]);
  useEffect(() => {
    void observeSources();
  }, [observeSources]);
  const refreshDirectory = useCallback(async () => {
    await Promise.all([refresh(), observeSources()]);
  }, [refresh, observeSources]);
  useEffect(() => {
    // Finder/终端移走或恢复目录不会产生项目写事件；回到窗口时重新检查并恢复观察。
    const onFocus = () => void refreshDirectory();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [refreshDirectory]);
  useEffect(() => {
    const subscriptions = (registry ? [] : scopes).map((scope) =>
      services.acodeTaskService.onDynamicWorkspaceEvent(scope)((event) => {
        if (event.type === "workspace_task_list_changed") void refresh();
      }),
    );
    const broadcast = projectChanges
      ? projectChanges.onDidChange(() => void refresh())
      : services.broadcastService.onMessage((event) => {
          if (event.channel === "state:projects") void refresh();
        });
    return () => {
      subscriptions.forEach((subscription) => subscription.dispose());
      broadcast.dispose();
    };
  }, [scopeKey, services, projectChanges, refresh, registry]);

  const activity = useWorkspaceSessionsIndexItems(registry ? [] : scopes);
  const lastDisplay = useRef<ProjectTree>(EMPTY);
  const displayedTree = useMemo(() => {
    const activities = registry
      ? registry.readActivities()
      : activity.items.flatMap((task) => {
          const live = getTaskListRowActivity(task);
          return live
            ? [
                {
                  address: {
                    taskId: task.taskId,
                    workspacePath: task.workspacePath,
                    workspaceIdentity: task.workspaceIdentity,
                  },
                  activity: live,
                },
              ]
            : [];
        });
    const next = applyProjectTaskActivities(tree, activities);
    lastDisplay.current = stabilizeProjectTree(lastDisplay.current, next);
    return lastDisplay.current;
  }, [tree, activity.items, registry, revision]);

  return useMemo(
    () => ({
      tree: displayedTree,
      factTree: tree,
      directory,
      availability,
      onlineHostIds,
      hostReadErrors,
      service,
      remoteService,
      refresh: refreshDirectory,
      commitCreatedTask,
      error,
      loading,
    }),
    [
      displayedTree,
      tree,
      directory,
      availability,
      onlineHostIds,
      hostReadErrors,
      service,
      remoteService,
      refreshDirectory,
      commitCreatedTask,
      error,
      loading,
    ],
  );
}
