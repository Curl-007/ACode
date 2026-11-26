// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: 渲染壳按 ACode 预览对话框重写（上游 ImagePreviewActions 315 行与
// file-menu 未移植）：保留缩放/平移/双指、圈画工具栏与正文标注、未保存确认；不做下载/复制/
// 系统应用动作。「添加到聊天」按钮固定悬在舞台底部居中。
import { useImperativeHandle, type Ref } from "react";
import { MessageSquarePlus, MinusIcon, PencilIcon, PlusIcon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button.js";
import { Input } from "@/components/ui/input.js";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog.js";
import { useACodeIntl } from "@/i18n/IntlProvider.js";
import type { ImagePreviewSurfaceProps } from "@/image-preview-editor/contract.js";
import { AnnotationLayer } from "@/image-preview-editor/annotations.js";
import { ImageEditorToolbar } from "@/image-preview-editor/ImageEditorToolbar.js";
import { useImageEditor } from "@/image-preview-editor/useImageEditor.js";

export interface ImagePreviewSurfaceHandle {
  /** 关闭请求入口：有未保存标注时先弹确认，确认后才执行 proceed。 */
  requestClose(proceed: () => void): void;
}

export function ImagePreviewSurface({
  src,
  alt,
  filename,
  imageTestId,
  onClose,
  ref,
}: ImagePreviewSurfaceProps & { ref?: Ref<ImagePreviewSurfaceHandle> }) {
  const { intl } = useACodeIntl();
  const editor = useImageEditor({ alt, filename, onSaved: onClose });
  const {
    viewportRef,
    surfaceRef,
    imageRef,
    overlayRef,
    editing,
    setEditing,
    confirmDiscard,
    setConfirmDiscard,
    transform,
    setTransform,
    tool,
    setTool,
    color,
    setColor,
    history,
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
  } = editor;
  useImperativeHandle(ref, () => ({ requestClose }), [requestClose]);
  return (
    <div
      className="relative flex h-[72vh] min-h-64 w-full flex-col overflow-hidden bg-background-alt"
      data-image-preview-surface-root=""
    >
      <div
        tabIndex={0}
        aria-label={alt}
        className="relative min-h-0 flex-1 overflow-hidden"
        data-image-preview-viewport=""
        ref={viewportRef}
        onClick={(event) => {
          if (event.target === event.currentTarget) requestClose(onClose);
        }}
      >
        <div
          data-image-preview-surface=""
          ref={surfaceRef}
          className="absolute left-1/2 top-1/2 touch-none select-none"
          onPointerDown={pointerDown}
          onPointerMove={pointerMove}
          onPointerUp={pointerEnd}
          onPointerCancel={pointerEnd}
          onLostPointerCapture={pointerEnd}
          style={{
            width: size.width,
            height: size.height,
            cursor,
            transform: `translate(-50%, -50%) translate(${transform.offset.x}px, ${transform.offset.y}px) scale(${transform.scale})`,
          }}
        >
          <img
            alt={alt}
            src={src}
            ref={imageRef}
            data-testid={imageTestId}
            draggable={false}
            className="size-full rounded-xl object-contain"
            onLoad={(event) =>
              editor.setNatural({
                width: event.currentTarget.naturalWidth,
                height: event.currentTarget.naturalHeight,
              })
            }
          />
          <svg
            ref={overlayRef}
            className={`pointer-events-none absolute inset-0 size-full overflow-hidden text-foreground ${editing ? "" : "[&_*]:pointer-events-none!"}`}
            viewBox={`0 0 ${editor.natural.width || 1} ${editor.natural.height || 1}`}
            xmlns="http://www.w3.org/2000/svg"
          >
            <AnnotationLayer annotations={displayed} selected={selected} />
          </svg>
        </div>
        {/* 缩放控制：舞台左下角，避免与右侧圈画轨道抢位置。 */}
        <div className="absolute bottom-3 left-3 z-20 flex items-center gap-1 rounded-full border border-popover-border bg-popover px-1.5 py-1 shadow-md">
          <Button
            aria-label={intl.formatMessage({ id: "markdownImage.zoomOut" })}
            disabled={saving || transform.scale <= 0.5}
            onClick={() => zoom(transform.scale - 0.5)}
            size="icon-sm"
            variant="ghost"
            className="rounded-full"
          >
            <MinusIcon />
          </Button>
          <button
            type="button"
            title={intl.formatMessage({ id: "preview.image.resetZoom" })}
            onClick={() => setTransform({ scale: 1, offset: ZERO })}
            className="min-w-10 text-center text-ui-sm"
          >
            {Math.round(transform.scale * 100)}%
          </button>
          <Button
            aria-label={intl.formatMessage({ id: "markdownImage.zoomIn" })}
            disabled={saving || transform.scale >= 3}
            onClick={() => zoom(transform.scale + 0.5)}
            size="icon-sm"
            variant="ghost"
            className="rounded-full"
          >
            <PlusIcon />
          </Button>
        </div>
      </div>
      {/* 右侧圈画轨道：收起只保留入口；窄屏竖向滚动不遮挡底部按钮。 */}
      <div
        data-image-preview-drawing-rail=""
        className="absolute top-1/2 z-20 flex max-h-[calc(100%-8rem)] -translate-y-1/2 flex-col items-center gap-1 rounded-xl border border-popover-border bg-popover p-1 shadow-md"
        style={{ right: "0.75rem" }}
      >
        <Button
          variant="ghost"
          size="icon-lg"
          title={intl.formatMessage({ id: "preview.image.annotate" })}
          aria-label={intl.formatMessage({ id: "preview.image.annotate" })}
          aria-expanded={editing}
          data-image-preview-annotate=""
          aria-pressed={editing}
          disabled={saving}
          onClick={() => {
            setEditing(!editing);
            setTool("select");
            setSelected(null);
            if (textDraft?.text?.trim()) commit([...history.present, textDraft]);
            setTextDraft(null);
          }}
        >
          {editing ? <XIcon /> : <PencilIcon />}
        </Button>
        {editing ? (
          <ImageEditorToolbar
            tool={tool}
            onTool={(value) => {
              setTool(value);
              setSelected(null);
              if (textDraft?.text?.trim()) commit([...history.present, textDraft]);
              setTextDraft(null);
            }}
            color={color}
            onColor={setColor}
            undo={undo}
            redo={redo}
            canUndo={history.past.length > 0}
            canRedo={history.future.length > 0}
            disabled={saving || !editor.natural.width}
          />
        ) : null}
      </div>
      {textDraft ? (
        <div
          className="absolute left-1/2 top-3 z-30 flex max-w-full -translate-x-1/2 gap-1 rounded-xl border border-popover-border bg-popover p-2"
          onKeyDown={(event) => event.stopPropagation()}
        >
          <Input
            autoFocus
            aria-label={intl.formatMessage({ id: "imageEditor.textValue" })}
            value={textDraft.text}
            disabled={saving}
            className="w-48 text-mobile-input-safe sm:text-ui-base"
            onChange={(event) => setTextDraft({ ...textDraft, text: event.target.value })}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                event.preventDefault();
                if (textDraft.text?.trim()) commit([...history.present, textDraft]);
                setTextDraft(null);
              }
              if (event.key === "Escape") {
                event.preventDefault();
                setTextDraft(null);
              }
            }}
          />
          <Button
            onClick={() => {
              if (textDraft.text?.trim()) commit([...history.present, textDraft]);
              setTextDraft(null);
            }}
            disabled={saving}
          >
            {intl.formatMessage({ id: "imageEditor.applyText" })}
          </Button>
        </div>
      ) : null}
      {dirty ? (
        <div className="absolute bottom-3 left-1/2 z-20 -translate-x-1/2">
          <Button
            data-image-preview-save=""
            variant="outline"
            size="lg"
            className="h-9 gap-2 whitespace-nowrap rounded-lg border-popover-border bg-popover px-4 text-ui-base font-medium text-foreground shadow-md hover:bg-menu-hover"
            disabled={saving}
            onClick={() => void save()}
          >
            <MessageSquarePlus className="size-4" />
            {intl.formatMessage({ id: "workspaceFileTree.addToChat" })}
          </Button>
        </div>
      ) : null}
      <AlertDialog
        open={Boolean(confirmDiscard)}
        onOpenChange={(open) => {
          if (!open && !saving) setConfirmDiscard(null);
        }}
      >
        <AlertDialogContent onKeyDown={(event) => event.stopPropagation()}>
          <AlertDialogTitle>{intl.formatMessage({ id: "imageEditor.unsavedTitle" })}</AlertDialogTitle>
          <AlertDialogDescription>
            {intl.formatMessage({ id: "imageEditor.unsavedDescription" })}
          </AlertDialogDescription>
          <AlertDialogFooter>
            <Button variant="ghost" disabled={saving} onClick={() => setConfirmDiscard(null)}>
              {intl.formatMessage({ id: "imageEditor.keepEditing" })}
            </Button>
            <Button
              variant="outline"
              disabled={saving}
              onClick={() => {
                const proceed = confirmDiscard;
                setConfirmDiscard(null);
                proceed?.();
              }}
            >
              {intl.formatMessage({ id: "imageEditor.discard" })}
            </Button>
            <Button disabled={saving} onClick={() => void save()}>
              {intl.formatMessage({ id: "workspaceFileTree.addToChat" })}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
