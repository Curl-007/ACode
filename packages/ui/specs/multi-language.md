# 多语言：ja-JP / ko-KR / ru-RU

> 状态：**已落地（2026-11-30）**：五份词典 + 语言切换 + 系统语言识别；译文来源与缺口见 §3
> 上游参照：zai-org/ZCode v4.0.0（`a4b44451`，Apache-2.0）
> `ui/src/i18n/locales/{ja-JP,ko-KR,ru-RU}.ts`（各约 8.8k 行，上游同名文件按 key 移植）
> 关联：`docs/upstream-v4-feature-parity-2026-11-23.md` §9.1「多语言 ja-JP / ko-KR / ru-RU」

## 1. 产品规则

- 界面语言从两语扩到五语：`zh-CN` / `en-US` / `ja-JP` / `ko-KR` / `ru-RU`
  （`@acode/shared` 的 `SUPPORTED_LOCALES`，顺序即设置页与侧栏菜单的展示顺序）。
- 语言偏好仍是 `system` + 五语；`system` 按系统语言前缀识别：`zh→zh-CN`、`ja→ja-JP`、
  `ko→ko-KR`、`ru→ru-RU`，其余回 `en-US`。
- 每份词典都是**完整键集**（与 en-US 逐键对齐）：`formatMessage` 缺 key 时回退到 id 本身，
  所以不允许出现键集缺口。没有译文的键保留英文原文，界面读起来是「未翻译」，不是「乱码/键名」。
- 词典仍按语言懒加载：只有当前语言的词典驻留（renderer-memory-budget 规则 7）。

## 2. 状态与接线

| 位置 | 变更 |
|---|---|
| `@acode/shared` | `SUPPORTED_LOCALES` / `isLocale`；`Locale` 联合类型；`localeSchema` 与偏好 schema 接受五语；桌面菜单/关于窗等 `Record<Locale, …>` 表改为 `Partial` + 英文兜底 |
| `IntlProvider` | 系统语言识别扩到 ja/ko/ru；`isLocale` 用共享实现 |
| `localeMessages` | 三份新词典的懒加载入口 |
| 设置页 / 侧栏菜单 / LocaleSwitcher | 五语选项；语言名用各语言自称（日本語 / 한국어 / Русский） |
| `packages/provider` tsconfig | 补 `references: [../shared]`：它经 package exports 读到 shared 源码，缺工程引用时用不了 shared 的 `.d.ts`（顺带修掉一个存量类型环境问题） |

## 3. 译文来源与已知缺口

- `ja-JP` / `ko-KR` / `ru-RU` 由上游 v4.0.0 的**同名词典**按键移植（各命中约 5.4k / 6.6k 键，
  约 82%），品牌名 `ZCode` 一律替换为 `ACode`。
- 仅当**占位符集合与 en-US 完全一致**时才采用上游译文：同名键在不同产品里语义会漂移
  （例：上游 `chat.toolCall.workflow.hole.*` 用 `{name}`，ACode 用 `{stage}`；上游
  `remote.selectDirectoryDescription` 带 `{method}`，ACode 不带）。占位符不一致或上游值为空串
  时保留英文原文——宁可读英文，也不能渲染出未替换的 `{method}` 或丢掉 ACode 传入的值。
- 其余约 1.2k 个 ACode 自有键暂无译文，保留英文原文。补译文只需改对应 locale 文件，
  键集与占位符由 `localeDictionaries.test.ts` 钉住。
- 原生桌面菜单 / 关于窗 / 系统通知等 main 侧小词表只有中英两份，其他语言回退英文（§2 表）。

## 4. 验收场景

1. 设置页语言下拉与侧栏菜单各列出五种语言；选择后界面即时切换（词典懒加载完成后原子换载）。
2. 系统语言为 ja/ko/ru 且偏好为 `system` 时，首次启动落在对应语言。
3. 任一语言的词典与 en-US 键集一致、占位符一致、无上游品牌名残留（单测钉住）。
4. 没有译文的键显示英文原文。
5. 语言偏好持久化与跨窗口广播沿用既有通道（五语只是枚举变宽）。
