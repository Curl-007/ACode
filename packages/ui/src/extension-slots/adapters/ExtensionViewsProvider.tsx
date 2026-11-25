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

export interface ExtensionViewsProviderProps {
  /** 壳层打开（或聚焦）扩展视图标签：标题与图标由这里从静态表冻结。 */
  onOpenViewTab(tab: { viewId: string; title: string; icon?: string; appScoped?: true }): void;
  children: ReactNode;
}

/**
 * 视图打开入口提供方：
 * - openView（启动页条目）：按静态表取标题/图标，壳层打开标签；没有该视图时返回 false。
 * - 能力 views.open（扩展进程请 Renderer 打开）：订阅打开请求，打开后 ack 回执。
 */
export function ExtensionViewsProvider({ onOpenViewTab, children }: ExtensionViewsProviderProps) {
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

  const value = useMemo(() => ({ openView }), [openView]);
  return <ExtensionViewsContext.Provider value={value}>{children}</ExtensionViewsContext.Provider>;
}
