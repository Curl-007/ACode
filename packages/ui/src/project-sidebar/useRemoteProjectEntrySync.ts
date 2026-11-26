// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: 上游的远端入口由连接向导显式 `saveHost`/`addEntry` 写入；ACode 的远端
// workspace 是「已连接的 tab」，项目层还没有生产者。这里把已连接的远端 tab 投影成
// Host + 入口（幂等）：项目树按 Host 读权威 readTree，入口只是本机的展示缓存。
//
// 归属边界：远端会话事实仍由 `useRemoteWorkspaceHistory` 与 tabStore 唯一持有；本 hook 只写
// 项目层的「这台机器上有哪些远端项目入口」，不写会话、不建连接、不改 tab。
import { useEffect, useRef } from "react";
import { useTabStore } from "@/store/TabStoreProvider.js";
import { useBaseWorkspaceServices } from "@/hooks/useWorkspaceServices.js";
import { logger } from "@/logger.js";
import {
  LEGACY_SINGLE_ROOT_PROJECT_PREFIX,
  remoteHostIdFromWorkspaceIdentity,
} from "@/project-sidebar/contract.js";
import { getPathLeaf } from "@/lib/path.js";
import type { RemoteTarget } from "@acode/shared";

export interface RemoteProjectEntryCandidate {
  key: string;
  hostId: string;
  workspacePath: string;
  target: RemoteTarget;
}

/** 纯投影：挑出尚未登记的远端 tab；同一 host 只保留第一份 target 供 saveHost。 */
export function collectRemoteProjectEntryCandidates(
  tabs: ReadonlyArray<{
    kind: string;
    workspacePath: string;
    workspaceIdentity?: string;
    remoteSessionId?: string;
    remoteTarget?: RemoteTarget;
  }>,
  registered: ReadonlySet<string>,
): RemoteProjectEntryCandidate[] {
  const candidates: RemoteProjectEntryCandidate[] = [];
  for (const tab of tabs) {
    if (tab.kind !== "workspace") continue;
    const identity = tab.workspaceIdentity?.trim();
    if (!tab.remoteSessionId || !identity || !tab.remoteTarget) continue;
    const hostId = remoteHostIdFromWorkspaceIdentity(identity);
    if (!hostId) continue;
    const key = `${hostId}|${identity}`;
    if (registered.has(key)) continue;
    candidates.push({ key, hostId, workspacePath: tab.workspacePath, target: tab.remoteTarget });
  }
  return candidates;
}

/** 已登记过的 host|identity；失败时回滚，下轮 tab 变化或刷新可重试。 */
export function useRemoteProjectEntrySync() {
  const services = useBaseWorkspaceServices();
  const directoryServices = services.windowProjectDirectory ?? services;
  const remoteService = directoryServices.remoteProjectService;
  const tabs = useTabStore((state) => state.tabs);
  const registered = useRef(new Set<string>());
  useEffect(() => {
    if (!remoteService) return;
    const pending = collectRemoteProjectEntryCandidates(
      tabs.filter((tab) => tab.kind === "workspace"),
      registered.current,
    );
    if (!pending.length) return;
    let active = true;
    void (async () => {
      for (const item of pending) {
        // 先置位再去重：同一轮多个 tab 指向同一台设备时只保存一次 host。
        registered.current.add(item.key);
        try {
          await remoteService.saveHost({ id: item.hostId, target: item.target });
          await remoteService.addEntry({
            hostId: item.hostId,
            project: {
              projectId: `${LEGACY_SINGLE_ROOT_PROJECT_PREFIX}${item.workspacePath}`,
              name: getPathLeaf(item.workspacePath) || item.workspacePath,
              roots: [{ rootPath: item.workspacePath, position: 0, isPrimary: true }],
            },
          });
        } catch (error) {
          // 登记失败不阻断连接；回滚标记，下轮可重试。
          registered.current.delete(item.key);
          logger.warn("[project-sidebar] 登记远端项目入口失败", {
            hostId: item.hostId,
            workspacePath: item.workspacePath,
            error,
          });
        }
        if (!active) return;
      }
    })();
    return () => {
      active = false;
    };
  }, [remoteService, tabs]);
}
