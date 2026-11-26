// 字体平滑偏好的 store 切片（上游 settings.fontSmoothing；照
// store/appearancePreferencesState.ts 先例收在姊妹模块——store/index.ts 逼近
// max-lines 闸，接线点只保留：namespace import、ACodeState extends、单行 spread
// 与广播收件的单行分支）。
// 状态所有权：唯一事实源 = localStorage（lib/fontSmoothing.ts 唯一写入口）；
// store 字段只做 UI 回显与跨窗广播载体，不是服务端事实（AGENTS.md 广播字段纪律）。
import {
  loadFontSmoothingEnabled,
  setFontSmoothingEnabled as writeFontSmoothingEnabled,
} from "@/lib/fontSmoothing.js";

export interface FontSmoothingSlice {
  /** macOS 桌面专属：是否启用灰度字体平滑（默认开启）。 */
  fontSmoothingEnabled: boolean;
  setFontSmoothingEnabled: (enabled: boolean) => void;
}

export function createSlice(params: {
  readState: () => FontSmoothingSlice;
  writeState: (patch: Partial<FontSmoothingSlice>) => void;
}): FontSmoothingSlice {
  const { readState, writeState } = params;
  return {
    fontSmoothingEnabled: loadFontSmoothingEnabled(),
    setFontSmoothingEnabled: (enabled) => {
      // lib 是唯一写入口：localStorage → 根 class，返回值供回显。
      const next = writeFontSmoothingEnabled(enabled);
      if (readState().fontSmoothingEnabled === next) return;
      writeState({ fontSmoothingEnabled: next });
    },
  };
}

/** 广播收件：只认布尔载荷，坏值直接忽略，不能抹掉本窗持久值。 */
export function applyBroadcast(
  setFontSmoothingEnabled: (enabled: boolean) => void,
  payload: unknown,
): void {
  if (typeof payload !== "boolean") return;
  setFontSmoothingEnabled(payload);
}
