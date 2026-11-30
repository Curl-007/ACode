// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；B1-b 用 sandbox iframe + postMessage 直连（上游是 Main 登记的
// 沙箱 <webview>，B5 落地后换同一实例协议）。页面的 tools/resources 请求经 IExtensionViewsService
// 转给扩展进程的视图 MCP server；通知按实例订阅后 postMessage 下发。
import { useEffect, useRef, useState } from "react";
import { useACodeIntl } from "@/i18n/IntlProvider.js";
import { logger } from "@/logger.js";
import { useExtensionViewsService } from "@/extension-slots/adapters/useExtensionSlots.js";
import type {
  ExtensionViewSidePaneTab,
  ExtensionViewTarget,
} from "@/extension-slots/contract.js";
import type { ExtensionViewNotification } from "@acode/services";

// —— 页面 ↔ 宿主的 postMessage 协议（B5 换沙箱通道时保持同一线格式）——
const CHANNEL = "acode-extension-view";
interface PageRequest {
  channel: typeof CHANNEL;
  kind: "request" | "ready";
  requestId: string;
  method: string;
  params?: Record<string, unknown>;
}

function isPageMessage(value: unknown): value is PageRequest & { kind: string } {
  return (
    Boolean(value) &&
    typeof value === "object" &&
    (value as { channel?: unknown }).channel === CHANNEL
  );
}

export interface ExtensionViewPaneProps {
  tab: ExtensionViewSidePaneTab;
  visible: boolean;
  target: ExtensionViewTarget;
}

/**
 * 扩展视图标签页：prepareView 拿 HTML（实例 id 由 Window Host 生成），srcDoc 挂 iframe；
 * 页面的 MCP 请求与通知经 postMessage 转发。换代（gen 变化）后旧实例作废，按新代际重建。
 */
export function ExtensionViewPane({ tab, visible, target }: ExtensionViewPaneProps) {
  const { intl } = useACodeIntl();
  const service = useExtensionViewsService();
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const title = tab.title || tab.viewId;

  useEffect(() => {
    if (!service || !visible) return;
    let disposed = false;
    let instanceId: string | null = null;
    let notificationSubscription: { dispose(): void } | null = null;
    const pending = new Map<string, { resolve(value: unknown): void; reject(error: Error): void }>();

    const postToPage = (message: unknown) => {
      iframeRef.current?.contentWindow?.postMessage(message, "*");
    };

    const onMessage = (event: MessageEvent) => {
      if (event.source !== iframeRef.current?.contentWindow) return;
      const data: unknown = event.data;
      if (!isPageMessage(data)) return;
      if (data.kind === "ready") {
        setReady(true);
        return;
      }
      if (data.kind !== "request" || !instanceId) return;
      const { requestId, method, params } = data as PageRequest;
      service
        .viewRequest({ instanceId, method: method as never, ...(params ? { params } : {}) })
        .then(
          (result) => postToPage({ channel: CHANNEL, kind: "response", requestId, result }),
          (error: unknown) =>
            postToPage({
              channel: CHANNEL,
              kind: "response",
              requestId,
              error: error instanceof Error ? error.message : String(error),
            }),
        );
    };

    const scope =
      target.sessionId && target.workspacePath
        ? {
            kind: "session" as const,
            workspace: {
              workspacePath: target.workspacePath,
              ...(target.workspaceIdentity ? { workspaceIdentity: target.workspaceIdentity } : {}),
            },
            sessionId: target.sessionId,
          }
        : target.workspacePath
          ? {
              kind: "workspace" as const,
              workspace: {
                workspacePath: target.workspacePath,
                ...(target.workspaceIdentity
                  ? { workspaceIdentity: target.workspaceIdentity }
                  : {}),
              },
            }
          : { kind: "app" as const };

    service
      .prepareView({
        viewId: tab.viewId,
        scope,
        ownerWebContentsId: 0,
        ...(tab.input ? { input: tab.input } : {}),
      })
      .then((prepared) => {
        if (disposed) {
          void service.closeView({ instanceId: prepared.instanceId }).catch(() => undefined);
          return;
        }
        instanceId = prepared.instanceId;
        notificationSubscription = service.onDynamicViewNotifications({
          instanceId: prepared.instanceId,
        })((notification: ExtensionViewNotification) => {
          postToPage({ channel: CHANNEL, kind: "notification", ...notification });
        });
        if (iframeRef.current) {
          // 宿主桥：页面经 window.parent.postMessage 发请求（CSP 沙箱无脚本时页面不运行，
          // allow-scripts 是视图运行的必要条件；B5 换沙箱 <webview> 时同一份桥保留）。
          const bridge = `<script>(function(){const CHANNEL=${JSON.stringify(CHANNEL)};let seq=0;const pending=new Map();window.addEventListener("message",function(e){const d=e.data;if(!d||d.channel!==CHANNEL)return;if(d.kind==="response"){const p=pending.get(d.requestId);if(!p)return;pending.delete(d.requestId);if(d.error)p.reject(new Error(d.error));else p.resolve(d.result);}if(d.kind==="notification"){window.dispatchEvent(new CustomEvent("acode-view-notification",{detail:d}));}});window.acodeView={request:function(method,params){return new Promise(function(resolve,reject){const requestId=String(++seq);pending.set(requestId,{resolve,reject});parent.postMessage({channel:CHANNEL,kind:"request",requestId,method,params},"*");});}};parent.postMessage({channel:CHANNEL,kind:"ready"},"*");})();</script>`;
          iframeRef.current.srcdoc = bridge + prepared.html;
        }
      })
      .catch((cause: unknown) => {
        if (disposed) return;
        logger.lifecycle.warn("[extension-view] prepare failed", {
          viewId: tab.viewId,
          message: cause instanceof Error ? cause.message : String(cause),
        });
        setError(cause instanceof Error ? cause.message : String(cause));
      });

    window.addEventListener("message", onMessage);
    return () => {
      disposed = true;
      window.removeEventListener("message", onMessage);
      notificationSubscription?.dispose();
      for (const entry of pending.values()) entry.reject(new Error("view closed"));
      pending.clear();
      if (instanceId) void service.closeView({ instanceId }).catch(() => undefined);
    };
    // 实例按 tab + 目标重建；可见性变化不重建（页面状态保留），故 visible 不进依赖数组。
  }, [service, tab.viewId, tab.input, target.workspacePath, target.workspaceIdentity, target.sessionId]);

  if (!service) return null;
  return (
    <div className="flex h-full min-h-0 flex-col">
      {error ? (
        <div className="p-4 text-ui-sm text-foreground-subtle" role="alert">
          {intl.formatMessage({ id: "extensions.view.failed" })}: {error}
        </div>
      ) : null}
      <iframe
        ref={iframeRef}
        title={title}
        className="h-full min-h-0 w-full flex-1 border-0 bg-background"
        // 扩展页面是第三方 HTML：沙箱只给脚本（桥需要），不给同源/表单/弹窗。
        // srcDoc 与父页不同源，父页 DOM 不可达；B5 换 Main 登记沙箱后 CSP 由资源 meta 收紧。
        sandbox="allow-scripts"
        data-extension-view={tab.viewId}
        data-ready={ready ? "true" : "false"}
      />
    </div>
  );
}
