# 模型设置空态（无任何供应商时）

- 状态：**已落地（2026-11-26）**
- 关联：`docs/upstream-v4-feature-parity-2026-11-23.md`（设置面）、`apps/acode-cli/specs/settings-doc-style.md`

## 1. 问题

`PRESET_PROVIDER_SPECS` 与 `CODING_PLAN_PROVIDER_SPECS` 于 2026-10-30 按用户裁决清空（智谱家族
预设卡与订阅卡下线），导航组随之恒空。此时 `selectedNavItem` 恒为 `null`，而
`ModelProviderSectionDetail` 的 `!selectedNavItem` 分支返回的是 **loading 卡片**，导致：

- 新装用户（无自定义供应商）打开「模型设置」看到永久的「加载中...」；
- 加载早已完成（`provider-settings.getView` OK），空态被误报成卡住。

## 2. 产品规则

1. 加载完成且**没有任何可展示的供应商**（预设组、订阅组、自定义组都为空）时，右侧显示空态：
   标题「暂无自定义模型供应商」+ 一句说明 + 「添加供应商」主按钮。
2. 加载中（`loading || refreshing`）仍显示 loading 卡片；加载失败仍走既有错误 + 重试分支。
3. 模板选择器（`templatePickerOpen`）打开时优先渲染选择器，空态不覆盖。
4. 空态只提供入口，不新建任何状态：点击「添加供应商」复用既有 `setTemplatePickerOpen(true)`。
5. 一旦存在任一导航项（自定义或未来恢复的预设），空态不再出现。

## 3. 数据归属

| 数据 | owner | 说明 |
|---|---|---|
| 是否存在供应商 | `useModelProviderNavigation().navigationItems` | 唯一的导航事实源，空态不另算一套 |
| 加载态 | `useModelProviders().loading` + `refreshing` | 与既有 layout loading 同口径 |
| 模板选择器开关 | `ModelProviderSection` 本地 `templatePickerOpen` | 既有状态，空态只读不写 |

## 4. 验收

1. 无供应商 + 加载完成 → 空态可见、loading 卡片不出现（`packages/ui/test/modelProviderEmptyState.test.ts`
   源码断言 + i18n 两语言齐备）。
2. 加载中 → 空态不出现。
3. 有自定义供应商 → 空态不出现，导航与详情照旧。
