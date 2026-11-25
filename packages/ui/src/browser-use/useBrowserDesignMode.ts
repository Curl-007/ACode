// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename; chips reconciliation split into useBrowserDesignChips.ts;
// preview-protocol unwrap removed (file:// direct); global plugin store instead of scoped factory.
// See packages/ui/specs/browser-design-mode-port.md.
import { useCallback, useEffect, useRef, useState } from "react";
import type { IFileService } from "@acode/services";
import {
  DESIGN_PAGE_LIMITS,
  type DesignInteractionMode,
  type DesignPageInfo,
  type DesignPageSignals,
  type DesignRuntimeCommand,
  type DesignRuntimeEvent,
  type DesignSelectedElement,
  type PageElementRect,
} from "@acode/design-runtime";
import { toDesignPageKey } from "@/browser-use/browserDesignProperties.js";
import {
  useBrowserDesignRuntime,
  type DesignRuntimeWebview,
} from "@/browser-use/useBrowserDesignRuntime.js";
import { useBrowserDesignSourceWriter } from "@/browser-use/useBrowserDesignSourceWriter.js";


// 设计工具的状态 owner（docs/browser-use/2026-11-03-browser-design-mode-spec.md）：每个浏览器 tab 一份。
// 选中集合以页面运行时上报的为准（宿主只镜像）；选中的元素作为网页元素引用进输入框；
// 属性面板改的数值经 useBrowserDesignSourceWriter 直接写回源文件，撤销也在那里。

import { useBrowserDesignChips, type DesignChipTarget } from "@/browser-use/useBrowserDesignChips.js";
import { useBrowserDesignPanelActions } from "@/browser-use/useBrowserDesignPanelActions.js";
import { useBrowserDesignWriteSync } from "@/browser-use/useBrowserDesignWriteSync.js";
import { useBrowserDesignPluginGate } from "@/browser-use/useBrowserDesignPluginGate.js";

export type { DesignChipTarget } from "@/browser-use/useBrowserDesignChips.js";

function isLocalPage(url: string): boolean {
  try {
    // Modified by ACode: 无预览协议包装，内置浏览器直接加载 file://（browser-design-mode-port.md §3.2）
    const { hostname, protocol } = new URL(url);
    return (
      protocol === "file:" ||
      hostname === "localhost" ||
      hostname === "127.0.0.1" ||
      hostname === "[::1]"
    );
  } catch {
    return false;
  }
}

/**
 * 设计工具自动出现的条件：页面带 `data-acode-design`；或是本机页面（file:// / localhost）且有
 * :root CSS 变量、data-variant 方案或 section.slide。普通网站很多也声明 :root 变量，所以只对本机页面看这几项。
 */
export function shouldAutoShowDesignTools(signals: DesignPageSignals, pageUrl: string): boolean {
  if (signals.isDesignDocument) return true;
  return (
    isLocalPage(pageUrl) &&
    (signals.cssVariableNames.length > 0 || signals.variants.length > 0 || signals.slideCount > 0)
  );
}

const selectorOf = (selection: DesignSelectedElement) => selection.element.selector ?? "";

