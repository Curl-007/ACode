// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；MCP App 卡片（上游 plugin-ui/components/PluginUiCard.tsx 的最小面）。
import { useLayoutEffect, useRef } from "react";
import { cn } from "@/components/lib/utils.js";
import { useACodeIntl } from "@/i18n/IntlProvider.js";
import type { McpAppCardSnapshot } from "@/plugin-ui/adapters/pluginUiCardPage.js";

export interface McpAppCardProps {
  snapshot: McpAppCardSnapshot;
  bind(node: HTMLElement): () => void;
  prefersBorder: boolean;
}

/**
 * 卡片只注册布局锚点：活的沙箱页面由窗口页面管理器持有，卡片卸载不销毁实例。
 * 错误态显示原因；加载态显示占位文字。
 */
export function McpAppCard({ snapshot, bind, prefersBorder }: McpAppCardProps) {
  const { intl } = useACodeIntl();
  const containerRef = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const node = containerRef.current;
    if (!node) return;
    return bind(node);
  }, [bind]);
  const showError = snapshot.phase === "error";
  return (
    <div
      ref={containerRef}
      data-testid="mcp-app-card"
      data-plugin-ui-phase={snapshot.phase}
      className={cn(
        "relative w-full overflow-hidden",
        prefersBorder && "rounded-lg border border-border bg-surface",
      )}
      style={{ height: `${snapshot.height}px` }}
    >
      {showError ? (
        <div className="flex h-full flex-col items-center justify-center gap-1 px-3 py-2 text-ui-sm text-foreground-subtle">
          <span>{intl.formatMessage({ id: "chat.toolCall.mcp.appUnavailable" })}</span>
          {snapshot.error ? (
            <span className="max-w-full truncate font-mono text-ui-xs">{snapshot.error}</span>
          ) : null}
        </div>
      ) : snapshot.phase === "loading" ? (
        <div className="flex h-full items-center justify-center px-3 py-2 text-ui-sm text-foreground-subtle">
          {intl.formatMessage({ id: "chat.toolCall.mcp.appLoading" })}
        </div>
      ) : null}
    </div>
  );
}
