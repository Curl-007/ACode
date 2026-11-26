# Markdown 中文紧贴裸 URL 的边界修正

> 状态：**已落地（2026-11-26）**
> 上游参照：zai-org/ZCode v4.0.0（`a4b44451`，Apache-2.0）`ui/src/lib/markdownCjkBareUrl.ts`（196 行），
> 调用点 `components/ai-elements/message.tsx` 的 markdown 归一化链
> 关联：`docs/upstream-v4-feature-parity-2026-11-23.md` §9.1 第 3 项

## 1. 产品规则

- 目标：让**中文正文里紧贴的裸 URL** 在 GFM 解析后成为可点链接，且不吞掉紧随其后的中文标点与强调符。
- 触发条件：URL（`http(s)://` 或 `www.`）后面**直接**跟着 CJK 边界字符（CJK 标点，或
  `*`/`_`/`~` 之后紧跟 CJK 字母）。只有真被 CJK 截断的 URL 才改写，其余文本逐字保持。
- 改写方式：`http(s)` 裸 URL → `<url>`（autolink）；`www.` → `[url](http://url)`。
- 不改写的位置：
  - 围栏代码块内（fence 行允许任意空白与 `>` 前缀；闭合要求同种标记且长度不短于开启）
  - 非列表项的 4 空格 / Tab 缩进行
  - 行内 code span 内（按反引号标记配对切分）
  - 已经是链接标签内部的 URL（`[...]` 深度 > 0）
- URL 尾部按 GFM 规则裁掉 `? ! . , : * _ ~`；`)` 只在右括号多于左括号时裁掉。

## 2. 数据归属与接口

| 项 | owner | 说明 |
|---|---|---|
| 归一化 | `lib/markdownCjkBareUrl.ts` 的 `normalizeMarkdownCjkBareUrls(markdown)` | 纯函数，无 React / 无 DOM，可直接单测 |
| 调用点 | `components/ai-elements/message.tsx` 的 `targetMarkdown` memo | 与既有的 image-block / math / artifact 归一化同链，顺序见下 |

调用链（本仓）：

```
rawMarkdown
  └─► projectACodeFileCitations → projectAssistantVisualizeReferences   （citation / visualize 投影）
        └─► normalizeConsecutiveMarkdownImageBlocks
              └─► normalizeMarkdownCjkBareUrls                            ← 本项
                    └─► normalizeMessageSingleDollarMath
                          └─► rewriteMarkdownArtifactImageSources
                                └─► Streamdown
```

放在 citation 投影**之后**、math 与 artifact 改写**之前**：citation 投影会改写正文，
先投影再判 URL 边界才看得到最终文本；math/artifact 的改写不产生新的裸 URL，
放在它们之前可保证它们看到的仍是原始行结构。

## 3. 与上游的差异

- 逐字移植（含注释中的两段 Bugfix 说明），文件头加 Apache-2.0 署名。
- 本仓调用链多一层 `projectAssistantVisualizeReferences`（上游是 `::gen-ui`，本仓是
  `::visualize`），插入位置在 CJK 归一化之前，语义不受影响。
- 上游该文件的 `isInsideLinkLabel` 等内部函数不导出，本仓同样只导出
  `normalizeMarkdownCjkBareUrls` 一个符号。

## 4. 验收场景

期望值全部由**上游同版本实现实测**得到，不是手推（`www.` 与尾部标点两条尤其反直觉）：

1. `详见https://example.com/a。` → `详见<https://example.com/a>。`
2. `**https://a.site**（说明` → `**<https://a.site>**（说明`（上游 Bugfix 1 的场景）。
3. `看 www.example.com/path吧` → **保持原样**。`www` 分支的 CJK 边界要求前一个字符是
   强调符（`*`/`_`/`~`），普通汉字 + 空格不满足，故不改写。这是上游既有行为，逐字保留。
   `*www.example.com/path（说明` → `*[www.example.com/path](http://www.example.com/path)（说明`。
4. 围栏代码块（含引用块 `>` 前缀、列表内缩进）里的字面量 URL 不被改写。
5. 非列表项的 4 空格缩进行整行跳过。
6. 行内 `` `https://example.com/x中` `` 不被改写。
7. 已经是 `[文字](https://example.com/x中)` 的 URL 不被二次改写。
8. 只有真被 CJK 边界截断才改写：`见https://example.com/a!!!` 保持原样（`!` 不是 CJK 边界）；
   `见https://example.com/a。!!!` → `见<https://example.com/a>。!!!`。

自动化覆盖：`packages/ui/test/markdownCjkBareUrl.test.ts`（8 组，纯函数直测）。