export function useBrowserDesignMode({
  captureElement,
  chipTarget,
  currentUrl,
  fileService,
  onSelectModeStart,
  isVisible,
  probeEnabled,
  remoteSessionId,
  workspaceIdentity,
  webview,
  webviewGeneration,
}: {
  /** 按视口 rect 由 main 取帧裁剪；宿主不支持时为 undefined，引用只带文字 */
  captureElement?: (rect: PageElementRect) => Promise<ArrayBuffer | null>;
  /** 没有 workspace（Agent tab 等）时为 null，点选不进输入框 */
  chipTarget: DesignChipTarget | null;
  currentUrl: string;
  /** 写回本机源文件用的文件服务（file:// 一律走本机） */
  fileService: IFileService | undefined;
  /** 进入点选前回调，宿主据此取消正在进行的元素 chip 选择（两者都拦截页面点击） */
  onSelectModeStart?: () => void;
  isVisible: boolean;
  probeEnabled: boolean;
  remoteSessionId?: string | null;
  workspaceIdentity?: string;
  webview: DesignRuntimeWebview | null;
  webviewGeneration: number;
}) {
  const pageKey = toDesignPageKey(currentUrl);
  // Design 插件门禁（启用判定 + 未启用确认窗）在 useBrowserDesignPluginGate（400 行治理拆分）。
  // latest/setMode 在下方声明，经 ref 容器惰性读（与上游 latest-ref 模式一致）。
  const gateLatestRef = useRef<{ mode: string } | null>(null);
  const gateSetModeRef = useRef<((next: "off" | "select") => void) | null>(null);
  const { pluginEnabled, requestSelectMode } = useBrowserDesignPluginGate({
    chipTarget,
    isVisible,
    pageKey,
    latestRef: gateLatestRef,
    probeEnabled,
    remoteSessionId,
    setModeRef: gateSetModeRef,
    workspaceIdentity,
  });
  const [signals, setSignals] = useState<{ pageKey: string; signals: DesignPageSignals } | null>(
    null,
  );
  const [mode, setModeState] = useState<DesignInteractionMode>("off");
  const [panelOpen, setPanelOpen] = useState(false);
  const [pageInfo, setPageInfo] = useState<DesignPageInfo | null>(null);
  const [selections, setSelections] = useState<readonly DesignSelectedElement[]>([]);
  const [variablePreview, setVariablePreviewState] = useState<Record<string, string>>({});
  const [variant, setVariantState] = useState<string | null>(null);
  const [slide, setSlide] = useState({ index: 0, count: 0 });

  const autoToolsVisible =
    signals?.pageKey === pageKey && shouldAutoShowDesignTools(signals.signals, currentUrl);
  // 设计稿页面（设计产物）才出设计工具行、深色画布、方案和翻页
  const toolsVisible = probeEnabled && pluginEnabled && autoToolsVisible;
  // 人类 tab 的「选择元素」在任何页面上都是这套点选（11-06 统一，取代原来的元素选择器）：
  // 普通网页开着点选时也装运行时，调整面板按页面能不能写回决定可改还是只读
  const runtimeActive = pluginEnabled && (toolsVisible || (probeEnabled && mode !== "off"));

  // 异步回调（注入完成、截图回来、写回完成）读最新值，不依赖闭包里的旧 state
  const latest = useRef({ mode, selections, variablePreview, variant, pageKey, toolsVisible });
  latest.current = { mode, selections, variablePreview, variant, pageKey, toolsVisible };
  gateLatestRef.current = latest.current;
  gateLatestRef.current = latest.current;
  const runRef = useRef<((command: DesignRuntimeCommand) => Promise<unknown>) | null>(null);
  const runLatest = useCallback(
    (command: DesignRuntimeCommand) => runRef.current?.(command) ?? Promise.resolve(null),
    [],
  );

  const pushVariables = useCallback(
    (values: Record<string, string>) => {
      latest.current.variablePreview = values;
      setVariablePreviewState(values);
      void runLatest({ type: "set-css-variables", values });
    },
    [runLatest],
  );
  const setVariablePreview = useCallback(
    (name: string, value: string | null) => {
      const next = { ...latest.current.variablePreview };
      if (value === null) delete next[name];
      else next[name] = value;
      pushVariables(next);
    },
    [pushVariables],
  );

  const writer = useBrowserDesignSourceWriter({
    fileService,
    pageKey,
    pageUrl: currentUrl,
    run: runLatest,
    setVariablePreview,
  });
  const { checkWritable } = writer;

  // chips 对账/截图队列在 useBrowserDesignChips（400 行治理拆分，语义不变）。
  const { reconcileChips, detachChips, resetChipQueue } = useBrowserDesignChips({
    captureElement,
    chipTarget,
    latest,
    runLatest,
  });

  // 写回可行性检查/写回后重读在 useBrowserDesignWriteSync（400 行治理拆分，语义不变）。
  const {
    writable,
    textWritable,
    sourceUnreadable,
    resetWritable,
    applySelections,
    commitElements,
    undo,
    redo,
  } = useBrowserDesignWriteSync({
    checkWritable,
    latest,
    reconcileChips,
    runLatest,
    setPanelOpen,
    setSelections,
    writer,
  });
  const { commitVariable, isOwnWrite } = writer;

  const handleEvent = useCallback(
    (event: DesignRuntimeEvent) => {
      switch (event.type) {
        case "selection-changed":
          applySelections(event.selections);
          return;
        case "slide-changed":
          setSlide({ index: event.index, count: event.count });
          return;
        case "mode-changed":
          // 页面里按 Esc 退出点选
          if (event.mode === "off") {
            setModeState("off");
            setPanelOpen(false);
            void runLatest({ type: "set-selection", selectors: [] });
            detachChips();
          }
          return;
        case "stage-changed":
          // resize 后舞台判断变了：宿主的外框与 webview 底色跟着页面走（!3450 CR-02）
          setPageInfo((info) => (info ? { ...info, stageBackdrop: event.stageBackdrop } : info));
          return;
      }
    },
    [applySelections, detachChips, runLatest],
  );

  const lastInstalledKeyRef = useRef<string | null>(null);
  const handleInstalled = useCallback(
    (info: DesignPageInfo) => {
      setPageInfo(info);
      setSlide({ index: info.currentSlide, count: info.slideCount });
      const run = runRef.current;
      const state = latest.current;
      const infoKey = toDesignPageKey(info.pageUrl);
      const switchedPage =
        lastInstalledKeyRef.current !== null && lastInstalledKeyRef.current !== infoKey;
      const samePage = lastInstalledKeyRef.current === infoKey;
      // 新文档：之前排队的对账（可能卡在旧文档的命令上）全部作废
      resetChipQueue();
      lastInstalledKeyRef.current = infoKey;
      // 刷新后源码就是事实：之前的变量预览值要么已经写进源码，要么被别人改掉了，都不再盖在页面上
      latest.current.variablePreview = {};
      setVariablePreviewState({});
      // 换到另一个页面：退出点选、收起面板、方案复位，和进新页面时一样从头开始（!3548 CR-01）
      if (switchedPage) {
        latest.current.mode = "off";
        latest.current.variant = null;
        setModeState("off");
        setPanelOpen(false);
        setVariantState(null);
      }
      // 换了页面：宿主侧的选中一起清掉，免得之后刷新这个新页面时把旧页面的选择器推回去（!3548 第二轮 CR-01）
      // 兜底：换页时不管还有没有选中都解绑引用、复位一次性提示。正常路径到不了这里——退出点选的各条路径
      // （setMode、mode-changed、运行时卸下、pageKey 换页）都已先调 detachChips；这里只防将来改动漏掉（!3548 第七轮）
      if (!samePage) detachChips();
      if (!samePage && state.selections.length > 0) {
        latest.current.selections = [];
        setSelections([]);
        resetWritable();
      }
      if (!run) return;
      void run({ type: "set-mode", mode: state.mode });
      if (state.variant !== null) void run({ type: "set-variant", variant: state.variant });
      // 同一页面刷新（如 Agent 改了文件）后按选择器恢复选中；换了页面就清空
      // （运行时同版本复用时页面里可能还留着宿主已不认识的选中，比如浏览器视图重挂后，这里一并清掉）
      if (samePage && state.selections.length > 0) {
        void run({ type: "set-selection", selectors: state.selections.map(selectorOf) });
      } else {
        void run({ type: "set-selection", selectors: [] });
      }
    },
    [detachChips, resetChipQueue],
  );

  const handleSignals = useCallback((next: DesignPageSignals, url: string) => {
    setSignals({ pageKey: toDesignPageKey(url), signals: next });
  }, []);

  const { run } = useBrowserDesignRuntime({
    active: runtimeActive,
    onEvent: handleEvent,
    onInstalled: handleInstalled,
    onSignals: handleSignals,
    probeEnabled: probeEnabled && pluginEnabled,
    webview,
    webviewGeneration,
  });
  runRef.current = run;

  // 运行时卸下（离开设计稿且不在点选）时页面已由 dispose 还原，宿主侧的临时状态一起清掉
  useEffect(() => {
    if (runtimeActive) return;
    setModeState("off");
    setPanelOpen(false);
    setSelections([]);
    latest.current.selections = [];
    setVariablePreviewState({});
    setVariantState(null);
    setPageInfo(null);
    lastInstalledKeyRef.current = null;
    detachChips();
  }, [detachChips, runtimeActive]);

  const setMode = useCallback(
    (next: DesignInteractionMode) => {
      const target = latest.current.mode === next ? "off" : next;
      // 进点选时不开面板，选中元素后才出来（11-05 用户反馈：没选中时面板是空的，还挡画板）
      if (target !== "off") onSelectModeStart?.();
      setModeState(target);
      void run({ type: "set-mode", mode: target });
      if (target === "off") {
        // 退出点选 = 退出设计模式：面板一起收起（11-05 反馈）
        setPanelOpen(false);
        void run({ type: "set-selection", selectors: [] });
        detachChips();
      }
    },
    [detachChips, onSelectModeStart, run],
  );

  gateSetModeRef.current = setMode;

  gateSetModeRef.current = setMode;

  const stopSelecting = useCallback(() => {
    if (latest.current.mode !== "off") setMode("select");
  }, [setMode]);

  // 单页应用换路由（pushState、前进后退）不会重新注入运行时：地址一换也按换页处理，退出点选（!3548 第三轮）
  const lastPageKeyRef = useRef(pageKey);
  useEffect(() => {
    // 取地址失败时会短暂退回 about:blank（导航途中、guest 重附）：不当成换页，免得同一页面重附时误退出
    if (lastPageKeyRef.current === pageKey || pageKey.startsWith("about:")) return;
    lastPageKeyRef.current = pageKey;
    stopSelecting();
  }, [pageKey, stopSelecting]);

  const selectParent = useCallback(() => {
    void run({ type: "select-parent" });
  }, [run]);

  // 面板预览/提交与方案/翻页动作在 useBrowserDesignPanelActions（400 行治理拆分，语义不变）。
  const {
    previewStyle,
    commitText,
    commitStyle,
    tweakControls,
    previewVariable,
    commitVariable: commitVariableValue,
    setVariant,
    goToSlide,
  } = useBrowserDesignPanelActions({
    commitElements,
    commitVariable,
    latest,
    pageInfo,
    run,
    runLatest,
    setSlide,
    setVariablePreview,
    setVariantState,
    slide,
  });

  return {
    toolsVisible,
    mode,
    requestSelectMode,
    stopSelecting,
    pageInfo,
    panelOpen,
    setPanelOpen,
    selections,
    /** 选中的元素都能写回源码；null 表示没选中或还在查 */
    writable,
    sourceUnreadable,
    /** 文字能在面板里改：单选、源码里只含文字、没被截断 */
    textWritable:
      textWritable && (selections.at(-1)?.editable.text ?? "").length < DESIGN_PAGE_LIMITS.longText,
    commitText,
    canWriteSource: writer.canWrite,
    /** 自动刷新问：这次主 HTML 变化是不是这个 tab 自己写的（只认本 tab 的写入） */
    isOwnSourceWrite: isOwnWrite,
    sourceFileName: writer.fileName,
    selectParent,
    previewStyle,
    commitStyle,
    tweakControls,
    variablePreview,
    previewVariable,
    commitVariable: commitVariableValue,
    undo,
    redo,
    variant,
    setVariant,
    slide,
    goToSlide,
  };
}

export type BrowserDesignModeController = ReturnType<typeof useBrowserDesignMode>;
