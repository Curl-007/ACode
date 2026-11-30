// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: 只保留「面板全屏」这一个动词（上游 ToggleButton 还接管对话/浮窗形态）。
//
// 面板 tab 条右侧的全屏开关（spec: packages/ui/specs/side-pane-full-view.md）。
import { Maximize2Icon, Minimize2Icon } from "lucide-react";
import { Button } from "@/components/ui/button.js";
import { ControlHintTooltip } from "@/ControlHintTooltip.js";
import { useACodeIntl } from "@/i18n/IntlProvider.js";

export function SidePaneFullViewToggle({
  fullView,
  onToggle,
}: {
  fullView: boolean;
  onToggle: () => void;
}) {
  const { intl } = useACodeIntl();
  const label = intl.formatMessage({
    id: fullView ? "sidePane.fullView.exit" : "sidePane.fullView.enter",
  });
  return (
    <ControlHintTooltip title={label} side="bottom" align="end">
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className="rounded-lg [app-region:no-drag]"
        aria-label={label}
        aria-pressed={fullView}
        data-testid="side-pane-full-view-toggle"
        onClick={onToggle}
      >
        {fullView ? (
          <Minimize2Icon aria-hidden className="size-3.5" />
        ) : (
          <Maximize2Icon aria-hidden className="size-3.5" />
        )}
      </Button>
    </ControlHintTooltip>
  );
}
