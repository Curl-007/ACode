// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: 从 SelectionActionMenu 的内联定位逻辑抽出，供动作菜单与批注编辑浮层共用
// （两处必须同一套夹取与箭头几何，否则浮层会各偏各的）。
import { useLayoutEffect, useRef, type RefObject } from "react";

export interface SelectionAnchoredPlacement {
  side: "above" | "below";
  /** 箭头中点在浮层内的水平位置（px），调用方据此摆箭头。 */
  arrowLeft: number;
}

/**
 * 把浮层摆到选区上方（放不下时放下方），水平居中并夹在视口内。
 * layoutKey 变化时重算（文案/语言/状态变化会改变浮层尺寸）。
 */
export function useSelectionAnchoredPosition(
  ref: RefObject<HTMLElement | null>,
  anchor: { center: number; top: number; bottom: number },
  layoutKey: unknown,
  onPlaced?: (placement: SelectionAnchoredPlacement) => void,
  gap = 8,
) {
  const { center, top, bottom } = anchor;
  const placedRef = useRef(onPlaced);
  placedRef.current = onPlaced;
  useLayoutEffect(() => {
    const menu = ref.current;
    if (!menu) return;
    const position = () => {
      const rect = menu.getBoundingClientRect();
      const left = Math.max(
        12,
        Math.min(window.innerWidth - rect.width - 12, center - rect.width / 2),
      );
      menu.style.left = `${left}px`;
      const above = top - rect.height - gap >= 12;
      const preferredTop = above ? top - rect.height - gap : bottom + gap;
      menu.style.top = `${Math.max(12, Math.min(window.innerHeight - rect.height - 12, preferredTop))}px`;
      placedRef.current?.({
        side: above ? "above" : "below",
        arrowLeft: Math.max(14, Math.min(rect.width - 14, center - left)),
      });
    };
    position();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(position);
    observer?.observe(menu);
    return () => observer?.disconnect();
  }, [ref, center, top, bottom, layoutKey, gap]);
}
