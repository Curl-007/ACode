// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；只保留沙箱页面与 widget 状态面。
//
// ACode 差异：上游的 `::gen-ui` 正文引用投影（domain/references.ts）不移植——
// ACode 的对话内 UI 走 `::visualize` → artifactRow 链路（specs/gen-ui-visualize-card.md），
// 两条产品路径不同，强行合并会出现两套指令词与两套卡片。本文件只承载 MCP App 沙箱页
// 与 widget 状态（供未来的插件 UI 面板复用）。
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
