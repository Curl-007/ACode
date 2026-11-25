// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: split plugin gate from useBrowserDesignMode.ts (400-line gate);
// global plugin store instead of upstream scoped factory. See packages/ui/specs/browser-design-mode-port.md.
import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { toast } from "@/components/ui/toast.js";
import { useACodeIntl } from "@/i18n/IntlProvider.js";
import { logger } from "@/logger.js";
import { useConfirmDialog } from "@/hooks/useConfirmDialog.js";
import { useWorkspaceServicesResolution } from "@/hooks/useWorkspaceServices.js";
import { requestPluginStoreOpen } from "@/lib/pluginStoreNavigation.js";
import { usePluginManagementStore } from "@/store/pluginManagementStore.js";
import type { DesignChipTarget } from "@/browser-use/useBrowserDesignChips.js";

// Design 插件门禁（从 useBrowserDesignMode 拆出，400 行治理）：探测/点选仅当前工作区显式启用
// Design 后开放；未启用点击「选择元素」→ 共享确认窗导航到插件详情页，不自动安装。
// 查询/弹窗期间离开 tab/工作区/页面后旧请求作废（AbortSignal）。

const DESIGN_PLUGIN_ID = "design@acode-plugins-official";

export function useBrowserDesignPluginGate({
  chipTarget,
  isVisible,
  pageKey,
  latestRef,
  probeEnabled,
  remoteSessionId,
  setModeRef,
  workspaceIdentity,
}: {
  chipTarget: DesignChipTarget | null;
  isVisible: boolean;
  pageKey: string;
  /** 主 hook 的状态镜像（gate 先于 latest 声明创建，经 ref 惰性读） */
  latestRef: { current: { mode: string } | null };
  probeEnabled: boolean;
  remoteSessionId?: string | null;
  setModeRef: { current: ((next: "off" | "select") => void) | null };
  workspaceIdentity?: string;
}) {
  const { intl } = useACodeIntl();
  // 元素引用的 workspaceKey 在本地也有值，不能把它当远程身份，否则本地查询会走断连代理。
  const {
    services: { pluginManagementService },
    rpcReady,
  } = useWorkspaceServicesResolution(chipTarget?.workspacePath, remoteSessionId, workspaceIdentity);
  // Modified by ACode: 本地是全局单 store（无上游 scoped 工厂）；守卫 workspacePath/Identity
  // 与 BrowserSettingsSection 同款用法（browser-design-mode-port.md §3.5）。
  const pluginStore = usePluginManagementStore;
  const pluginEnabled = pluginStore(
    (state) =>
      state.workspacePath === chipTarget?.workspacePath &&
      state.workspaceIdentity === (workspaceIdentity?.trim() || null) &&
      state.plugins.some((plugin) => plugin.id === DESIGN_PLUGIN_ID && plugin.enabled),
  );
  const initializePlugin = useCallback(async () => {
    if (!probeEnabled || !chipTarget || !rpcReady) return;
    await pluginStore.getState().initialize({
      workspacePath: chipTarget.workspacePath,
      workspaceIdentity,
      pluginService: pluginManagementService,
    });
  }, [chipTarget, pluginManagementService, pluginStore, probeEnabled, rpcReady, workspaceIdentity]);
  useEffect(() => {
    void initializePlugin();
  }, [initializePlugin]);
  const confirm = useConfirmDialog();
  const pendingSelection = useRef<AbortController | null>(null);
  useLayoutEffect(
    () => () => {
      // 插件查询和安装提示属于发起的 tab/页面；切换后不能用旧结果导航或进入点选。
      pendingSelection.current?.abort();
      pendingSelection.current = null;
    },
    [chipTarget, isVisible, pageKey, pluginManagementService, workspaceIdentity],
  );
  const requestSelectMode = useCallback(async () => {
    if (!isVisible || !probeEnabled || pendingSelection.current) return;
    if (latestRef.current && latestRef.current.mode !== "off") {
      setModeRef.current?.("select");
      return;
    }
    const controller = new AbortController();
    pendingSelection.current = controller;
    try {
      await initializePlugin();
      if (controller.signal.aborted) return;
      const state = pluginStore.getState();
      if (!chipTarget || !rpcReady || state.error) {
        logger.warn("[browser-design] 无法读取 Design 插件状态", { rpcReady, error: state.error });
        toast(intl.formatMessage({ id: "browser.design.pluginCheckFailed" }), {
          variant: "warning",
        });
        return;
      }
      if (state.plugins.some((plugin) => plugin.id === DESIGN_PLUGIN_ID && plugin.enabled)) {
        setModeRef.current?.("select");
        return;
      }
      const confirmed = await confirm(
        {
          title: intl.formatMessage({ id: "browser.design.pluginRequired.title" }),
          description: intl.formatMessage({ id: "browser.design.pluginRequired.description" }),
          confirmLabel: intl.formatMessage({ id: "browser.design.pluginRequired.action" }),
          testId: "browser-design-plugin-required",
          showKeyboardHints: false,
        },
        controller.signal,
      );
      if (confirmed && !controller.signal.aborted) requestPluginStoreOpen(DESIGN_PLUGIN_ID);
    } finally {
      if (pendingSelection.current === controller) pendingSelection.current = null;
    }
  }, [
    chipTarget,
    confirm,
    initializePlugin,
    intl,
    isVisible,
    pluginStore,
    probeEnabled,
    rpcReady,
    setModeRef,
  ]);


  return { pluginEnabled, requestSelectMode };
}
