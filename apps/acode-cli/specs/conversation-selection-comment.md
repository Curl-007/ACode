# 对话选区批注 UI（`selection-comment` 移植）

> 状态：**已落地（2026-11-26）**。上游参照：zai-org/ZCode v4.0.0（`a4b44451`，Apache-2.0）
> `ui/src/selection-comment/`（11 文件 1.2k 行）+ `ui/src/v4/ConversationSelectionTooltip.tsx`（521 行）。
> 触发来源：A3 对话引用的显式延后项（`conversation-quote-context.md`:104「批注 UI 另立项」），
> 以及模块级审计 `docs/upstream-v4-feature-parity-2026-11-23.md` §6/§7 第 1 项。

## 1. 产品规则（上游为准）

- 用户在对话正文里选中一段文字，动作菜单多出第三项「批注」：打开输入浮层，收集一段
  ≤ 2000 字的评论文本；保存（trim 后非空）或取消后关闭。
- 批注 = 一段被选原文 + 评论，随同一条 **对话引用**（`ConversationQuote.comment`）发给模型。
  comment 字段与模型侧指引已落（`packages/shared/src/conversationSelection.ts`、
  `core/src/runtime/helpers/conversation-quotes.ts`），本立项只补 UI 与状态面。
- 正文被批注的片段显示编号标记，composer 侧的引用 chip 显示同一份批注；两处经同一作用域
  订阅，不做第二份状态。
- 删除批注给 6 秒撤销窗口；撤销失败（计数上限）提示 `chat.selections.limit.count`。
- 能力门：只有声明 `conversationQuoteComment` 的 CLI 才显示「批注」入口——旧 CLI 会静默剥掉
  引用上的 comment，用户看到批注而模型收不到。查询失败/旧 Host/远端未实现一律按不支持隐藏。

## 2. 数据归属与接口

| 数据 | owner | 说明 |
|---|---|---|
| 草稿批注与已发送批注 | `lib/conversationSelectionReference.ts`（作用域存储） | 需补：引用 `id`、`comment`、`anchor`；`subscribeConversationSelectionReferenceScopes`、`getSentConversationSelections`、`removeConversationSelectionReferenceFromScope`、`restoreConversationSelectionReferenceInScope` |
| 文字锚点 | `selection-comment/textAnchor.ts` 的纯函数 | 记录「来源行 → 第几个 `[data-conversation-selectable]` 区域 → 字符偏移 → 规范化文字」；还原时校验文字，校验不过不画标记 |
| 能力声明 | CLI v4 capabilities | 新键 `conversationQuoteComment`；Host 侧经 agent service 查询（`supportsConversationQuoteComment`），失败按不支持 |
| 标记渲染 | `v4/ConversationTimeline` 行装饰 | 只读作用域快照 + 锚点还原，不写任何状态 |

复用现有 DOM 契约：行 `[data-row-id]`、可选区 `[data-conversation-selectable]`（A3 已落，与上游同名）。

## 3. 事件顺序

```
选区 ──► SelectionActionMenu（加入当前任务 / 侧聊提问 / 批注）
                │ 批注
                ▼
     SelectionCommentEditor（冻结原文 + 锚点）
                │ 保存（非空 trim）
                ▼
 conversationSelectionReference 作用域存储（id/comment/anchor）
        │                          │
        ├─► composer 引用 chip      └─► 正文编号标记（锚点还原，失败不画）
        │
        └─► 发送：buildPromptWithConversationSelections 带 comment → 模型
```

## 4. 移植边界

落点（`packages/ui/src/selection-comment/`）：

| 上游 | ACode 落点 | 差异 |
|---|---|---|
| `textAnchor.ts` | `textAnchor.ts` + `selectionText.ts` | 按 400 行门禁拆两文件；**KaTeX/公式分支不移植**（ACode 不渲染 KaTeX，`.katex` 永无命中）；代码块（`diffs-container` Shadow DOM）分支保留 |
| `AnnotationNumber.tsx` | 同名 | 颜色 token 沿用 ACode（`icon-blue` / `foreground-subtlest` 同名存在） |
| `SelectionCommentEditor.tsx` | 同名 | 定位改用共用的 `v4/selectionAnchoredPosition.ts`（与动作菜单同一套夹取与箭头几何） |
| `ConversationAnnotationMarks.tsx` | 同名 | DOM 契约与 A3 一致：`[data-row-id]` / `[data-v4-timeline-message-layer]` / `[data-conversation-selectable]` |
| `annotationActions.ts` | `annotationActions.ts` + `lib/conversationSelectionAnnotations.ts` | 作用域写操作按 400 行门禁拆出到 lib（引用存储本体是 A3 的 `conversationSelectionReference.ts`，只加订阅/批注字段） |
| `useSelectionCommentSupport.ts` | 同名 | 上游查 agent 服务 `supportsConversationQuoteComment`；ACode 改查 v4 hello 的 `capabilities.conversationQuoteComment`（`hostSupportsConversationQuoteComment`），复用既有握手 |
| `ConversationAnnotationMarks` 挂载 | `ConversationAnnotationLayer.tsx` | 上游内联在 Timeline；ACode 收成一个自包含组件，Timeline 只加一处挂载 |

改写（不搬上游结构）：
- 上游 521 行的 `ConversationSelectionTooltip` 不搬：ACode 在既有 144 行 tooltip 上加第三动作
  「批注」（能力不支持时仍是「添加到当前任务」）；批注原文与锚点在选区还活着时冻结。
- 发送面：`ConversationComposer` 的 `conversationQuotes` 映射补 `comment`；`anchor` 只给渲染层，
  不进发送载荷（schema 亦不认识）；发送成功后 `recordSentConversationSelections` 记入已发送集合。
- composer chip 通过 `subscribeConversationSelectionReferenceScopes` 跟随批注编辑/删除刷新。

## 5. 验收场景

1. 能力不支持（旧 CLI/查询失败）→ 无「批注」入口；支持 → 出现。
2. 选中一段正文 → 批注 → 非空保存 → composer chip 带评论文本；取消 → 不写入。
3. 空评论保存被拒（按钮禁用或提示）；评论 > 2000 字被截断/拒绝（实现时二选一并记录）。
4. 正文标记：同一句话在回答里出现多次时只标用户框选那一处；虚拟滚动卸载重挂后标记回到原位；
   文字校验失败时不画标记。
5. 删除批注 → 6 秒内可撤销；撤销失败（计数上限）提示计数错误。
6. 发送后 `buildPromptWithConversationSelections` 输出带 comment 的引用材料与批注指引
   （模型面测试已存在，扩一条 UI 引用带 comment 的端到端用例）。
7. 测试落点：`packages/ui/test/conversationSelectionAnnotations.test.ts`（8 例：去重与批注更新、
   编辑回原文、删除/撤销、已发送集合、悬停广播、作用域订阅、rewind 清理、能力位）+
   `packages/ui/test/selectionCommentAnchors.test.ts`（5 例：文字规范化、DOM 契约、能力门控结构、
   发送载荷只带 comment、批注层单一数据源）。锚点的描述/还原依赖真实 DOM Range，仓库无 jsdom
   先例，真机行为未在本批自动化（如实记录）。

## 6. 风险

- 作用域存储是全 composer 共用的引用列表：加 `id`/订阅/删除属于行为面变更，需回归
  「加入当前任务 / 侧聊提问」两条既有路径与计数上限。
- 正文标记依赖行内 DOM 结构稳定；Markdown 重排后靠文字校验兜底（宁可少画）。
