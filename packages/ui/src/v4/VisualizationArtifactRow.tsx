// 对话内可视化卡片（::visualize → artifactRow html）的沙箱渲染组件。
//
// 安全模型（specs/gen-ui-visualize-card.md 核心决策）纯逻辑都放在
// lib/visualizationSandbox.ts（可单测）：iframe 只开 allow-scripts、绝无
// allow-same-origin；srcdoc 自带 CSP（connect-src 'none'）；高度上报走
// postMessage 且父侧校验 event.source === iframe.contentWindow。仓库「禁止 iframe」
// 纪律（WorkflowArtifactBody）针对的是 allow-same-origin 逃逸组合，本卡片不触碰。
//
// 字节缓存只放组件 ref：artifactRow 是投影行，虚拟列表会复挂载；命中缓存不再
// 发 RPC，也不进全局 store（投影全量补拉的教训见 renderer-memory-budget.md）。
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChartColumnIcon, Maximize2Icon, RotateCcwIcon, XIcon } from "lucide-react";
import { TID_V4_ROW, testId } from "@acode/shared";
import type { ArtifactRow } from "@acode/shared/acode-protocol-v4";
import { cn } from "@/components/lib/utils.js";
import { Button } from "@/components/ui/button.js";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog.js";
import { useOptionalPlatform } from "@/hooks/usePlatform.js";
import { useACodeIntl } from "@/i18n/IntlProvider.js";
import { logger } from "@/logger.js";
import {
  createEmbeddedContentFocusTracker,
  reportEmbeddedEditableFocus,
} from "@/lib/embeddedContentFocus.js";
import {
  buildVisualizationSandboxDocument,
  fetchVisualizationFragment,
  parseVisualizationArtifactRef,
  readVisualizationThemeTokens,
  VISUALIZATION_IFRAME_SANDBOX,
  type ReadVisualizationChunk,
} from "@/lib/visualizationSandbox.js";
import { resolveVisualizationVendorRuntimeFromDocument } from "@/lib/visualizationVendor.js";
import type { ConversationRowRenderContext } from "@/v4/conversationRowContext.js";

/**
 * 宿主未注入读取通道（静态回放视图等）时的兜底：直接拒绝 → loadFailed 降级卡
 * （可见、可重试），不静默假成功。正常会话链路由 SessionPane 注入
 * rowContext.readVisualization（v4 conversationVisualizationRead）。
 */
const readVisualizationUnavailable: ReadVisualizationChunk = () =>
  Promise.reject(new Error("fault.visualization.readUnavailable"));

/** 首次高度上报前的初始高度（也用于重载时复位，避免闪出上一次的高度）。 */
const INITIAL_IFRAME_HEIGHT_PX = 240;
const MAX_REPORTED_HEIGHT_PX = 20_000;

type VisualizationLoadState =
  | { phase: "loading" }
  | { phase: "ready"; fragment: string }
  | { phase: "failed" }
  | { phase: "oversized" };

/**
 * 与 ConversationRowView.RowShell 同构的行壳。不复用那个本地组件是刻意的：
 * ConversationRowView 要 import 本组件做 artifactRow 分派，反向再取壳会构成模块
 * 循环依赖（仓库纪律禁止）；这里保持同样的 data-row-id / TID_V4_ROW 行标记。
 */
function VisualizationRowShell({
  rowId,
  className = "",
  children,
}: {
  rowId: number;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      data-row-id={rowId}
      data-testid={testId(TID_V4_ROW, String(rowId))}
      className={cn(className)}
    >
      {children}
    </div>
  );
}

