// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename（scheme、频道名与主世界命名空间）；B5-b 宿主 preload 沙箱桥。
import { contextBridge, ipcRenderer } from "electron";
import { InternalChannels, PlatformChannels } from "@acode/shared";
import type { PluginSandboxCaptureRequest } from "@acode/shared/mcp-apps";

/**
 * 在 Electron 注册 webview 前于主世界执行；函数不能捕获 preload 的闭包。
 * Electron 41 未注册移动回调，moveBefore 仍会走断开/重连并清空 guest；
 * 只给标记了 retained 的沙箱跳过这对回调，真正 remove 与普通 webview 保持原行为。
 */
export function enableSandboxRetainedMoves(): boolean {
  if (typeof Element.prototype.moveBefore !== "function") return false;
  const define = customElements.define;
  customElements.define = function (name, constructor, options) {
    if (name === "webview") {
      const prototype = constructor.prototype as HTMLElement & {
        connectedCallback(): void;
        disconnectedCallback(): void;
        connectedMoveCallback?: () => void;
      };
      if (!prototype.connectedMoveCallback) {
        const connect = prototype.connectedCallback;
        const disconnect = prototype.disconnectedCallback;
        prototype.connectedMoveCallback = function () {
          if (this.hasAttribute("data-acode-retained-sandbox")) return;
          disconnect.call(this);
          connect.call(this);
        };
      }
      customElements.define = define;
    }
    return define.call(this, name, constructor, options);
  };
  return true;
}

/**
 * 插件 UI 沙箱：独立命名空间，不进 window.acode。只暴露明确的沙箱操作；
 * 端口不能过 contextBridge，走下面的 window.postMessage transfer。
 */
export function installPluginSandboxHostBridge(): void {
  const supportsRetainedMove =
    contextBridge.executeInMainWorld({ func: enableSandboxRetainedMoves }) === true;
  contextBridge.exposeInMainWorld("acodePluginSandbox", {
    supportsRetainedMove,
    setExecutionActive: (sandboxId: string, initId: number, active: boolean) =>
      ipcRenderer.invoke(
        PlatformChannels.PluginSandboxExecutionActive,
        sandboxId,
        initId,
        active,
      ) as Promise<void>,
    copyImage: (input: PluginSandboxCaptureRequest) =>
      ipcRenderer.invoke(PlatformChannels.PluginSandboxCopyImage, input) as Promise<void>,
    getOwnerWebContentsId: () =>
      ipcRenderer.invoke(PlatformChannels.PluginSandboxOwnerWebContentsId) as Promise<number>,
    disposeSandbox: (sandboxId: string, initId?: number) =>
      ipcRenderer.invoke(PlatformChannels.PluginSandboxDispose, sandboxId, initId) as Promise<void>,
    consumeUserGesture: (sandboxId: string) =>
      ipcRenderer.invoke(
        PlatformChannels.PluginSandboxConsumeUserGesture,
        sandboxId,
      ) as Promise<boolean>,
  });

  ipcRenderer.on(
    InternalChannels.PluginSandboxPorts,
    (event, payload: { sandboxId?: unknown; initId?: unknown }) => {
      if (typeof payload?.sandboxId !== "string" || typeof payload?.initId !== "number") {
        return;
      }
      window.postMessage(
        {
          type: InternalChannels.PluginSandboxPorts,
          sandboxId: payload.sandboxId,
          initId: payload.initId,
        },
        "*",
        event.ports,
      );
    },
  );
}
