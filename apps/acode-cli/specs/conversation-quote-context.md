# Spec：结构化对话引用（conversation quote context）

> 状态：第一批上游移植 A3（`docs/upstream-v4-feature-parity-2026-11-23.md`）。
> 来源与许可：机制移植自 `zai-org/ZCode` v4.0.0（Apache-2.0，Copyright 2026 Z.AI Co., Ltd，
> commit `a4b44451`），上游落点 `runtime/helpers/conversation-quotes.ts` 与
> `conversationSelection.ts` 的 quotes 面。台账登记 `third-party/copied-components.json`。
> 品牌归一 zcode→acode；模型面文本恒英文（prompt-language-policy.md R1）。

## 1. 背景与目标

ACode 现有对话引用走 **prompt 尾块**：composer 把选区序列化成 `# userselect:` 块拼进正文，
行渲染再解析剥掉。缺陷：引用混入 canonical 用户正文——编辑/重试/冷恢复都要重新解析文本，
批注（用户对选区的提问）没有独立字段，子代理来源无法区分。

本移植把引用升级为**结构化 intent 字段** `conversationQuotes`：
- canonical 正文保持用户真实输入；引用只在**模型边界**转为 `<conversation_quote>` 材料。
- 引用随 intent 贯穿 admission → queue → runtime → 持久化 → 投影 → 行渲染，冷热同形。
- 兼容：旧消息的 userselect 尾块解析保留（历史行照常渲染）；新发送不再产尾块。

## 2. 线格式（shared 唯一事实源）

`packages/shared/src/conversationSelection.ts`（新文件，schema + 常量）：

- `conversationQuoteSchema`：`text`（≤8000）、`path?`、`senderName?`、`senderId?`、
  `messageId?`、`sentAt?`（ISO datetime offset）、`comment?`（≤2000，用户批注）、`agent?`（≤200，子代理类型）。
- `conversationQuotesSchema`：数组 ≤8 条，text 总长 ≤16000（refine）。
- 常量：MAX_TEXT_LENGTH=8000 / MAX_COUNT=8 / MAX_TOTAL_LENGTH=16000 / MAX_COMMENT_LENGTH=2000 / MAX_AGENT_LENGTH=200。

登记点（全部 optional，additive，旧 CLI z.object 静默丢键 fail-closed）：
- `command.ts`：`sendText.conversationQuotes`、`editUserQuery.conversationQuotes`、`editQueueItem.conversationQuotes`。
- `input-intent.ts`：`conversationInputIntentSchema.conversationQuotes`（queueItemSchema 经 extend 自动继承）。
- `rows.ts`：`userInputRowSchema.conversationQuotes`。
- contracts `TurnInputIntentMetadata.conversationQuotes`（协议无关 metadata，bootstrap 在事件边界组装）。

**createSession.firstInput 不带 quotes**（沿上游）：ACode 草稿首发主路径是预热 sendText（携带
quotes）；无预热 fallback 的 createSession 路径本批不携带结构化引用——composer 已不再产尾块，
该 fallback 路径的选区 chips 不显示（正文与模型行为不受影响）。补齐 firstInput 契约另立项。

## 3. 模型边界（core 唯一转换点）

`runtime/helpers/conversation-quotes.ts` 的 `withConversationQuotes(text, quotes)`：
- quotes 非空 → 正文后追加 `<conversation_quote>\n{JSON}\n</conversation_quote>`。
- 任一批注非空 → 追加英文指引：批注是用户对该选区的提问/指令；`agent` 字段标明产出该文本的子代理。
- **只做文本派生**，不执行控制命令、不投递；canonical 正文与历史 text 字段不被污染。
- 上游 botGroupSource 分支**不搬运**（ACode 无群聊来源模型，B4 另立项）。

