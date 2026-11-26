// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；只保留沙箱页面与 widget 状态面。
//
// ACode 差异：上游的正文引用投影（domain/references.ts）与消费它的卡片
// （components/GenUiMessageResponse.tsx、components/GenUiCard.tsx、components/TweakPanel.tsx）
// 不移植——ACode 的对话内 UI 走 `::visualize` → CLI v4 投影的 artifactRow → 沙箱 iframe
// （v4/VisualizationArtifactRow.tsx，spec 见 packages/ui/specs/gen-ui-visualize-card.md），
// 两套「正文 → 卡片」并存会让同一指令渲染两张卡。上游卡片的 expand 面已按等价语义并入
// VisualizationArtifactRow；copyImage / tweaks 面板无对应通道（无 main 侧截图、片段无 tweak
// 声明），理由记在该 spec 的「放大视图」节。本文件只承载 MCP App 沙箱页与 widget 状态。
import type { GenUiStateTarget, GenUiTweak, GenUiTweakValues } from "@acode/shared/gen-ui";

export interface GenUiCardTarget extends GenUiStateTarget {
  remoteSessionId?: string;
  instanceKey: string;
}

export interface GenUiPageSnapshot {
  phase: "loading" | "ready" | "error";
  height: number;
  error?: string;
  tweak: GenUiTweak | null;
  groups: GenUiTweak[];
  tweakValues: GenUiTweakValues;
  previewOriginal: boolean;
  hovered: boolean;
  escapeSequence: number;
}

export const EMPTY_GEN_UI_SNAPSHOT: GenUiPageSnapshot = {
  phase: "loading",
  height: 240,
  tweak: null,
  groups: [],
  tweakValues: {},
  previewOriginal: false,
  hovered: false,
  escapeSequence: 0,
};

export interface GenUiPage {
  subscribe(listener: () => void): () => void;
  getSnapshot(): GenUiPageSnapshot;
  bind(node: HTMLElement, expanded?: boolean): () => void;
  preview(node: HTMLElement | null): void;
  focus(): void;
  copyImage(): Promise<void>;
  setTweaks(values: GenUiTweakValues): void;
  previewTweaks(original: boolean): void;
  submitTweaks(values: GenUiTweakValues): Promise<void>;
  isBusy(): boolean;
  dispose(): Promise<void>;
}
