// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；上游是独立侧栏标签，ACode 挂进开发者工具面板（见 B1-b 剩余批 spec）。
import { ScrollTextIcon } from "lucide-react";
import { useACodeIntl } from "@/i18n/IntlProvider.js";
import { useExtensionLogs } from "../adapters/useExtensionLogs.js";
import { ExtensionLogsPane } from "./ExtensionLogsPane.js";

/**
 * 扩展日志（docs/plugins/extension-host.md §16.8）的开发者工具分区。没有扩展门面（Web、手机远控）时整段不渲染；
 * 容器给固定高度，日志自己滚动，不把整页撑长。
 */
export function ExtensionLogsSection({ visible }: { visible: boolean }) {
  const { intl } = useACodeIntl();
  const model = useExtensionLogs();
  if (!model) return null;
  return (
    <section className="space-y-3" data-testid="developer-tools-extension-logs">
      <div className="flex items-center gap-2">
        <ScrollTextIcon className="size-4 text-foreground-subtle" aria-hidden="true" />
        <h3 className="text-ui-base font-semibold text-foreground">
          {intl.formatMessage({ id: "extensions.logs.title" })}
        </h3>
      </div>
      <div className="h-80 overflow-hidden rounded-md border border-border">
        <ExtensionLogsPane visible={visible} />
      </div>
    </section>
  );
}
