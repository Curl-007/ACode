// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: 文件头署名；组件与注释逐字保留。
//
// spec: packages/ui/specs/desktop-chrome-and-media.md
import { DesktopWindowControls } from "@/DesktopWindowControls.js";

/** 全页覆盖层会遮住工作区窗控，使用根节点的平台标记恢复 Windows/Linux 的窗口入口。 */
export function DesktopOverlayWindowControls() {
  return (
    <div className="absolute right-1 top-1 z-30 mt-px mr-px hidden h-12 items-center px-2 [app-region:no-drag] platform-windows-desktop:flex platform-linux-desktop:flex">
      <DesktopWindowControls />
    </div>
  );
}
