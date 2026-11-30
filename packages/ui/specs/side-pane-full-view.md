# 侧边面板全屏（side-pane full view）

> 状态：**首版已落地（2026-11-30）**：面板占满窗口 + 每 workspace 记忆；对话 tab 与浮动输入窗见 §4
> 上游参照：zai-org/ZCode v4.0.0（`a4b44451`，Apache-2.0）
> `ui/src/side-pane-full-view/`（1182 行：`ConversationHost`(615) / `model`(202) /
> `useSidePaneFullView`(107) / `ToggleButton`(40) / `contract`(73) 等）
> 上游行为规格：`docs/ui/side-pane-full-view.md`
> 关联：`docs/upstream-v4-feature-parity-2026-11-23.md` §9.1「side-pane 完整视图」

## 1. 产品规则

- 侧边面板可以在原位置**临时全屏**：整个面板（Panel）浮到窗口内容区之上，宽表格 / 长 diff
  一眼看全；再点一次恢复原来的分栏宽度。
- 对话列**不卸载**：全屏只是让面板盖在它上面，会话时间线、草稿、流式状态都保持原样；
  退出后面板回到原来的 flex 尺寸（Panel 的布局状态没被动过）。
- 入口：面板 tab 条右侧那一簇按钮里的全屏开关（`Maximize2` / `Minimize2`，`aria-pressed`）。
  上游曾在这里留过一个注释掉的 Expand Panel；本次用真实控件补上。
- 全屏时隐藏拖动条、禁用面板 resize（焦点不再分给「拖宽」）。
- 记忆按 **workspace**：同一个 workspace 的面板重新打开时回到上次的全屏/停靠偏好；
  面板**关闭时清除**全屏记忆（上游同一条：由开变关即退出完整视图），下次打开是停靠态。
- 状态不落盘：`taskSidePaneMemory` 是 renderer 模块级缓存（与面板 tabs / 浏览器 URL 同层）。

## 2. 状态所有者

| 状态 | owner | 说明 |
|---|---|---|
| `sidePaneFullView: boolean` | `lib/taskSidePaneMemory.ts`（每 workspace 一条） | 唯一写入方是 `useSidePaneFullView` |
| 面板开合 / tabs | 既有 `useAppPanels` / `taskSidePaneMemory` | 本功能只读，不改写 |
| Panel 布局尺寸 | `react-resizable-panels` | 全屏不动 flex 尺寸（上游同一纪律：**不**把 panel flex 压成 0，库会拿 offsetWidth 之和算组尺寸） |

`useSidePaneFullView({ workspacePath, workspaceIdentity, isOpen })` 返回
`{ fullView, toggle }`：`fullView` 只在面板打开且记忆为 true 时才生效；`isOpen` 由 true 变 false
的那一帧把记忆清成 false（不依赖时间/动画）。

## 3. 实现形态

- Panel 在 `fullView` 时加 `fixed inset-0 z-50`（Tailwind），并用 `data-side-pane-full-view`
  标记：`position: fixed` 同时绕开 Panel 的 `overflow: hidden` 与未定位的 PanelGroup，
  不需要改 `WorkspaceShellLayout`（1725 行 ratchet 文件）。
- 对话列留在原 flex 位置被盖住；因为组件树没动，卸载不发生在对话侧。
- `disabled` / 拖动条条件带上 `fullView`；退出后库的尺寸状态原样生效。

## 4. 与上游的差异（本批）

1. **没有「对话成为第一个 tab」**。上游把唯一的 SessionPane 用 CSS 定位进面板区域，
   依赖它自己的 shell 已有一个可定位的宿主；ACode 的对话列是 PanelGroup 里的兄弟 Panel，
   要把它塞进面板而不重挂载，需要改 `WorkspaceShellLayout` 的布局结构。首版不做：
   全屏面板盖住对话列，对话本身仍可达（退出即见）。
2. **没有浮动输入窗**（拖拽吸附 / 折叠最小化 / 回答气泡）。它建立在 (1) 之上：对话在面板里
   时才需要浮窗保证输入可达。上游 `ConversationHost`(615) 与 `model.ts` 的几何/吸附逻辑
   不移植。
3. **作用域是窗口而不是 Group**。上游给面板外框 `absolute inset-0`（相对 Group）；ACode 的
   Group 未定位且 Panel 带 `overflow: hidden`，改为 `fixed inset-0`，视觉等价、零壳层改动。
4. **记忆按 workspace**，不按 workspace + 对话 owner：ACode 的 `taskSidePaneMemory` 就是
   workspace 级（见该文件头注释：切 task 不应清空面板状态）。
5. 不移植快捷键 `toggleSidePaneFullView`：ACode 的快捷键命令表没有对应命令，按钮承担入口。

## 5. 时序

```
点全屏 ──► useSidePaneFullView.toggle ──► taskSidePaneMemory.sidePaneFullView = true
        ──► Panel className += fixed inset-0 z-50；隐藏拖动条；disabled
点恢复 ──► 记忆 = false ──► 回到布局流（库的尺寸状态未动）
面板关闭 ──► 记忆 = false（下一帧生效；面板本来就不可见）
切 workspace ──► 读该 workspace 的记忆
```

## 6. 验收场景

1. 面板打开时 tab 条右侧有全屏按钮；点击后面板盖满内容区，按钮变「退出全屏」（`aria-pressed`）。
2. 再点一次恢复：面板回到原来的分栏宽度，拖动条重新出现。
3. 全屏时打开浏览器/代码查看 tab，内容按窗口尺寸布局。
4. 全屏时关闭面板 → 重新打开是停靠态（记忆被清除）。
5. workspace A 全屏、切到 workspace B → B 不受影响；切回 A 仍是全屏。
6. 对话列在全屏前后不卸载（会话时间线滚动位置与草稿保持）。
