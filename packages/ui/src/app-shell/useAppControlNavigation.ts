// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename; 任务存在性改读 task query cache（ACode 无 ProjectTree
// props），导航入口复用 useWorkspaceTaskNavigation 的 handleSelectTask。
import { useEffect, useLayoutEffect, useRef } from "react";
import type { AppNavigationHandler, AppNavigationResult, AppNavigationTarget } from "@acode/shared";
import { useOptionalPlatform } from "@/hooks/usePlatform.js";
import { buildTaskEntityKey } from "@/lib/taskQueryCache.js";
import { useTaskQueryCacheStore } from "@/store/taskQueryCacheStore.js";

/**
 * 桌面只登记既有导航 owner；手机共享目录/事件不会因此接收桌面导航。
 * 任务存在性以 task query cache 为准：缓存里没有的行不导航，避免跳到空会话。
 */
export function useAppControlNavigation(params: {
  isDesktop: boolean;
  navigate: (
    targetWorkspacePath: string,
    taskId: string,
    targetWorkspaceIdentity?: string,
  ) => void;
}): void {
  const platform = useOptionalPlatform();
  const latest = useRef(params);
  useLayoutEffect(() => {
    latest.current = params;
  });

  useEffect(() => {
    // Web/手机没有这条通道（platform 方法缺席），只有桌面 renderer 登记导航 owner。
    if (!params.isDesktop || !platform?.onAppControlNavigation) return;
    const lifetime = new AbortController();
    const handler: AppNavigationHandler = async (
      target: AppNavigationTarget,
      signal: AbortSignal,
    ): Promise<AppNavigationResult> => {
      const activeSignal = AbortSignal.any([signal, lifetime.signal]);
      if (activeSignal.aborted)
        return { status: "unavailable", reason: "project.navigation-cancelled" };
      const taskMetaByEntityKey = useTaskQueryCacheStore.getState().taskMetaByEntityKey;
      const known = taskMetaByEntityKey[buildTaskEntityKey(target)];
      if (!known) return { status: "unavailable", reason: "project.task-not-found" };
      latest.current.navigate(target.workspacePath, target.taskId, target.workspaceIdentity);
      return activeSignal.aborted
        ? { status: "unavailable", reason: "project.navigation-cancelled" }
        : { status: "opened" };
    };
    const unregister = platform.onAppControlNavigation(handler);
    return () => {
      lifetime.abort();
      unregister();
    };
  }, [platform, params.isDesktop]);
}
