// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename（platform/userAgent/experimental 键）。
import type {
  McpUiAppCapabilities,
  McpUiDisplayMode,
  McpUiHostContext,
  McpUiStyles,
} from "@modelcontextprotocol/ext-apps/app-bridge";
import type { McpAppsHostTitleBar, McpAppsStyleVariables } from "@acode/shared/mcp-apps";
import { PLUGIN_UI_CARD_MAX_HEIGHT_PX } from "../contract.js";

export interface PluginUiHostContextInput {
  theme: "light" | "dark";
  locale: string;
  displayMode: McpUiDisplayMode;
  /** 容器宽度（px）；未知时 0。 */
  width: number;
  /** 卡片高度上限（规范 `containerDimensions.maxHeight`：页面据此裁决 size-changed）；缺省宿主上限。 */
  maxHeight?: number;
  timeZone?: string;
  /** fullscreen 容器的头部；inline 不传。宿主提供的扩展键（hostContext 允许附加键）。 */
  titleBar?: McpAppsHostTitleBar;
  /** 本实例真实可切换到的模式；缺省两种都可。 */
  availableDisplayModes?: readonly McpUiDisplayMode[];
  /** 主题 token 映射成的 MCP Apps 标准变量；缺省不带 styles。 */
  styleVariables?: McpAppsStyleVariables;
}

/** hostContext 的唯一构造点。 */
export function buildPluginUiHostContext(input: PluginUiHostContextInput): McpUiHostContext {
  return {
    theme: input.theme,
    locale: input.locale,
    displayMode: input.displayMode,
    availableDisplayModes: [...(input.availableDisplayModes ?? ["inline", "fullscreen"])],
    // 规范：内联卡片高度跟随内容（size-changed），宿主只给上限；宽度是确定值。
    containerDimensions: {
      width: Math.max(0, Math.round(input.width)),
      maxHeight: input.maxHeight ?? PLUGIN_UI_CARD_MAX_HEIGHT_PX,
    },
    safeAreaInsets: { top: 0, right: 0, bottom: 0, left: 0 },
    platform: "desktop",
    userAgent: "acode",
    timeZone: input.timeZone ?? resolveTimeZone(),
    // 桌面宿主固定有 hover、无 touch。
    deviceCapabilities: { hover: true, touch: false },
    ...(input.styleVariables ? { styles: { variables: input.styleVariables as McpUiStyles } } : {}),
    ...(input.titleBar ? { titleBar: input.titleBar } : {}),
  };
}

function resolveTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

/** 供测试与调用方复用的能力类型转出（避免直接依赖 SDK 的深层路径）。 */
export type PluginUiHostAppCapabilities = McpUiAppCapabilities;
