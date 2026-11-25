// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename; split pure helpers into browserFileLiveReloadModel.ts (400-line gate);
// no preview-protocol unwrap (ACode loads file:// directly). See packages/ui/specs/browser-design-mode-port.md.
import { useEffect, useRef, useState } from "react";
import type { IFileService, IFileWatcherService } from "@acode/services";
import type { FileWatchEvent } from "@acode/shared";
import { safeWebviewCall } from "@/embeddedBrowserHelpers.js";
import { logger } from "@/logger.js";
import {
  LIVE_RELOAD_DEBOUNCE_MS,
  COLLECT_RESOURCES_SCRIPT,
  READ_RESOURCES_NOW_SCRIPT,
  READ_SCROLL_SCRIPT,
  buildRestoreScrollScript,
  readScroll,
  type BrowserLiveReloadWebview,
  collectLiveReloadResourcePaths,
  fingerprintLiveReloadResources,
  fileUrlToLocalPath,
  isLiveReloadResourceChange,
  liveReloadPathKey,
  resolveLiveReloadWatchDirectories,
  shouldLiveReloadForChange,
  type LiveReloadResources,
} from "@/browser-use/browserFileLiveReloadModel.js";

// 资源清单/指纹/路径纯函数在 browserFileLiveReloadModel.ts（400 行治理拆分）；
// fileUrlToLocalPath / liveReloadPathKey 经此处 re-export 保持上游消费路径不变。
export { fileUrlToLocalPath, liveReloadPathKey } from "@/browser-use/browserFileLiveReloadModel.js";

/**
 * 只给人类用户的 tab 开（Agent tab 的页面状态由 Agent 控制，自动刷新会打断它的操作）。
 * 隐藏的 tab 只记下「有变化」，重新可见时再刷新一次，后台不反复 reload。
 * webview 被重建（webviewGeneration 变化）时 webview 引用随之变化，挂着的滚动恢复一并作废。
 * 每次页面 dom-ready（含自动刷新后）重新读资源清单与指纹，监听目录随之更新。
 */
