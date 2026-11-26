# 设置搜索（移植自上游 `settings-search`）

> 状态：**已落地（2026-11-26）**。上游参照：zai-org/ZCode v4.0.0（`a4b44451`，Apache-2.0）
> `ui/src/settings-search/`（9 文件 652 行）+ `docs/ui/settings-sidebar-layout.md#设置项模糊搜索`。
> 模块级审计：`docs/upstream-v4-feature-parity-2026-11-23.md` §6/§7。

## 1. 产品规则

- 设置页左侧栏（返回按钮下方）有搜索入口；输入即筛，回车/点击跳转。
- 匹配口径与上游一致：标签按**顺序字符子序列**匹配（不要求连续）；中文标签同时生成全拼与
  拼音首字母两组键（`pinyin-pro`）；英文大小写与空白归一（NFKC）。说明文字只做**片段包含**匹配。
- 结果分两类：**分区**（跳到该设置分类）与**设置行**（跳到分类并把该行滚到视野中间、聚焦，
  高亮约 2 秒后自动消失）。两类都只导航，不改任何设置值。
- 搜索索引是静态表（`SETTINGS_SEARCH_ITEMS`）：每项 = i18n 键（同时是定位 id）+ 分区 +
  说明键 + 可见性（`all` / `desktop` / `windowsDesktop`）。表里没有的行不产生行级结果，
  但其分区入口仍可命中。

## 2. 数据归属与接口

| 数据 | owner | 说明 |
|---|---|---|
| 分类与标题 | `settings/settingsPageConfig.ts` 的 `createSettingsPageConfig` | 分区级结果运行时由可见分区生成 |
| 行级索引 | `settings-search/settingsSearchIndex.ts` | 静态表；键必须两语言存在（测试守护） |
| 定位目标 | `SettingsSearchTargetContext`（SettingsPage 持有） | 行经 `SettingsRow.searchId` 声明 `data-settings-search-id` 并在挂载时消费目标 |
| 匹配算法 | `settings-search/settingsNavigationSearch.ts` | 纯函数，可单测 |

事件顺序：

```
输入 ──► results（按名称命中 rank 0 / 说明命中 rank 1 排序）
  └─选择──► onSelect({section, setting?})
              ├─► setActiveSection(section)（既有导航）
              └─► SettingsSearchTargetContext = {id}（行级）
                        └─► 目标行挂载/命中时 scrollIntoView + focus + 2s 高亮
```

## 3. ACode 适配差异

- 上游把搜索入口放在设置侧栏顶部（包在 `px-3 pb-3` 容器内，不随导航列表滚动）；ACode 同样
  放在返回按钮下方并包在 `px-2 pb-3` 容器里，复用同一按钮样式。**容器不能省**：按钮是
  `w-full`，缺少容器时会顶到 `aside` 边缘并横向溢出（实测 268px > aside 264px），左侧也与
  导航项（`nav` 的 `px-2`）对不齐。
- 上游索引 40+ 条对应上游设置项；ACode 索引按本仓键表重写：首批覆盖
  general（16 行）、appearance（4 行）、browser（1 行）；其余分区提供分区级入口。
  行级覆盖随各分区把 `searchId` 挂到 `SettingsRow` 逐步扩大，未挂的行不产生行级结果。
- `SettingsPage.tsx` 已到 god-component 行数棘轮上限（1347）：本批把左侧分区导航整体拆到
  `settings/SettingsSidebarNav.tsx`（行为逐字一致），SettingsPage 由 1347 降到 1322，
  搜索入口与定位上下文在腾出的行数内接入。
- 上游的 `workflow` / `computerUse` 可见性位保留在类型里；本批索引无使用它们的条目
  （对应分区由 `isSettingsSectionEnabled` 在分区级过滤）。

## 4. 验收场景

1. 索引完整性：每项 id/说明键在 zh-CN 与 en-US 都存在、分区真实存在、id 唯一
   （`packages/ui/test/settingsSearch.test.ts`）。
2. 匹配：顺序子序列、拼音全拼、拼音首字母、大小写/空白归一、空查询全命中（同测试）。
3. 选择分区结果 → 切到该分区，无行级高亮。
4. 选择行级结果 → 切分区 → 目标行滚入视野、获得焦点、短暂高亮；2 秒后高亮消失、焦点与分区保持。
5. 说明文字命中（如搜「代理」命中 HTTP 代理的说明）排序在名称命中之后。
6. 接线守护：SettingsPage 渲染搜索入口并提供定位上下文；`SettingsRow` 按 `searchId` 消费目标
   （同测试的源码断言）。

## 5. 未覆盖

- 行级定位只覆盖挂载了 `searchId` 的行（当前 general/appearance/browser 25 行）；其他分区
  命中后落在分区首屏。扩大覆盖只需给对应 `SettingsRow` 加 `searchId`，不需要改搜索实现。