export const VisualizationArtifactRow = memo(function VisualizationArtifactRow({
  row,
  context,
}: {
  row: ArtifactRow;
  context: ConversationRowRenderContext;
}) {
  const { intl } = useACodeIntl();
  // 可编辑焦点上报走平台桥（桌面 main 台账）；Web/静态回放无桥即 no-op。
  const platform = useOptionalPlatform();
  // parseVisualizationArtifactRef 每次调用都返回全新的 { sessionId, name } 对象字面量，
  // 引用天然不稳定。裸放进渲染体会让读取 effect 的依赖数组每轮 Object.is 不等 → effect
  // 每次渲染都重跑 → cleanup 中断在途 conversationVisualizationRead + setState(loading)
  // 触发下一次渲染，形成没有不动点的活锁：iframe 永远停在 loading、字节缓存永不填充、
  // RPC 以渲染速率无界洪泛。用 useMemo 键在稳定原语 row.ref 上，依赖才有不动点。
  // 依据：specs/gen-ui-visualize-card.md「读取 effect 的收敛纪律」。
  const identity = useMemo(() => parseVisualizationArtifactRef(row.ref), [row.ref]);
  // 本地钉版渲染库运行态（lib/visualizationVendor.ts）：桌面生产 file: 页面把片段里
  // 的 `visualization-vendor/<file>` 引用重写为 acode-viz-vendor: scheme URL，http(s)
  // 页面（Web / 桌面 dev）保持相对路径经 base 继承解析。document.baseURI 在组件生命
  // 周期内不变，空依赖数组即有不动点，不会扰动读取 effect 的收敛纪律。
  const vendorRuntime = useMemo(() => resolveVisualizationVendorRuntimeFromDocument(), []);
  const wide = row.meta?.visualization?.mode === "wide";
  const cardLabel = intl.formatMessage({ id: "chat.visualize.card" });
  const title = row.displayName.trim() || cardLabel;
  const wideLabel = intl.formatMessage({ id: "chat.visualize.wide" });
  const loadFailedLabel = intl.formatMessage({ id: "chat.visualize.loadFailed" });
  const retryLabel = intl.formatMessage({ id: "chat.visualize.retry" });
  const oversizedLabel = intl.formatMessage({ id: "chat.visualize.oversized" });
  const expandLabel = intl.formatMessage({ id: "chat.visualize.expand" });
  const collapseLabel = intl.formatMessage({ id: "chat.visualize.collapse" });

  const containerRef = useRef<HTMLDivElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const fragmentCacheRef = useRef<{ key: string; fragment: string } | null>(null);
  const [state, setState] = useState<VisualizationLoadState>({ phase: "loading" });
  const [retryCount, setRetryCount] = useState(0);
  const [height, setHeight] = useState(INITIAL_IFRAME_HEIGHT_PX);
  const [themeVariables, setThemeVariables] = useState("");
  // 放大视图（上游 GenUiCard 的 expand 面）：同一片段在 Dialog 里以 85vh 重挂一次。
  // 内联 iframe 在放大期间卸载（避免同一片段两套定时器/动画并行），收起后按缓存字节
  // 直接重建，不再发 conversationVisualizationRead。
  const [expanded, setExpanded] = useState(false);
  const expandButtonRef = useRef<HTMLButtonElement | null>(null);

  const cacheKey = identity ? `${identity.sessionId}/${identity.name}` : null;
  // 通道：宿主注入的 rowContext.readVisualization（SessionPane 已接线）；
  // 缺席时直接拒绝 → loadFailed 降级卡，不会静默假成功。
  const readChunk: ReadVisualizationChunk =
    context.readVisualization ?? readVisualizationUnavailable;

  useEffect(() => {
    if (!identity || cacheKey === null) return;
    const cached = fragmentCacheRef.current;
    if (cached && cached.key === cacheKey) {
      setState({ phase: "ready", fragment: cached.fragment });
      return;
    }
    const controller = new AbortController();
    let cancelled = false;
    setState({ phase: "loading" });
    void fetchVisualizationFragment(readChunk, identity, controller.signal).then(
      (result) => {
        if (cancelled) return;
        if ("oversized" in result) {
          setState({ phase: "oversized" });
          return;
        }
        fragmentCacheRef.current = { key: cacheKey, fragment: result.fragment };
        setState({ phase: "ready", fragment: result.fragment });
      },
      (error: unknown) => {
        if (cancelled) return;
        setState({ phase: "failed" });
        logger.warn("[v4-visualization] failed to read visualization fragment", {
          error: error instanceof Error ? error.message : String(error),
          name: identity.name,
        });
      },
    );
    return () => {
      // 卸载即中断在途分块，不让滚动出视口的行继续占用 IPC。
      cancelled = true;
      controller.abort();
    };
    // 依赖全是稳定项：cacheKey 是字符串、identity 已 useMemo 键在 row.ref（见渲染体注释）、
    // readChunk 随 rowContext 引用稳定（宿主 memo 依赖）、retryCount 是显式重试信号。
    // 任一漂移都会让读取 effect 重跑并 abort 在途读，务必保持收敛。
  }, [cacheKey, identity, readChunk, retryCount]);

  // 主题 token：从卡片容器 computed style 取值；dark class 翻转不改变本组件 props，
  // 用根元素 class/style 的 MutationObserver 捕获主题切换后重新读取。
  useEffect(() => {
    const readTokens = () => {
      const element = containerRef.current;
      if (element) setThemeVariables(readVisualizationThemeTokens(element));
    };
    readTokens();
    if (typeof MutationObserver !== "function") return;
    const observer = new MutationObserver(readTokens);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "style"],
    });
    return () => observer.disconnect();
  }, []);

  // 高度上报：只接受来自本卡 iframe 的消息（event.source 校验），消息体不合法即丢弃。
  useEffect(() => {
    const handler = (event: MessageEvent) => {
      if (event.source !== iframeRef.current?.contentWindow) return;
      const data = event.data as { type?: unknown; height?: unknown } | null;
      if (typeof data !== "object" || data === null || data.type !== "acode-viz-height") return;
      if (typeof data.height !== "number" || !Number.isFinite(data.height) || data.height < 0) {
        return;
      }
      setHeight(Math.min(Math.ceil(data.height), MAX_REPORTED_HEIGHT_PX));
    };
    window.addEventListener("message", handler);
    return () => window.removeEventListener("message", handler);
  }, []);

  // 可编辑焦点让路（spec: packages/desktop/specs/embedded-content-focus-yield.md）：
  // sandbox iframe 内容对宿主不可穿透，焦点落在 iframe 元素上即保守视为可编辑，
  // 变化才上报 main 台账（去抖收敛），main 据此摘挂冲突的菜单 accelerator。
  // 桥缺席（Web/静态回放）时 reportEmbeddedEditableFocus 静默 no-op。
  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;
    const tracker = createEmbeddedContentFocusTracker({
      root,
      report: (focused) => reportEmbeddedEditableFocus(platform, focused),
    });
    return () => tracker.dispose();
  }, [platform]);

  const srcDoc = useMemo(
    () =>
      state.phase === "ready"
        ? buildVisualizationSandboxDocument(state.fragment, themeVariables, vendorRuntime)
        : null,
    [state, themeVariables, vendorRuntime],
  );

  // 文档重载（主题变化触发 srcDoc 重建）时复位高度，等待新一轮上报。
  useEffect(() => {
    setHeight(INITIAL_IFRAME_HEIGHT_PX);
  }, [srcDoc]);

  const handleRetry = useCallback(() => {
    setRetryCount((count) => count + 1);
  }, []);

  if (!identity) {
    // 分派层已按 ref 前缀过滤；走到这里说明 row 在传输途中被改坏，按读取失败降级。
    return (
      <VisualizationRowShell rowId={row.rowId} className="px-4 py-1">
        <div className="rounded-lg border border-card-border bg-card px-3 py-2 text-ui-sm text-foreground-subtle">
          {loadFailedLabel}
        </div>
      </VisualizationRowShell>
    );
  }

  return (
    <VisualizationRowShell rowId={row.rowId} className={cn("py-1", wide ? "px-0" : "px-4")}>
      <div
        ref={containerRef}
        data-v4-visualization-card="true"
        data-v4-visualization-mode={wide ? "wide" : "standard"}
        className="flex w-full flex-col overflow-hidden rounded-xl border border-card-border bg-card"
      >
        <div className="flex items-center gap-2 border-b border-card-border px-3 py-2">
          <ChartColumnIcon className="size-4 shrink-0 text-foreground-subtle" aria-hidden="true" />
          <p className="min-w-0 flex-1 truncate text-ui-base font-medium text-foreground">
            {title}
          </p>
          {wide ? (
            <span className="shrink-0 text-ui-sm text-foreground-subtlest">{wideLabel}</span>
          ) : null}
          {state.phase === "ready" && srcDoc !== null ? (
            <Button
              ref={expandButtonRef}
              type="button"
              variant="ghost"
              size="icon-sm"
              className="shrink-0"
              aria-label={expandLabel}
              title={expandLabel}
              data-testid={`v4-visualization-expand-${row.rowId}`}
              onClick={() => setExpanded(true)}
            >
              <Maximize2Icon className="size-4" aria-hidden="true" />
            </Button>
          ) : null}
        </div>
        {state.phase === "loading" ? (
          <div className="h-40 w-full animate-pulse bg-surface" aria-busy="true" />
        ) : state.phase === "oversized" ? (
          <div className="flex items-center gap-2 px-3 py-3 text-ui-sm text-foreground-subtle">
            {oversizedLabel}
          </div>
        ) : state.phase === "failed" ? (
          <div className="flex flex-wrap items-center gap-2 px-3 py-3">
            <span className="min-w-0 flex-1 text-ui-sm text-foreground-subtle">
              {loadFailedLabel}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleRetry}
              data-testid={`v4-visualization-retry-${row.rowId}`}
            >
              <RotateCcwIcon data-icon="inline-start" className="size-3" aria-hidden="true" />
              {retryLabel}
            </Button>
          </div>
        ) : expanded || srcDoc === null ? null : (
          // 高度钳制在滚动容器上：iframe 自身按上报高度撑开，超出的部分卡片内滚动。
          // 放大期间内联 iframe 卸载，片段只在 Dialog 里跑一份。
          <div
            className="max-h-[640px] overflow-y-auto overscroll-contain"
            data-v4-visualization-scroll="true"
          >
            <iframe
              ref={iframeRef}
              title={title}
              sandbox={VISUALIZATION_IFRAME_SANDBOX}
              srcDoc={srcDoc}
              style={{ height: `${height}px` }}
              className="block w-full border-0 bg-card"
              referrerPolicy="no-referrer"
            />
          </div>
        )}
      </div>
      <Dialog open={expanded} onOpenChange={setExpanded}>
        <DialogContent
          showCloseButton={false}
          aria-describedby={undefined}
          data-v4-visualization-expanded="true"
          className="z-40 flex h-[85vh] w-[min(1100px,94vw)] max-w-none flex-col gap-0 overflow-hidden p-0"
          onCloseAutoFocus={(event) => {
            // 收起后焦点回到放大按钮，不落回正文顶部。
            event.preventDefault();
            expandButtonRef.current?.focus();
          }}
        >
          <div className="flex items-center gap-2 border-b border-card-border px-3 py-2">
            <ChartColumnIcon
              className="size-4 shrink-0 text-foreground-subtle"
              aria-hidden="true"
            />
            <DialogTitle className="min-w-0 flex-1 truncate text-ui-base font-medium text-foreground">
              {title}
            </DialogTitle>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={collapseLabel}
              title={collapseLabel}
              data-testid={`v4-visualization-collapse-${row.rowId}`}
              onClick={() => setExpanded(false)}
            >
              <XIcon className="size-4" aria-hidden="true" />
            </Button>
          </div>
          {srcDoc !== null ? (
            <iframe
              title={title}
              sandbox={VISUALIZATION_IFRAME_SANDBOX}
              srcDoc={srcDoc}
              className="block min-h-0 w-full flex-1 border-0 bg-card"
              referrerPolicy="no-referrer"
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </VisualizationRowShell>
  );
});
