// 模型设置空态（spec: packages/ui/specs/model-provider-empty-state.md）。
//
// 为什么需要：预设/订阅卡清单于 2026-10-30 按用户裁决清空后，导航组恒空，
// `selectedNavItem` 恒为 null，Detail 的 null 分支渲染的是 loading 卡片——
// 新装用户在「模型设置」看到永久「加载中...」，把已完成的首刷误报成卡住。
// 这里只做展示与入口，不新建任何状态：点击按钮复用既有模板选择器开关。
import { PlusIcon } from "lucide-react";
import { Button } from "@/components/ui/button.js";
import { useACodeIntl } from "@/i18n/IntlProvider.js";

export function ModelProviderEmptyState({ onAddProvider }: { onAddProvider: () => void }) {
  const { intl } = useACodeIntl();
  return (
    <div
      data-testid="model-provider-empty-state"
      className="flex min-h-64 flex-col items-center justify-center gap-3 rounded-xl border border-border bg-surface p-8 text-center"
    >
      <div className="text-ui-lg font-semibold text-foreground">
        {intl.formatMessage({ id: "settings.modelProvider.empty" })}
      </div>
      <p className="max-w-md text-ui-base text-foreground-subtle">
        {intl.formatMessage({ id: "settings.modelProvider.emptyDescription" })}
      </p>
      <Button type="button" variant="default" onClick={onAddProvider}>
        <PlusIcon className="size-4" aria-hidden="true" />
        {intl.formatMessage({ id: "settings.modelProvider.addProviderAction" })}
      </Button>
    </div>
  );
}
