# 全页覆盖层的窗口控件 + 原生媒体控件配色

> 状态：**已落地（2026-11-26）**
> 上游参照：zai-org/ZCode v4.0.0（`a4b44451`，Apache-2.0）
> `ui/src/DesktopOverlayWindowControls.tsx`（10 行）、`ui/src/nativeMediaControls.css`（11 行）
> 关联：`docs/upstream-v4-feature-parity-2026-11-23.md` §9.1 第 1、2 项

## 1. 产品规则

### 1.1 全页覆盖层必须有窗口入口

- Windows / Linux 桌面是 `frame: false`（`desktop/src/main/desktopWindowChrome.ts`
  的 `buildDesktopWindowVisualOptions`）：没有原生标题栏，窗口操作**全部**由 renderer 绘制。
- 任何铺满整个窗口、且不属于 workspace 外壳的页面（欢迎/登录页、引导页、设置页、独立面板）
  都必须在右上角提供最小化 / 最大化 / 关闭三颗按钮，否则鼠标用户无法操作窗口。
- 位置与尺寸统一：`absolute right-1 top-1 z-30`、高 12（`h-12`）、`[app-region:no-drag]`。
  与 Settings 页、`OccupationOnboarding` 现有做法逐字一致，保证三个全页面的按钮落在同一像素位置。
- 只在桌面 Windows / Linux 显示（`platform-windows-desktop:flex` / `platform-linux-desktop:flex`
  两个变体，默认 `hidden`）。macOS 用原生 traffic lights，不重复画。
- 拖拽层必须避开按钮区：拖拽层是 `[app-region:drag]`，按钮是 `no-drag`；
  Electron 的原生拖拽命中不受 `pointer-events` / `z-index` 约束，两者不能重叠。

### 1.2 原生媒体控件跟随应用主题

- `<video controls>` / `<audio controls>` 的原生控件条颜色由 CSS `color-scheme` 决定，
  不跟随页面的 `.dark` class。
- 桌面端根节点**没有** `data-acode-browser-theme-surface`（该属性只在 `packages/web/index.html`
  设置），因此 `useTheme.ts` 的 `root.style.colorScheme` 分支不生效；桌面端原生控件
  跟随 OS 明暗，而非应用主题。
- 规则：`video[controls], audio[controls]` 显式 `color-scheme: light`；
  `.dark video[controls], .dark audio[controls]` 覆盖为 `dark`。
- 只作用于带 `controls` 的媒体元素：无控件的缩略图、封面不受影响；不改变任何页面表面。

## 2. 数据归属与接口

| 项 | owner | 说明 |
|---|---|---|
| 窗口三按钮 | `DesktopWindowControls`（既有） | 只发 `DesktopCommandIds.MinimizeWindow` / `ToggleMaximizeWindow` / `CloseWindow`，不持有窗口状态 |
| 覆盖层定位 | `DesktopOverlayWindowControls` | 纯布局壳（一个 `div` + 上面的组件），无 props、无状态 |
| 平台判定 | 根节点 class（`desktop/src/renderer/src/main.tsx`） | `platform-windows-desktop` / `platform-linux-desktop`，CSS 变体消费 |
| 媒体配色 | `nativeMediaControls.css` | 由 `styles.css` `@import` 引入，无 TS 侧接线 |

事件顺序（点击最小化）：

```
按钮 onClick ──► platform.executeDesktopCommand(MinimizeWindow)
                    └─► main: targetWindow.minimize()
失败 ──► logger.warn（按钮不自持错误态，与既有 DesktopWindowControls 一致）
```

## 3. 与上游的差异

- 逐字移植，仅两处：`DesktopOverlayWindowControls` 的注释与 `nativeMediaControls.css`
  的注释保留原文（中文），文件头加 Apache-2.0 署名。
- 本仓 `WelcomeScreen` 是审计版（无 OAuth / 无账号），只有 API Key 表单，
  因此上游该文件里的第二个覆盖层（credential-store-recovery）不存在，只挂一处。
- 上游欢迎页的拖拽层带 `platform-windows-desktop:right-[134px]`（给原生窗控让位）；
  本仓 Windows 是 `frame: false` + 自绘按钮，按钮本身 `no-drag` 且 `z-30` 在拖拽层之上，
  拖拽层保持 `w-full` 即可，不需要右侧留白。

## 4. 验收场景

1. Windows 桌面首启（无可用 provider）→ 欢迎页右上角出现三颗按钮，点击各自生效。
2. 同一页 macOS 桌面 → 不出现（走原生 traffic lights）。
3. Web / 手机远控 → 不出现（根节点无 `platform-*-desktop` class）。
4. 深色应用主题 + 浅色 OS → 附件视频预览的原生控件条是深色。
5. 浅色应用主题 + 深色 OS → 控件条是浅色。
6. 无 `controls` 的视频（封面、缩略图）不受影响。

自动化覆盖：`packages/ui/test/desktopChromeAndMedia.test.ts`（接线与 CSS 规则源码断言、
`@import` 存在性、平台变体限定）。
