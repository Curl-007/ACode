# 对话选区批注 UI（`selection-comment` 移植）

> 状态：**立项（2026-11-26）**，未实现。上游参照：zai-org/ZCode v4.0.0（`a4b44451`，Apache-2.0）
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

移植：`textAnchor.ts`（503 行，按 400 行门禁拆两个文件）、`annotationActions.ts`、
`AnnotationNumber.tsx`、`SelectionCommentEditor.tsx`、`ConversationAnnotationMarks.tsx`、
`useSelectionCommentSupport.ts`、`contract.ts`。

不移植/改写：
- 上游 `useZCodeIntl` → `useACodeIntl`；`zcodeAgentService.supportsConversationQuoteComment`
  → ACode agent 服务同名能力查询（若服务面不提供，则按 Host 版本能力表推导，二者取一并在实现时定）。
- 上游 `ConversationSelectionTooltip` 整体替换为「在 ACode 既有 144 行 tooltip 上加第三动作」，
  不搬上游的 521 行版本（ACode 的两动作语义与侧聊链路是自有实现）。

## 5. 验收场景

1. 能力不支持（旧 CLI/查询失败）→ 无「批注」入口；支持 → 出现。
2. 选中一段正文 → 批注 → 非空保存 → composer chip 带评论文本；取消 → 不写入。
3. 空评论保存被拒（按钮禁用或提示）；评论 > 2000 字被截断/拒绝（实现时二选一并记录）。
4. 正文标记：同一句话在回答里出现多次时只标用户框选那一处；虚拟滚动卸载重挂后标记回到原位；
   文字校验失败时不画标记。
5. 删除批注 → 6 秒内可撤销；撤销失败（计数上限）提示计数错误。
6. 发送后 `buildPromptWithConversationSelections` 输出带 comment 的引用材料与批注指引
   （模型面测试已存在，扩一条 UI 引用带 comment 的端到端用例）。
7. 测试落点：`packages/ui/test/selectionComment*.test.ts`（锚点纯函数：偏移/规范化/还原失败；
   作用域存储：添加/删除/撤销/上限）与既有引用测试扩展。

## 6. 风险

- 作用域存储是全 composer 共用的引用列表：加 `id`/订阅/删除属于行为面变更，需回归
  「加入当前任务 / 侧聊提问」两条既有路径与计数上限。
- 正文标记依赖行内 DOM 结构稳定；Markdown 重排后靠文字校验兜底（宁可少画）。
