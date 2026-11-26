// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: 去掉下载/复制/系统应用三项动作（ACode 预览对话框只做查看与圈画，
// 下载走附件本身的既有链路），保留编辑器核心契约。
export interface ImageComposerTarget {
  /** 同步走现有附件 admission；拒绝时返回 false，不发送消息。 */
  append: (file: File) => boolean;
}

export interface ImagePreviewSurfaceProps {
  src: string;
  alt: string;
  filename?: string;
  imageTestId?: string;
  onSaved: () => void;
  onClose: () => void;
}
