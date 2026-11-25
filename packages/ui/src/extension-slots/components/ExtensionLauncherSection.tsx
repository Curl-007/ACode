// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；B1-b 面（授权/激活确认/扩展日志行随后批）；
// 行样式复用 ACode 侧栏启动页按钮（无 SidePaneLauncherRow 组件，spec §8 适配差异）。
import { CircleAlertIcon, OctagonXIcon } from "lucide-react";
import { useACodeIntl } from "@/i18n/IntlProvider.js";
import { useExtensionLauncher } from "@/extension-slots/adapters/useExtensionSlots.js";
import { resolveExtensionIcon } from "@/extension-slots/components/extensionIcons.js";
import { resolveLocalizedText } from "@/extension-slots/domain/slotSelectors.js";
import type {
  ExtensionLauncherSectionProps,
  ExtensionProblem,
} from "@/extension-slots/contract.js";

const STATE_LABEL_IDS: Record<string, string> = {
  failed: "extensions.state.failed",
  invalid: "extensions.state.invalid",
  incompatible: "extensions.state.incompatible",
};

/**
 * 启动页「扩展」分区。不依赖会话。
 * 顺序：「扩展已停止」→ 视图条目（点击打开扩展视图标签）→ 问题行（failed / invalid / incompatible）。
 * 条目与问题行来自 Window Host 的静态表，扩展进程停止时照常显示；此时视图条目显示「扩展已停止」，
 * 操作改为重新加载。没有任何要显示的行时整个分区不渲染。
 */
export function ExtensionLauncherSection(props: ExtensionLauncherSectionProps) {
  const { intl, locale } = useACodeIntl();
  const model = useExtensionLauncher(props);
  if (!model || (!model.stopped && model.problems.length === 0 && model.views.length === 0)) {
    return null;
  }
  const openView = model.openView;
  const reload = model.reload;
  const stoppedLabel = intl.formatMessage({ id: "extensions.launcher.stopped" });
  const reloadLabel = intl.formatMessage({ id: "extensions.launcher.reload" });
  const describeProblem = (entry: ExtensionProblem) =>
    entry.path
      ? intl.formatMessage(
          { id: "extensions.state.reasonWithPath" },
          { path: entry.path, reason: entry.reason ?? "" },
        )
      : (entry.reason ?? "");
  return (
    <section className="min-w-0" data-testid="side-pane-extensions">
      <h2 className="pb-2 pl-2 text-ui-base font-semibold text-foreground">
        {intl.formatMessage({ id: "extensions.launcher.title" })}
      </h2>
      <div className="side-pane-open-tab-list flex w-full flex-col gap-2">
        {model.stopped ? (
          <button
            type="button"
            className="side-pane-open-tab-button flex h-12 min-w-0 items-center gap-3 rounded-xl bg-surface px-3 text-ui-base font-medium text-foreground hover:bg-surface-hover"
            data-testid="side-pane-extensions-stopped"
            onClick={reload ?? undefined}
          >
            <OctagonXIcon className="size-4 text-foreground-subtle" />
            <span className="min-w-0 flex-1 truncate text-left">{stoppedLabel}</span>
            <span className="shrink-0 text-ui-sm text-foreground-subtle">{reloadLabel}</span>
          </button>
        ) : null}
        {model.views.map((view) => {
          const Icon = resolveExtensionIcon(view.icon);
          return (
            <button
              key={view.itemId}
              type="button"
              data-testid="side-pane-extension-view-item"
              data-extension-item={view.itemId}
              title={view.hostStopped ? stoppedLabel : view.tooltip}
              className="side-pane-open-tab-button flex h-12 min-w-0 items-center gap-3 rounded-xl bg-surface px-3 text-ui-base font-medium text-foreground hover:bg-surface-hover"
              onClick={
                view.hostStopped
                  ? (reload ?? undefined)
                  : openView
                    ? () => openView(view.viewId)
                    : undefined
              }
            >
              <Icon className="size-4 text-foreground-subtle" />
              <span className="min-w-0 flex-1 truncate text-left">
                {resolveLocalizedText(view.title, locale)}
              </span>
              {view.hostStopped ? (
                <span className="shrink-0 text-ui-sm text-foreground-subtle">{stoppedLabel}</span>
              ) : null}
            </button>
          );
        })}
        {model.problems.map((entry) => (
          <div
            key={entry.pluginId}
            data-testid="side-pane-extension-problem"
            title={describeProblem(entry)}
            className="flex min-h-12 min-w-0 items-center gap-3 rounded-xl bg-surface px-3 py-2 text-ui-base text-foreground-subtle"
          >
            <CircleAlertIcon className="size-4 shrink-0" />
            <span className="min-w-0 flex-1 truncate text-left">{entry.name}</span>
            <span className="shrink-0 text-ui-sm">
              {intl.formatMessage({ id: STATE_LABEL_IDS[entry.state] ?? "extensions.state.failed" })}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}