调用点（三处，全部在模型材料构造边界）：
1. `turn.ts` 普通输入：`buildRuntimeUserEntriesFromTurn(withConversationQuotes(input, intent?.conversationQuotes), …)`。
2. `steering.ts` guide/queue drain：`buildUserContentFromTurn(withConversationQuotes(pendingInput.input, pendingInput.intent?.conversationQuotes), …)`。
3. `message-persistence.ts` persistUserPrompt 的 text part：`withConversationQuotes(input, intent?.conversationQuotes)`。
   canonical `conversationInputIntent.text` 仍存原始正文（buildPersistedConversationInputIntent 透传 quotes）。

`hasSteerInput` 增加 quotes 判定：引用-only 输入（正文空、无附件）合法。

## 4. 贯穿链路（bootstrap）

```text
sendText payload.conversationQuotes
  → session-flow：空校验放行 quotes-only；submissionIntent 携带
  → input-intent.ts：inputIntentMetadata / FromCanonical / FromQueueItem 三构造器透传
  → TurnStarted.intent → event-normalizer fact.conversationQuotes
  → product-projection：userInput row.conversationQuotes + row.text 用 intentText（canonical 正文）
  → registerCanonicalUserRowTarget.intent.conversationQuotes（编辑/重试回读）
```

- `editUserQuery`：payload.quotes 缺省 = 保留原 intent.quotes；显式 [] = 清空。空校验同 sendText。
- `editQueueItem`：payload.conversationQuotes 透传 → `editPendingInputById` 新增可选
  `conversationQuotes` 参数：在场时合成新 intent（`{...原 intent, conversationQuotes}`），
  TurnSteerQueued 事件与持久化同步更新；缺省保留原值。
- `fork-edit-retry.ts` startCanonicalIntent：editUserQuery 的 payload.quotes ?? editTarget.intent.quotes。
- 冷恢复：conversationInputIntent.conversationQuotes 经既有 hydration 回读（schema additive）。

## 5. UI

- composer 发送：`serializeComposerPromptContexts` 的 conversationSelections 传 []（不再产尾块）；
  `onSendText` options 新增 `conversationQuotes`（从当前选区 references 映射 8 字段）。
- SessionPane：sendText payload 携带 quotes；handleEdit 增 quotes 参数（缺省保留、[] 清空）；
  配置失败自动重发回读 row.conversationQuotes。
- ConversationRowView：`row.conversationQuotes` 在场时覆盖 parsedPrompt.conversationSelections
  （结构化优先，旧尾块解析兜底）。
- ConversationQueuePanel：`item.conversationQuotes` 在场时覆盖 parsedInput.references。
- 编辑态（composer edit / queue edit）提交完整引用列表：`conversationQuotes ?? []`。

## 6. 状态所有者与不变量

- quotes 的唯一 owner 是 canonical intent（admission 固定）；queue/guide/runtime/transcript
  只携带同一份，不允许各层重建（沿 input-intent.ts 既有纪律）。
- row.text 恒为 canonical 正文（intentText）；模型材料是派生，不落 row。
- 旧 CLI 收到新字段静默丢弃（fail-closed）；旧 Host 不发该字段，行为不变。
- 偏斜：新 CLI + 旧桌面 → row 带 quotes 但旧 UI 忽略（text 已是干净正文，旧 UI 不再看到尾块——
  新发送的引用在旧 UI 不显示 chips，可接受降级，正文与模型行为不受影响）。

## 7. 验收场景（测试钉死）

1. withConversationQuotes：正文分离、JSON 材料、批注指引（有批注才追加）、无 quotes 原样返回。
2. 线格式：≤8 条、单条 ≤8000、总长 ≤16000、批注 ≤2000；strict 拒多余字段。
3. 持久化 intent：queued/drained 两态 canonical text 不被模型材料污染，quotes 透传。
4. editPendingInputById：quotes 在场合成新 intent；缺省保留。
5. 投影：quotes 在场 row.text=intentText；editTarget.intent 回读 quotes。
6. 空校验：quotes-only 的 sendText/editUserQuery 不被拒。

## 8. 不做

- 不搬 botGroupSource/群聊分支（B4 另立项）；不做批注 UI（comment 字段先落协议与模型面；
  composer 批注交互已在 `conversation-selection-comment.md` 立项）；不改 createSession.firstInput 契约。