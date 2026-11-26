// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: 从 useImageEditor 拆出指针手势（400 行门禁），逻辑逐字保留。
import type { PointerEvent } from "react";
import type { Annotation, AnnotationTool, History, Point, Transform } from "./geometry.js";

export type Gesture = { start: Point; transform: Transform; annotation?: Annotation; moving?: boolean };

export function usePointerGestures(params: {
  saving: boolean;
  confirmDiscard: unknown;
  natural: { width: number; height: number };
  fit: number;
  canPan: boolean;
  transform: Transform;
  editing: boolean;
  tool: AnnotationTool;
  color: string;
  textDraft: Annotation | null;
  present: Annotation[];
  pointers: { current: Map<number, Point> };
  pinch: { current: { distance: number; transform: Transform } | null };
  gestureRef: { current: Gesture | null };
  draftRef: { current: Annotation | null };
  toImagePoint: (client: Point) => Point;
  applyTransform: (value: Transform) => void;
  commit: (annotations: Annotation[]) => void;
  setCurrentDraft: (value: Annotation | null) => void;
  setSelected: (value: string | null) => void;
  setDragging: (value: boolean) => void;
  setTextDraft: (value: Annotation | null) => void;
  history: History<Annotation>;
}) {
  const {
    saving,
    confirmDiscard,
    natural,
    fit,
    canPan,
    transform,
    editing,
    tool,
    color,
    textDraft,
    pointers,
    pinch,
    gestureRef,
    draftRef,
    toImagePoint,
    applyTransform,
    commit,
    setCurrentDraft,
    setSelected,
    setDragging,
    setTextDraft,
    history,
  } = params;

  const pointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (saving || confirmDiscard || event.button !== 0 || !natural.width) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const client = { x: event.clientX, y: event.clientY };
    pointers.current.set(event.pointerId, client);
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { distance: Math.hypot(b!.x - a!.x, b!.y - a!.y), transform };
      setCurrentDraft(null);
      gestureRef.current = null;
      return;
    }
    const start = toImagePoint(client);
    const id = (event.target as Element)
      .closest("[data-annotation-id]")
      ?.getAttribute("data-annotation-id");
    // 收起标注后只允许预览拖动，不再命中历史标注；隐藏工具栏不能留下隐形编辑入口。
    const annotation = editing ? history.present.find((a) => a.id === id) : undefined;
    if (tool === "text") {
      if (textDraft?.text?.trim()) commit([...history.present, textDraft]);
      setTextDraft({
        id: crypto.randomUUID(),
        tool: "text",
        color,
        width: Math.max(2, 4 / fit),
        points: [start],
        text: "",
      });
      return;
    }
    if (tool === "select") {
      setSelected(annotation?.id ?? null);
      setDragging(Boolean(annotation || canPan));
      gestureRef.current = {
        start: annotation ? start : client,
        transform,
        annotation,
        moving: Boolean(annotation),
      };
      return;
    }
    const mark: Annotation = {
      id: crypto.randomUUID(),
      tool,
      color,
      width: Math.max(2, 3 / fit),
      points: [start],
    };
    gestureRef.current = { start, transform, annotation: mark };
    setCurrentDraft(mark);
  };

  const pointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(event.pointerId)) return;
    const client = { x: event.clientX, y: event.clientY };
    pointers.current.set(event.pointerId, client);
    if (pinch.current && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      const scale = Math.min(
        3,
        Math.max(
          0.5,
          (pinch.current.transform.scale * Math.hypot(b!.x - a!.x, b!.y - a!.y)) /
            (pinch.current.distance || 1),
        ),
      );
      applyTransform({ ...pinch.current.transform, scale });
      return;
    }
    const gesture = gestureRef.current;
    if (!gesture) return;
    if (!gesture.annotation) {
      if (canPan)
        applyTransform({
          ...transform,
          offset: {
            x: gesture.transform.offset.x + client.x - gesture.start.x,
            y: gesture.transform.offset.y + client.y - gesture.start.y,
          },
        });
      return;
    }
    const current = toImagePoint(client);
    const mark = gesture.annotation;
    if (gesture.moving) {
      setCurrentDraft({
        ...mark,
        points: mark.points.map((p) => ({
          x: p.x + current.x - gesture.start.x,
          y: p.y + current.y - gesture.start.y,
        })),
      });
      return;
    }
    setCurrentDraft({
      ...mark,
      points:
        mark.tool === "pen"
          ? [...(draftRef.current?.points ?? mark.points), current]
          : [gesture.start, current],
    });
  };

  const pointerEnd = (event: PointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(event.pointerId)) return;
    pointers.current.delete(event.pointerId);
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId);
    const mark = draftRef.current;
    // 原生取色器关闭后，松手可能先发 lostpointercapture 再发 pointerup；
    // buttons=0 表示已松手，仍需提交笔画，否则完整笔画会被误当取消而丢失。
    const completed =
      event.type === "pointerup" || (event.type === "lostpointercapture" && event.buttons === 0);
    if (completed && mark)
      commit(
        gestureRef.current?.moving
          ? history.present.map((a) => (a.id === mark.id ? mark : a))
          : [...history.present, mark],
      );
    setCurrentDraft(null);
    gestureRef.current = null;
    pinch.current = null;
    setDragging(false);
  };

  return { pointerDown, pointerMove, pointerEnd };
}
