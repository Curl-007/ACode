// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: 按本仓 uiFontSize 先例落成独立模块（唯一写入者 + storage 订阅），
// 持久键与根 class 名沿用上游语义。
import { readSafeLocalStorage, writeSafeLocalStorage } from "@/lib/browserEnvironment.js";

/**
 * macOS 桌面专属的字体平滑偏好（上游 `settings.fontSmoothing`）。
 *
 * 只写一个根 class，CSS 用 `:root.platform-mac-desktop.font-smoothing-enabled` 消费：
 * Web/远控与其它平台不继承桌面渲染策略，关闭时完全回到系统默认（不覆盖 antialiased）。
 * 默认开启，与上游一致；持久化与 theme / uiFontSizePx 同一 localStorage 面。
 */
export const FONT_SMOOTHING_STORAGE_KEY = "acode-font-smoothing-enabled";
export const FONT_SMOOTHING_CLASS = "font-smoothing-enabled";

export function loadFontSmoothingEnabled(): boolean {
  // 与上游同语义：只有显式存过 "false" 才关闭，缺省视为开启。
  return readSafeLocalStorage(FONT_SMOOTHING_STORAGE_KEY) !== "false";
}

/** 目标结构面：真实环境是 documentElement，测试注入假根。 */
export interface FontSmoothingTarget {
  classList: { toggle(name: string, force?: boolean): void };
}

function resolveTarget(root?: FontSmoothingTarget | null): FontSmoothingTarget | null {
  if (root) return root;
  if (typeof document === "undefined") return null;
  return document.documentElement ?? null;
}

export function applyFontSmoothing(enabled: boolean, root?: FontSmoothingTarget | null): void {
  resolveTarget(root)?.classList.toggle(FONT_SMOOTHING_CLASS, enabled);
}

export function setFontSmoothingEnabled(
  enabled: boolean,
  root?: FontSmoothingTarget | null,
): boolean {
  writeSafeLocalStorage(FONT_SMOOTHING_STORAGE_KEY, String(enabled));
  applyFontSmoothing(enabled, root);
  return enabled;
}

/** 跨窗口同步：storage 事件只在同源其他窗口触发，天然防回环（与 uiFontSize 同款）。 */
export function subscribeToFontSmoothingStorageChanges(): () => void {
  if (typeof window === "undefined") return () => {};
  const handleStorage = (event: StorageEvent) => {
    if (event.key !== FONT_SMOOTHING_STORAGE_KEY) return;
    applyFontSmoothing(event.newValue !== "false");
  };
  window.addEventListener("storage", handleStorage);
  return () => window.removeEventListener("storage", handleStorage);
}
