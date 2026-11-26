// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: 品牌归一；图片圈画编辑器的公开面。
export type { ImageComposerTarget, ImagePreviewSurfaceProps } from "./contract.js";
export { captureImageComposerTarget, registerImageComposerTarget } from "./composerTarget.js";
export { ImagePreviewSurface, type ImagePreviewSurfaceHandle } from "./ImagePreviewSurface.js";
export {
  AnnotationLayer,
  AnnotationShape,
  exportAnnotatedImage,
} from "./annotations.js";
export {
  clampOffset,
  zoomAtPoint,
  updateHistory,
  undoHistory,
  redoHistory,
  type Annotation,
  type AnnotationTool,
  type History,
  type Point,
  type Size,
  type Transform,
} from "./geometry.js";
