import type { CuaPermissionKind, Locale } from "@acode/shared";

interface CuaPermissionPanelMessages {
  documentTitle: string;
  dragTitle: string;
  hintPrefix: string;
  permissionLabel: string;
  hintSuffix: string;
  completion: string;
}

const MESSAGES: Record<
  Locale,
  Omit<CuaPermissionPanelMessages, "permissionLabel"> & Record<CuaPermissionKind, string>
> = {
  "zh-CN": {
    documentTitle: "ACode Computer Use 权限",
    dragTitle: "拖动我到上面的权限列表",
    hintPrefix: "把左边的图标拖进上方的",
    hintSuffix: "列表",
    completion: "松手即完成授权，无需再点开关",
    accessibility: "辅助功能",
    screen_recording: "屏幕录制",
  },
  "en-US": {
    documentTitle: "ACode Computer Use Permissions",
    dragTitle: "Drag me to the permission list above",
    hintPrefix: "Drag the icon on the left into the ",
    hintSuffix: " list above",
    completion: "Release to grant access—no need to toggle the switch",
    accessibility: "Accessibility",
    screen_recording: "Screen Recording",
  },
  // 原因：66ac1f28 新增 ja-JP / ko-KR / ru-RU 三语后，这张 Record<Locale, …> 表没有同步补齐，
  // 导致 desktop-renderer 的 tsc 报 TS2739。这里按同一文案结构补全三语。
  "ja-JP": {
    documentTitle: "ACode Computer Use の権限",
    dragTitle: "このアイコンを上の権限リストへドラッグしてください",
    hintPrefix: "左側のアイコンを上の",
    hintSuffix: "リストへドラッグ",
    completion: "離すと承認されます。スイッチを操作する必要はありません",
    accessibility: "アクセシビリティ",
    screen_recording: "画面収録",
  },
  "ko-KR": {
    documentTitle: "ACode Computer Use 권한",
    dragTitle: "이 아이콘을 위 권한 목록으로 끌어다 놓으세요",
    hintPrefix: "왼쪽 아이콘을 위",
    hintSuffix: "목록으로 끌어다 놓으세요",
    completion: "놓으면 승인됩니다. 스위치를 따로 조작할 필요가 없습니다",
    accessibility: "손쉬운 사용",
    screen_recording: "화면 기록",
  },
  "ru-RU": {
    documentTitle: "Разрешения ACode Computer Use",
    dragTitle: "Перетащите меня в список разрешений выше",
    hintPrefix: "Перетащите значок слева в ",
    hintSuffix: "список выше",
    completion: "Отпустите, чтобы предоставить доступ — переключатель не нужен",
    accessibility: "Универсальный доступ",
    screen_recording: "Запись экрана",
  },
};

export function resolveCuaPermissionPanelMessages(
  locale: Locale,
  permission: CuaPermissionKind,
): CuaPermissionPanelMessages {
  const messages = MESSAGES[locale];
  return {
    documentTitle: messages.documentTitle,
    dragTitle: messages.dragTitle,
    hintPrefix: messages.hintPrefix,
    permissionLabel: messages[permission],
    hintSuffix: messages.hintSuffix,
    completion: messages.completion,
  };
}
