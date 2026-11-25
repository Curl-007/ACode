// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；B1-b 面（ack 回执/views.open 打开请求/草稿与通知随后批）。
import { useCallback, useEffect, useMemo, type ReactNode } from "react";
import { logger } from "@/logger.js";
import { useACodeIntl } from "@/i18n/IntlProvider.js";
import { ExtensionViewsContext } from "@/extension-slots/adapters/extensionViewsContext.js";
import {
  useExtensionsService,
  useExtensionViewsService,
  useExtensionSlotsState,
} from "@/extension-slots/adapters/useExtensionSlots.js";
import { findStaticView } from "@acode/shared/extension-host";
import { resolveLocalizedText } from "@/extension-slots/domain/slotSelectors.js";
import { useExtensionGrantRequests } from "@/extension-slots/adapters/useExtensionGrants.js";

export interface ExtensionViewsProviderProps {
  /** 壳层打开（或聚焦）扩展视图标签：标题与图标由这里从静态表冻结。 */
  onOpenViewTab(tab: { viewId: string; title: string; icon?: string; appScoped?: true }): void;
  /**
   * workbench.startDraft：开一个预填文字的新草稿（不自动发送）。
   * 返回 false 表示当前窗口不能新建草稿（例如只读工作区），Window Host 按失败回执。
   */
  onStartDraft?(request: {
    text: string;
    workspace?: { workspacePath: string; workspaceIdentity?: string };
  }): boolean;
  children: ReactNode;
}

/**
 * 视图打开入口提供方：
 * - openView（启动页条目）：按静态表取标题/图标，壳层打开标签；没有该视图时返回 false。
 * - 能力 views.open（扩展进程请 Renderer 打开）：订阅打开请求，打开后 ack 回执。
 */
export function ExtensionViewsProvider({
  onOpenViewTab,
  onStartDraft,
  children,
}: ExtensionViewsProviderProps) {
  const { locale } = useACodeIntl();
  const service = useExtensionsService();
  const viewsService = useExtensionViewsService();
  const { table } = useExtensionSlotsState(service, (state) => ({ table: state.table }));

  const openView = useCallback(
    (viewId: string): boolean => {
      const view = findStaticView(table, viewId);
      if (!view) return false;
      onOpenViewTab({
        viewId: view.id,
        title: resolveLocalizedText(view.title, locale) || view.id,
        ...(view.icon ? { icon: view.icon } : {}),
        ...(view.scope === "app" ? { appScoped: true as const } : {}),
      });
      return true;
    },
    [onOpenViewTab, table, locale],
  );

  // 能力 views.open 的打开请求：没有监听者时 Window Host 直接拒绝（host-unavailable）。
  useEffect(() => {
    if (!viewsService) return;
    const subscription = viewsService.onDynamicViewOpenRequests(undefined)((request) => {
      const ok = openView(request.viewId);
      void viewsService
        .ackViewOpen({
          requestId: request.requestId,
          ok,
          ...(ok ? {} : { error: `view is not declared: ${request.viewId}` }),
        })
        .catch((error: unknown) => {
          logger.lifecycle.warn("[extension-slots] view open ack failed", {
            message: error instanceof Error ? error.message : String(error),
          });
        });
    });
    return () => subscription.dispose();
  }, [viewsService, openView]);

  // 能力 workbench.startDraft 的请求：开预填草稿（与插件市场「试用」同一条新建任务路径），
  // 只写草稿不自动发送；窗口不能新建时回 ok=false，原因进回执。
  useEffect(() => {
    if (!viewsService) return;
    const subscription = viewsService.onDynamicDraftRequests(undefined)((request) => {
      let ok = false;
      let error: string | undefined;
      try {
        ok = onStartDraft
          ? onStartDraft({
              text: request.text,
              ...(request.workspace
                ? {
                    workspace: {
                      workspacePath: request.workspace.workspacePath,
                      ...(request.workspace.workspaceIdentity?.trim()
                        ? { workspaceIdentity: request.workspace.workspaceIdentity }
                        : {}),
                    },
                  }
                : {}),
            })
          : false;
        if (!ok) error = "this window cannot start a draft";
      } catch (cause) {
        error = cause instanceof Error ? cause.message : String(cause);
      }
      void viewsService
        .ackDraftRequest({
          requestId: request.requestId,
          ok,
          ...(error ? { error } : {}),
        })
        .catch((cause: unknown) => {
          logger.lifecycle.warn("[extension-slots] draft ack failed", {
            message: cause instanceof Error ? cause.message : String(cause),
          });
        });
    });
    return () => subscription.dispose();
  }, [viewsService, onStartDraft]);

  // 能力 grants.request：Window Host 请本窗口弹授权对话框（只挂这一处）。
  useExtensionGrantRequests();

  const value = useMemo(() => ({ openView }), [openView]);
  return <ExtensionViewsContext.Provider value={value}>{children}</ExtensionViewsContext.Provider>;
}
