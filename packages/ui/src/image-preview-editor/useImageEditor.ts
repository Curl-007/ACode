// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: 从上游 ImagePreviewSurface（684 行）拆出状态与手势，按 400 行门禁分文件。
// 已按 ACode 外壳调整：不挂下载/复制/系统应用动作（属上游 file-menu 与预览动作条，未移植），
// 「添加到聊天」按钮固定悬在舞台底部居中，不再按选中图形包围盒跟随（侧栏轨道布局不同）。
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "@/components/ui/toast.js";
import { useACodeIntl } from "@/i18n/IntlProvider.js";
import { logger } from "@/logger.js";
import { captureImageComposerTarget } from "@/image-preview-editor/composerTarget.js";
import {
  usePointerGestures,
  type Gesture,
} from "@/image-preview-editor/useImageGestures.js";
import { exportAnnotatedImage } from "@/image-preview-editor/annotations.js";
import {
  clampOffset,
  zoomAtPoint,
  updateHistory,
  undoHistory,
  redoHistory,
  type Point,
  type Annotation,
  type AnnotationTool,
  type History,
  type Transform,
} from "@/image-preview-editor/geometry.js";

const ZERO = { x: 0, y: 0 };

export function useImageEditor({
  alt,
  filename,
  onSaved,
}: {
  alt: string;
  filename?: string;
  onSaved: () => void;
}) {
  const { intl } = useACodeIntl();
  const viewportRef = useRef<HTMLDivElement>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const overlayRef = useRef<SVGSVGElement>(null);
  const [editing, setEditing] = useState(false);
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const [natural, setNatural] = useState({ width: 0, height: 0 });
  const [transform, setTransform] = useState<Transform>({ scale: 1, offset: ZERO });
  const [tool, setTool] = useState<AnnotationTool>("select");
  const [color, setColor] = useState("#ef4444");
  const [history, setHistory] = useState<History<Annotation>>({
    past: [],
    present: [],
    future: [],
  });
  const [draft, setDraft] = useState<Annotation | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [textDraft, setTextDraft] = useState<Annotation | null>(null);
  const [saving, setSaving] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState<(() => void) | null>(null);
  const gestureRef = useRef<Gesture | null>(null);
  const draftRef = useRef<Annotation | null>(null);
  const pointers = useRef(new Map<number, Point>());
  const pinch = useRef<{ distance: number; transform: Transform } | null>(null);
  const savePending = useRef(false);
  const alive = useRef(true);
  const fit = Math.min(
    1,
    viewport.width / (natural.width || 1),
    viewport.height / (natural.height || 1),
  );
  const size = { width: natural.width * fit, height: natural.height * fit };
  const canPan =
    size.width * transform.scale > viewport.width + 1 ||
    size.height * transform.scale > viewport.height + 1;
  const cursor =
    tool === "select"
      ? canPan
        ? dragging
          ? "grabbing"
          : "grab"
        : "default"
      : tool === "text"
        ? "text"
        : "crosshair";
  const displayed = history.present.map((a) => (draft?.id === a.id ? draft : a));
  if (draft && !history.present.some((a) => a.id === draft.id)) displayed.push(draft);
  if (textDraft?.text?.trim()) displayed.push(textDraft);
  const dirty = displayed.length > 0;

  const commit = useCallback(
    (annotations: Annotation[]) => setHistory((h) => updateHistory(h, annotations)),
    [],
  );
  const setCurrentDraft = useCallback((value: Annotation | null) => {
    draftRef.current = value;
    setDraft(value);
  }, []);
  const undo = useCallback(() => {
    setHistory(undoHistory);
    setSelected(null);
    setTextDraft(null);
  }, []);
  const redo = useCallback(() => {
    setHistory(redoHistory);
    setSelected(null);
    setTextDraft(null);
  }, []);
  const applyTransform = useCallback(
    (value: Transform) =>
      setTransform({ ...value, offset: clampOffset(value.offset, value.scale, size, viewport) }),
    [size.width, size.height, viewport.width, viewport.height],
  );
  const zoom = useCallback(
    (scale: number, anchor: Point = ZERO) =>
      applyTransform(zoomAtPoint(transform, Math.min(3, Math.max(0.5, scale)), anchor)),
    [applyTransform, transform],
  );
  const toImagePoint = useCallback(
    (client: Point): Point => {
      const rect = surfaceRef.current!.getBoundingClientRect();
      return {
        x: Math.max(0, Math.min(natural.width, ((client.x - rect.left) / rect.width) * natural.width)),
        y: Math.max(
          0,
          Math.min(natural.height, ((client.y - rect.top) / rect.height) * natural.height),
        ),
      };
    },
    [natural.width, natural.height],
  );
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    const viewportElement = viewportRef.current;
    if (!viewportElement) return;
    const observer = new ResizeObserver(() =>
      setViewport({ width: viewportElement.clientWidth, height: viewportElement.clientHeight }),
    );
    observer.observe(viewportElement);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    setTransform((current) => ({
      ...current,
      offset: clampOffset(current.offset, current.scale, size, viewport),
    }));
  }, [size.width, size.height, viewport.width, viewport.height]);
  useEffect(() => {
    const viewportElement = viewportRef.current;
    if (!viewportElement) return;
    // React 的委托 wheel 默认 passive，无法阻止页面滚动；监听仅归当前图片视口所有。
    const listener = (event: WheelEvent) => {
      if (saving || confirmDiscard || gestureRef.current || !natural.width) return;
      event.preventDefault();
      const rect = viewportElement.getBoundingClientRect();
      const delta =
        event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? rect.height : 1);
      zoom(transform.scale * Math.exp(-Math.max(-300, Math.min(300, delta)) * 0.002), {
        x: event.clientX - rect.left - rect.width / 2,
        y: event.clientY - rect.top - rect.height / 2,
      });
    };
    viewportElement.addEventListener("wheel", listener, { passive: false });
    return () => viewportElement.removeEventListener("wheel", listener);
  }, [confirmDiscard, natural.width, saving, transform.scale, zoom]);
  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      if (
        !editing ||
        saving ||
        confirmDiscard ||
        (event.target instanceof Element &&
          event.target.closest("input,textarea,[contenteditable=true]"))
      )
        return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
      } else if (selected && (event.key === "Delete" || event.key === "Backspace")) {
        event.preventDefault();
        commit(history.present.filter((a) => a.id !== selected));
        setSelected(null);
      }
    };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, [commit, confirmDiscard, editing, history.present, redo, saving, selected, undo]);
  const { pointerDown, pointerMove, pointerEnd } = usePointerGestures({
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
    present: history.present,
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
  });
  const save = useCallback(async () => {
    if (savePending.current || !imageRef.current || !overlayRef.current) return;
    const target = captureImageComposerTarget();
    if (!target) {
      toast(intl.formatMessage({ id: "imageEditor.noComposer" }));
      return;
    }
    savePending.current = true;
    setSaving(true);
    try {
      const file = await exportAnnotatedImage(imageRef.current, overlayRef.current, filename || alt);
      if (!alive.current) return;
      if (!target.append(file)) throw new Error("Composer rejected the image");
      toast(intl.formatMessage({ id: "imageEditor.addedToChat" }));
      onSaved();
    } catch (error) {
      if (!alive.current) return;
      logger.warn("[ImagePreviewSurface] 标注图片保存失败", {
        error: error instanceof Error ? error.message : String(error),
      });
      toast(intl.formatMessage({ id: "imageEditor.saveFailed" }));
    } finally {
      savePending.current = false;
      if (alive.current) setSaving(false);
    }
  }, [alt, filename, intl, onSaved]);
  /** 关闭请求：有未保存标注时先确认（Esc/遮罩/X 都走这里）。 */
  const requestClose = useCallback(
    (proceed: () => void) => {
      if (savePending.current || confirmDiscard) return;
      if (dirty) {
        // Esc 可能发生在按住绘图期间：先固定可见笔画并释放捕获。
        const mark = draftRef.current;
        const moving = gestureRef.current?.moving;
        if (mark)
          setHistory((current) =>
            updateHistory(
              current,
              moving
                ? current.present.map((item) => (item.id === mark.id ? mark : item))
                : [...current.present, mark],
            ),
          );
        setCurrentDraft(null);
        gestureRef.current = null;
        pinch.current = null;
        for (const id of pointers.current.keys()) {
          if (surfaceRef.current?.hasPointerCapture(id))
            surfaceRef.current.releasePointerCapture(id);
        }
        pointers.current.clear();
        setDragging(false);
        setConfirmDiscard(() => proceed);
      } else proceed();
    },
    [confirmDiscard, dirty, setCurrentDraft],
  );
  return {
    viewportRef,
    surfaceRef,
    imageRef,
    overlayRef,
    editing,
    setEditing,
    confirmDiscard,
    setConfirmDiscard,
    viewport,
    natural,
    setNatural,
    transform,
    setTransform,
    tool,
    setTool,
    color,
    setColor,
    history,
    draft,
    selected,
    setSelected,
    textDraft,
    setTextDraft,
    saving,
    cursor,
    size,
    displayed,
    commit,
    undo,
    redo,
    zoom,
    dirty,
    pointerDown,
    pointerMove,
    pointerEnd,
    save,
    requestClose,
    ZERO,
  };
}
