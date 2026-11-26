# 动态工作流三档的模式图标

> 状态：**已落地（2026-11-26）**
> 上游参照：zai-org/ZCode v4.0.0（`a4b44451`，Apache-2.0）
> `ui/src/components/icons/dynamicWorkflowModeIcons.ts`（34 行，3 个图标）
> 关联：`docs/upstream-v4-feature-parity-2026-11-23.md` §9.1「动态工作流模式图标」

## 1. 产品规则

- 设置页「动态工作流」三档（关闭 / 按需 / 始终开启）各有一个语义图标，让三档在同一列表里
  能被形状区分，而不是只靠文字。
- 三个图标都从 Lucide `Workflow` 的两个方框与连线出发：

| 模式 | 图标形状 | 语义 |
|---|---|---|
| `alwaysOn` | 两方框实线相连 | 完整工作流始终生效 |
| `onDemand` | 第二方框**虚线** | 要等命令才落地 |
| `disabled` | 两方框 + 一道斜线 | 关闭 |

- 图标继承主题前景色、全局线宽与层级透明度（用 `createLucideIcon` 生成，不手写 SVG）。

## 2. 与上游的差异

上游把三档做成 `Select` 下拉，图标作为 `SelectRichItem` 的 `icon`；ACode 的分区是
**单选列表**（`role="radiogroup"` + 每项一个 `button[role="radio"]`），左侧
`CircleIcon` 是选中指示器。

因此本仓不改交互模型，只把模式图标加在标签前：

```
[○] [⊞-⊞] 始终开启
[●] [⊞-┈] 按需          ← 默认
[○] [⊞-⊞/] 关闭
```

`CircleIcon` 保留为选中指示器（选中时实心填充）；模式图标是纯装饰（`aria-hidden`），
不承担选中语义——`aria-checked` 仍由 `CircleIcon` 所在的 `button` 承担。

## 3. 数据归属

图标是纯展示常量，无状态、无服务依赖：

| 项 | 归属 |
|---|---|
| 图标定义 | `components/icons/dynamicWorkflowModeIcons.ts`（三个 `createLucideIcon` 导出） |
| 模式 → 图标映射 | `settings/DynamicWorkflowSection.tsx` 内 `MODE_ICONS` 常量表 |
| 当前模式 | 仍唯一来自 `useDynamicWorkflowAvailability()`（本批不碰） |

## 4. 验收场景

1. 三档在同一列表里图标形状不同：始终开启两个实线方框，按需第二框虚线，关闭多一道斜线。
2. 图标随主题明暗变色（继承 `currentColor`），不写死颜色。
3. 选中态仍由 `CircleIcon` 实心填充表达；图标不随选中变化。
4. 图标 `aria-hidden`，读屏只读 `aria-label`（模式名）。
5. 深色/浅色、桌面/手机 Web 布局下图标不撑破行高。
