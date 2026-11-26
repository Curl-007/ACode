// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；沙箱页面的宿主侧入口。
export type { GenUiCardTarget, GenUiPage } from "./contract.js";
export { createGenUiPage } from "./adapters/page.js";
export { acquireGenUiPage, type RetainedGenUiPage } from "./adapters/retainedPage.js";
