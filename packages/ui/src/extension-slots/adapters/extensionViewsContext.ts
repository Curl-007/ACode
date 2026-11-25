// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；B1-b 只留视图打开入口（logs/ack/drafts 随后批）。
import { createContext, useContext } from "react";
import type { OpenExtensionView } from "@/extension-slots/contract.js";

/** 视图打开入口的提供方（壳层 ExtensionViewsProvider 注入）；不在提供方内时为 null。 */
export const ExtensionViewsContext = createContext<{
  openView: OpenExtensionView;
} | null>(null);

export function useOpenExtensionView(): OpenExtensionView | null {
  return useContext(ExtensionViewsContext)?.openView ?? null;
}