export function useBrowserFileLiveReload({
  currentUrl,
  enabled,
  fileService,
  fileWatcherService,
  isOwnWrite,
  isVisible,
  webview,
}: {
  currentUrl: string;
  enabled: boolean;
  /** 主 HTML 的这次变化是不是设计工具自己写的（页面已经是写后的样子），是就不刷新 */
  isOwnWrite?: (path: string) => Promise<boolean>;
  fileService: IFileService | undefined;
  fileWatcherService: IFileWatcherService | undefined;
  isVisible: boolean;
  webview: BrowserLiveReloadWebview | null;
}): void {
  const filePath = enabled ? fileUrlToLocalPath(currentUrl) : null;
  const pendingRef = useRef(false);
  const reloadRef = useRef<() => void>(() => {});
  const isVisibleRef = useRef(isVisible);
  isVisibleRef.current = isVisible;
  const fileServiceRef = useRef(fileService);
  fileServiceRef.current = fileService;
  const isOwnWriteRef = useRef(isOwnWrite);
  isOwnWriteRef.current = isOwnWrite;
  const resourcesRef = useRef<LiveReloadResources | null>(null);
  /** 只读页面当前的资源路径，不 stat；用来认出页面 load 之后才 fetch / 懒加载的资源 */
  const readResourcePathsRef = useRef<() => Promise<string[]>>(async () => []);
  const [watchDirectories, setWatchDirectories] = useState<readonly string[]>([]);

  useEffect(() => {
    if (!webview) {
      reloadRef.current = () => {};
      return;
    }
    let disposed = false;
    let restoreListener: (() => void) | null = null;
    const clearRestoreListener = () => {
      if (restoreListener) webview.removeEventListener("dom-ready", restoreListener);
      restoreListener = null;
    };
    reloadRef.current = () => {
      pendingRef.current = false;
      void webview
        .executeJavaScript(READ_SCROLL_SCRIPT)
        .catch(() => null)
        .then((value) => {
          if (disposed) return;
          const scroll = readScroll(value);
          clearRestoreListener();
          if (scroll && (scroll.x !== 0 || scroll.y !== 0)) {
            const listener = () => {
              clearRestoreListener();
              void webview
                .executeJavaScript(buildRestoreScrollScript(scroll.x, scroll.y))
                .catch(() => {});
            };
            restoreListener = listener;
            webview.addEventListener("dom-ready", listener);
          }
          safeWebviewCall(() => webview.reload(), undefined);
        });
    };
    return () => {
      disposed = true;
      clearRestoreListener();
      reloadRef.current = () => {};
    };
  }, [webview]);

  useEffect(() => {
    if (!webview || !filePath) {
      resourcesRef.current = null;
      readResourcePathsRef.current = async () => [];
      setWatchDirectories([]);
      return;
    }
    let disposed = false;
    let generation = 0;
    const apply = async (urls: unknown) => {
      const current = ++generation;
      const paths = collectLiveReloadResourcePaths(filePath, urls);
      const resources = await fingerprintLiveReloadResources(fileServiceRef.current, paths);
      if (disposed || current !== generation) return;
      resourcesRef.current = resources;
      const directories = resolveLiveReloadWatchDirectories(paths);
      setWatchDirectories((previous) =>
        previous.length === directories.length &&
        previous.every((directory, index) => directory === directories[index])
          ? previous
          : directories,
      );
    };
    const collect = () =>
      webview
        .executeJavaScript(COLLECT_RESOURCES_SCRIPT)
        .catch(() => null)
        .then((urls) => (disposed ? undefined : apply(urls)));
    // 页面还没报资源前先只认主 HTML
    void apply(null);
    void collect();
    const handleDomReady = () => void collect();
    webview.addEventListener("dom-ready", handleDomReady);
    readResourcePathsRef.current = () =>
      webview
        .executeJavaScript(READ_RESOURCES_NOW_SCRIPT)
        .catch(() => null)
        .then((urls) => collectLiveReloadResourcePaths(filePath, urls));
    return () => {
      disposed = true;
      webview.removeEventListener("dom-ready", handleDomReady);
      readResourcePathsRef.current = async () => [];
    };
  }, [filePath, webview]);

  useEffect(() => {
    if (watchDirectories.length === 0 || !fileWatcherService) return;
    let cancelled = false;
    const watcherIds: string[] = [];
    const subscriptions: { dispose(): void }[] = [];
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;

    const scheduleReload = () => {
      pendingRef.current = true;
      if (!isVisibleRef.current) return;
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        debounceTimer = null;
        if (!cancelled && isVisibleRef.current && pendingRef.current) reloadRef.current();
      }, LIVE_RELOAD_DEBOUNCE_MS);
    };
    const handleChange = async (event: FileWatchEvent) => {
      const resources = resourcesRef.current;
      if (!resources) return;
      if (await isLiveReloadResourceChange(event, resources, fileServiceRef.current)) {
        if (cancelled) return;
        const mainFilePath = [...resources.paths.values()][0];
        const mainKey = mainFilePath === undefined ? null : liveReloadPathKey(mainFilePath);
        // Bugfix（!3450 CR-01）：没有 changedPath 的合并事件（同一防抖窗口改了多个文件、tmp + rename）以前直接当成
        // 「主 HTML 变了」，主 HTML 又正好是自己写的那份，就把一起改了的 CSS / JS 也吞掉不刷新。
        // 现在重新算全部资源的指纹，只有「变的只有主 HTML、且是本 tab 自己写的」才跳过刷新。
        const refreshed = await fingerprintLiveReloadResources(fileServiceRef.current, [
          ...resources.paths.values(),
        ]);
        if (cancelled) return;
        const changedKeys = event.changedPath
          ? [liveReloadPathKey(event.changedPath)]
          : [...refreshed.fingerprints].flatMap(([key, fingerprint]) =>
              resources.fingerprints.get(key) === fingerprint ? [] : [key],
            );
        const onlyMainChanged =
          mainKey !== null && changedKeys.length > 0 && changedKeys.every((key) => key === mainKey);
        // 同一次写入的重复通知：主 HTML 的指纹（含内容哈希）和上次记下的一样，内容没变，不刷新也不再问是不是自写
        // （自写记录对上一次就消费掉，重复问会被当成外部改动）
        const mainFingerprint = mainKey === null ? undefined : refreshed.fingerprints.get(mainKey);
        if (
          onlyMainChanged &&
          mainKey !== null &&
          mainFingerprint !== undefined &&
          mainFingerprint !== "unknown" &&
          mainFingerprint !== "missing" &&
          mainFingerprint === resources.fingerprints.get(mainKey)
        ) {
          return;
        }
        if (mainFilePath && onlyMainChanged && (await isOwnWriteRef.current?.(mainFilePath))) {
          // 设计工具写回的改动：页面已经是这个样子，不刷新（选中和滚动位置不丢）。
          // 只把主 HTML 的指纹换成写后的（!3450 SG-01）：其他资源这时可能已被改、事件还没到，
          // 一起换掉会让那次改动在之后的比对里被当成「没变」。
          const fingerprint = refreshed.fingerprints.get(mainKey);
          if (!cancelled && resourcesRef.current === resources && fingerprint !== undefined) {
            const fingerprints = new Map(resources.fingerprints);
            fingerprints.set(mainKey, fingerprint);
            resourcesRef.current = { ...resources, fingerprints };
          }
          return;
        }
        if (!cancelled) scheduleReload();
        return;
      }
      // 资源目录里出现清单外的文件：可能是页面 load 后才请求的资源，读一次当前清单再判断。
      const changedPath = event.changedPath;
      if (!changedPath || cancelled || !shouldLiveReloadForChange(changedPath)) return;
      const changedKey = liveReloadPathKey(changedPath);
      const paths = await readResourcePathsRef.current();
      if (!cancelled && paths.some((path) => liveReloadPathKey(path) === changedKey)) {
        scheduleReload();
      }
    };

    for (const directory of watchDirectories) {
      void fileWatcherService
        .watch({ path: directory, recursive: false })
        .then(({ id }) => {
          if (cancelled) {
            void fileWatcherService.unwatch({ id });
            return;
          }
          watcherIds.push(id);
          subscriptions.push(
            fileWatcherService.onDynamicChange(id)((event) => void handleChange(event)),
          );
        })
        .catch((error: unknown) => {
          if (cancelled) return;
          // 自动刷新只是便利功能；监听失败时页面照常可用，用户仍可手动刷新。
          logger.warn("[browser-use] 监听本地页面资源目录失败，该目录的自动刷新不可用", {
            error: error instanceof Error ? error.message : String(error),
          });
        });
    }

    return () => {
      cancelled = true;
      if (debounceTimer) clearTimeout(debounceTimer);
      for (const subscription of subscriptions) subscription.dispose();
      for (const id of watcherIds) void fileWatcherService.unwatch({ id }).catch(() => {});
    };
    // setWatchDirectories 在内容不变时保留旧数组，dom-ready 重读不会重建 watcher
  }, [watchDirectories, fileWatcherService]);

  useEffect(() => {
    pendingRef.current = false;
  }, [filePath]);

  useEffect(() => {
    if (isVisible && pendingRef.current) reloadRef.current();
  }, [isVisible]);
}
