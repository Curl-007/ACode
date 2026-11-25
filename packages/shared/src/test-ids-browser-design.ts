/**
 * 内置浏览器设计模式与页面导出的 data-testid（上游 v4 移植 C4，browser-design-mode-port.md）。
 * 从 test-ids.ts 拆出（400 行治理）；经 test-ids.ts re-export，消费方 import 路径不变。
 */
/** 浏览器「导出为 PNG」菜单项 */
export const TID_BROWSER_EXPORT_PNG_ITEM = "browser-export-png-item";
/** 浏览器「导出为 PDF」菜单项 */
export const TID_BROWSER_EXPORT_PDF_ITEM = "browser-export-pdf-item";
/** 设计工具行（browser-design-mode-port.md） */
export const TID_BROWSER_DESIGN_TOOLBAR = "browser-design-toolbar";
/** 调整面板开关按钮 */
export const TID_BROWSER_DESIGN_PANEL_BUTTON = "browser-design-panel-button";
/** 方案下拉 */
export const TID_BROWSER_DESIGN_VARIANT_SELECT = "browser-design-variant-select";
/** 方案选项前缀（拼方案名） */
export const TID_BROWSER_DESIGN_VARIANT_OPTION = "browser-design-variant-option";
/** 上一页 */
export const TID_BROWSER_DESIGN_SLIDE_PREV = "browser-design-slide-prev";
/** 下一页 */
export const TID_BROWSER_DESIGN_SLIDE_NEXT = "browser-design-slide-next";
/** 页码 n / N */
export const TID_BROWSER_DESIGN_SLIDE_COUNTER = "browser-design-slide-counter";
/** 属性面板（调整面板） */
export const TID_BROWSER_DESIGN_INSPECTOR = "browser-design-inspector";
/** 关闭属性面板 */
export const TID_BROWSER_DESIGN_INSPECTOR_CLOSE = "browser-design-inspector-close";
/** 选中外层元素 */
export const TID_BROWSER_DESIGN_SELECT_PARENT = "browser-design-select-parent";
/** 写回不可用原因（只读态说明） */
export const TID_BROWSER_DESIGN_SOURCE_STATUS = "browser-design-source-status";
/** 输入框上方网页元素引用 chip */
export const TID_WEB_ELEMENT_CONTEXT_CHIP = "web-element-context-chip";
