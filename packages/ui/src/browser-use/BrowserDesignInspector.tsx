// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: split from BrowserDesignInspector.tsx (400-line gate); semantics unchanged.
// See packages/ui/specs/browser-design-mode-port.md.
import { type KeyboardEvent as ReactKeyboardEvent } from "react";
import { ArrowUpToLine, X } from "lucide-react";
import {
  TID_BROWSER_DESIGN_INSPECTOR,
  TID_BROWSER_DESIGN_INSPECTOR_CLOSE,
  TID_BROWSER_DESIGN_SELECT_PARENT,
} from "@acode/shared";
import {
  ColorField,
  NumberField,
  type PaletteColor,
  type Translate,
} from "@/browser-use/BrowserDesignFields.js";
import {
  ElementProperties,
  Section,
  SourceStatus,
  pagePalette,
} from "@/browser-use/BrowserDesignInspectorParts.js";
import type { BrowserDesignModeController } from "@/browser-use/useBrowserDesignMode.js";
import { Button } from "@/components/ui/button.js";
import { useACodeIntl } from "@/i18n/IntlProvider.js";

// 画布右上的属性面板（browser-design-mode-port.md）：上半是选中元素属性（ElementProperties 在
// BrowserDesignInspectorParts.tsx，400 行治理拆分），下半是页面变量。状态在 useBrowserDesignMode。

function PageVariables({
  design,
  palette,
  t,
}: {
  design: BrowserDesignModeController;
  palette: readonly PaletteColor[];
  t: Translate;
}) {
  const disabled = !design.canWriteSource;
  return (
    <Section title={t("browser.design.variables")}>
      {design.tweakControls.length === 0 ? (
        <p className="text-ui-xs text-foreground-subtle">{t("browser.design.variables.empty")}</p>
      ) : (
        design.tweakControls.map((control) => {
          const preview = design.variablePreview[control.id];
          const name = control.id.replace(/^--/u, "");
          return (
            <div key={control.id} className="flex flex-col gap-1">
              <span
                className="truncate font-mono text-ui-xs text-foreground-subtle"
                title={control.id}
              >
                {name}
              </span>
              {control.type === "color" ? (
                <ColorField
                  dataAttribute={{ "data-design-variable": control.id }}
                  disabled={disabled}
                  label={name}
                  palette={palette}
                  t={t}
                  value={preview ?? String(control.value)}
                  onCommit={(value) => void design.commitVariable(control.id, value)}
                  onPreview={(value) => design.previewVariable(control.id, value)}
                />
              ) : (
                <NumberField
                  dataAttribute={{ "data-design-variable": control.id }}
                  disabled={disabled}
                  label={name}
                  min={Number.NEGATIVE_INFINITY}
                  step={control.step}
                  suffix={control.unit}
                  value={preview === undefined ? control.value : Number.parseFloat(preview)}
                  onCommit={(value) => void design.commitVariable(control.id, value)}
                  onPreview={(value) => design.previewVariable(control.id, value)}
                />
              )}
            </div>
          );
        })
      )}
    </Section>
  );
}

export function BrowserDesignInspector({ design }: { design: BrowserDesignModeController }) {
  const { intl } = useACodeIntl();
  const t: Translate = (id, values) => intl.formatMessage({ id }, values);
  const palette = pagePalette(design.tweakControls);
  const { selections } = design;
  const primary = selections.at(-1);
  const title =
    selections.length > 1
      ? t("browser.design.inspector.selectedCount", { count: String(selections.length) })
      : primary
        ? t(`browser.design.edit.kind.${primary.kind}`)
        : t("browser.design.inspector.title");
  const titleHint = primary
    ? primary.element.accessibleName || primary.element.text || primary.element.tagName
    : title;
  // 字段里还有没提交的输入时，Cmd/Ctrl + Z 是撤销打字，交给浏览器；回车提交后焦点还在字段上，这时撤销的是写回
  const onKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    const target = event.target as HTMLElement;
    if (!(event.metaKey || event.ctrlKey) || event.altKey || event.key.toLowerCase() !== "z")
      return;
    if (target.dataset.designDraft === "true") return;
    event.preventDefault();
    void (event.shiftKey ? design.redo() : design.undo());
  };
  return (
    <aside
      aria-label={t("browser.design.inspector.title")}
      // 半屏等窄画布（< 720px）面板收窄到 192px，少挡画板（11-05 反馈）
      className="absolute top-3 right-3 z-20 flex max-h-[calc(100%-1.5rem)] w-64 flex-col overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-lg @max-[720px]/browser-canvas:w-48"
      data-testid={TID_BROWSER_DESIGN_INSPECTOR}
      data-selected-count={selections.length}
      tabIndex={-1}
      onKeyDown={onKeyDown}
    >
      <div className="flex h-10 shrink-0 items-center gap-1 border-b border-border pr-1.5 pl-3 @max-[720px]/browser-canvas:pl-2">
        <span className="min-w-0 flex-1 truncate text-ui-base font-semibold" title={titleHint}>
          {title}
        </span>
        {primary ? (
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            aria-label={t("browser.design.edit.parent")}
            data-testid={TID_BROWSER_DESIGN_SELECT_PARENT}
            title={t("browser.design.edit.parent")}
            onClick={design.selectParent}
          >
            <ArrowUpToLine className="size-3.5" />
          </Button>
        ) : null}
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          aria-label={t("browser.design.inspector.close")}
          data-testid={TID_BROWSER_DESIGN_INSPECTOR_CLOSE}
          title={t("browser.design.inspector.close")}
          onClick={() => design.setPanelOpen(false)}
        >
          <X className="size-3.5" />
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {primary ? (
          <>
            <SourceStatus design={design} t={t} />
            <ElementProperties design={design} palette={palette} t={t} />
          </>
        ) : (
          <p className="px-3 py-3 text-ui-sm text-foreground-subtle">
            {t("browser.design.inspector.empty")}
          </p>
        )}
        <PageVariables design={design} palette={palette} t={t} />
      </div>
    </aside>
  );
}
