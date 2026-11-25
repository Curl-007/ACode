// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: split from useBrowserDesignMode.ts (400-line gate); semantics unchanged.
// See packages/ui/specs/browser-design-mode-port.md §3.7.
import { useCallback, useMemo } from "react";
import {
  buildCssVariableTweakControls,
  DESIGN_PAGE_LIMITS,
  formatTweakValue,
  type DesignPageInfo,
  type DesignRuntimeCommand,
  type DesignSelectedElement,
} from "@acode/design-runtime";
import {
  DESIGN_STYLE_CSS_NAMES,
  type DesignStyleProperty,
} from "@/browser-use/browserDesignProperties.js";
import type { DesignElementEdit } from "@/browser-use/useBrowserDesignSourceWriter.js";
import type { DesignWriteResult } from "@/browser-use/useBrowserDesignSourceWriter.js";

// 属性面板的预览/提交动作与方案/翻页（从 useBrowserDesignMode 拆出，400 行治理）。
// 预览作用于全部选中元素；提交经写回器写源文件；状态 owner 仍在主 hook。

const selectorOf = (selection: DesignSelectedElement) => selection.element.selector ?? "";

export function useBrowserDesignPanelActions({
  commitElements,
  commitVariable,
  latest,
  pageInfo,
  run,
  runLatest,
  setSlide,
  setVariantState,
  setVariablePreview,
  slide,
}: {
  commitElements: (edits: readonly DesignElementEdit[]) => Promise<DesignWriteResult>;
  commitVariable: (name: string, value: string) => Promise<DesignWriteResult>;
  latest: { current: { selections: readonly DesignSelectedElement[] } };
  pageInfo: DesignPageInfo | null;
  run: (command: DesignRuntimeCommand) => Promise<unknown>;
  runLatest: (command: DesignRuntimeCommand) => Promise<unknown>;
  setVariantState: (next: string | null) => void;
  setSlide: (update: (current: { index: number; count: number }) => { index: number; count: number }) => void;
  setVariablePreview: (name: string, value: string | null) => void;
  slide: { index: number; count: number };
}) {
  // ---- 面板改值：预览作用于全部选中元素；提交写回源文件 ----
  const previewStyle = useCallback(
    (property: DesignStyleProperty, value: string) => {
      for (const selection of latest.current.selections) {
        void run({
          type: "set-element-properties",
          selector: selectorOf(selection),
          styles: { [DESIGN_STYLE_CSS_NAMES[property]]: value },
        });
      }
    },
    [run],
  );
  /**
   * 面板里改文字（单选、源码里只含文字）。页面读回的文字会被截到 DESIGN_PAGE_LIMITS.longText，
   * 截到上限的不让改：写回会用截断的值替换整段，尾部丢掉（!3450 CR-03）。
   */
  const commitText = useCallback(
    async (text: string) => {
      const primary = latest.current.selections.at(-1);
      if (!primary || latest.current.selections.length !== 1) return;
      if ((primary.editable.text ?? "").length >= DESIGN_PAGE_LIMITS.longText) return;
      if (text === primary.editable.text) return;
      void runLatest({ type: "set-element-text", selector: selectorOf(primary), text });
      await commitElements([{ selection: primary, text }]);
    },
    [commitElements, runLatest],
  );
  const commitStyle = useCallback(
    async (property: DesignStyleProperty, value: string) => {
      const items = latest.current.selections;
      if (items.length === 0) return;
      previewStyle(property, value);
      await commitElements(
        items.map((selection) => ({
          selection,
          styles: { [DESIGN_STYLE_CSS_NAMES[property]]: value },
        })),
      );
    },
    [commitElements, previewStyle],
  );

  const tweakControls = useMemo(
    () => buildCssVariableTweakControls(pageInfo?.cssVariables ?? []),
    [pageInfo],
  );
  const previewVariable = useCallback(
    (name: string, value: string | number) => {
      const control = tweakControls.find((item) => item.id === name);
      if (control) setVariablePreview(name, formatTweakValue(control, value));
    },
    [setVariablePreview, tweakControls],
  );
  const commitVariableValue = useCallback(
    async (name: string, value: string | number) => {
      const control = tweakControls.find((item) => item.id === name);
      if (!control) return;
      const formatted = formatTweakValue(control, value);
      setVariablePreview(name, formatted);
      // 写回失败时 writer 按这次读到的源码撤回预览
      await commitVariable(name, formatted);
    },
    [commitVariable, setVariablePreview, tweakControls],
  );

  const setVariant = useCallback(
    (next: string | null) => {
      setVariantState(next);
      void run({ type: "set-variant", variant: next });
    },
    [run],
  );

  const goToSlide = useCallback(
    (index: number) => {
      if (index < 0 || index >= slide.count) return;
      setSlide((current) => ({ ...current, index }));
      void run({ type: "go-to-slide", index });
    },
    [run, slide.count],
  );


  return {
    previewStyle,
    commitText,
    commitStyle,
    tweakControls,
    previewVariable,
    commitVariable: commitVariableValue,
    setVariant,
    goToSlide,
  };
}
