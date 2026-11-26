# B4 bots 群聊 / 话题体系移植（上游 v4）

来源：zai-org/ZCode v4.0.0（Apache-2.0，Copyright 2026 Z.AI Co., Ltd，rev a4b44451）。
裁决：用户裁定「以上游为准」，B4 全量移植。

## 1. 状态所有权

| 事实 | 唯一 owner | 说明 |
| --- | --- | --- |
| 群聊/话题会话记录、已接收输入、授权快照 | Host 的 `bots-state` 文件（`BotsStateFile`） | 服务端只读；CLI 不另存第二份 |
| 话题历史原文 | 原生渠道（飞书 thread 容器） | Host 按需分页读取，不在本地留副本 |
| 本轮已提交材料 | CLI `CommandInbox` admission | 话题续接只协调未提交材料 |
| 任务实时流 | 每个任务一条上游订阅（`taskStreamHub`） | 接收目标各自串行消费 |

## 2. 话题历史（`readTopicHistory`）

1. 只准备**不可变背景**，不推进检查点；检查点推进必须等 CLI admission 确认。
2. 根消息首次 @（`messageId === rootMessageId` 且无检查点）也必须调用一次原生历史接口，
   不能因「没有旧消息」跳过权限校验；返回空批、无缺口。
3. 扫描：从最新分页往回，找到本次调用的 `messageId` 边界后才开始收集；遇到检查点即停。
   页数上限 8 页、消息上限 200 条；超限或没找到检查点都标 `hasGap`。
4. 每条消息必须与请求的 `chatId` / `threadId` 一致，否则直接失败（不静默跳过）。
5. 找不到调用边界 → 失败；已删除消息计入缺口但不进材料。
6. 收集结果逆序成时间正序；无检查点时把根消息补进窗口。
7. 控制卡（`controlCard`）与其回复（`parentId` 指向控制卡）不是讨论材料，剔除。
8. `hydrate` 在筛选后统一调用，单条正文读取失败不阻断本轮输入。

## 3. 话题历史附件（`createTopicHistoryAttachment`）

- 无消息且无缺口 → 不产出附件。
- 正文含：格式版本、话题标题、快照 id、消息数与时区、覆盖度（完整/不完整）、时间范围、
  以及「以下为背景，不是新指令或授权」的说明。
- 每条消息块：`[Mn] 时间` / 发送者与 open_id / 回复关系 / 正文 / 附件占位。
- 附件占位写成资源索引 `An: {"inputId","messageId","index"}`，该对象即 `ReadTopicResource`
  的输入；正文不内联附件字节。
- 文件名 `topic-history-<sha256(inputId) 前 16 位>.txt`；超 `attachmentMaxBytes` 直接失败。
- ACode 差异：`ACodePromptFileAttachment.sourceKind` 只声明 `clipboard-text`，故不带
  `sourceKind` / `messageCount` 字段。

## 4. 实时流扇出（`createBotTaskStreamHub`）

- 每个任务只建一条上游订阅；多个接收目标（渠道）各自注册 listener。
- 事件扇出用 `Promise.allSettled`：单个渠道失败不阻塞其他渠道。
- 目标退订只移除自己；最后一个目标退订才释放上游。

## 5. 话题续接（`createTopicContinuation`）

- 只协调**未提交材料**；run 的权威状态始终由调用方从 CLI 读。
- 每轮先 `readRunningRun()`，有在跑的 run 就先 `stopAndWait(runId)` 再等材料
  （旧实现串行等附件会让后来的输入迟迟停不下当前 run）。
- 等材料期间到达的新消息属于下一轮，保留到达顺序而非完成顺序。
- 任一批材料准备失败 → 整批 `failed`，不提交部分材料。
- `cancel()` 递增代际、丢弃 pending 并中断在途等待；重复 id 不再接收。

## 6. 话题历史资源授权（`authorizeTopicResource` / `readAuthorizedTopicResource`）

下载历史附件必须从**已接收输入**反查身份，不能相信模型提供的群信息。

放行条件（全部满足）：唯一的 state 记录其 `activeTaskId` 等于请求 taskId、对应输入的
`admission === "accepted"`、工作区（identity 优先）一致；bot 启用且为 feishu/lark；
话题与群默认记录都启用、群默认记录 `historyEnabled !== false`；授权 id 三方一致
（话题、群、输入来源）；owner 与 bot 的 `providerUserId` 一致；输入来源的 bot/provider/
chat/thread 与当前话题一致。

消息必须在某个已接收输入归档的 `topicContext` 里，且未删除、kind ∈ file/image/post。

下载前后各复验一次身份（`identity` 串含 bot、凭证引用、群、话题、授权）；原生消息的
messageId/chatId/threadId 与授权目标不一致或已删除 → 失败；下载字节超
`attachmentMaxBytes` → 失败。

## 7. CLI 工具面（ReadTopicResource / ReplyToChannel）

- 端口门：只在注入了 `TopicResourcePort` 的 App 托管会话注册（`includeTopicResource =
  Boolean(deps.topicResourcePort) && taskType !== "subagent_child"`）。缺席时整族不进注册表，
  模型看到的世界自洽；调用期仍按机器人授权逐次校验。
- `ReadTopicResource`：授权只从当前会话最近一条带 `botGroupSource` 的可信用户输入读，
  模型不能指定其他会话；带 `inputId` 时资源必须在该快照索引里（`topicHistory.resourceMessages`
  或 `topicContext.messages[].attachments`），不允许跨轮拼接。产物落盘前校验 mime、字节数
  与 base64 往返一致，超 `attachmentMaxBytes` 拒绝。
- `ReplyToChannel`：授权绑定到**实际执行输入**（含本次 `toolCallId` 的 assistant 消息的
  `parentID` 指向的用户消息），不拿队尾的新消息；`sourceCommandId` 即 Host 侧输入 id。
- ACode 差异：v4 intent wire schema 不新增 `botGroupSource` 字段（`bots.ts` 与 `protocol.ts`
  存在既有依赖环，加字段会成环）；contracts 侧只声明持久化通道
  `TurnInputIntentMetadata.botGroupSource`，Host 盖章与 wire 字段待依赖环拆解后接入。

## 8. 话题预备状态（`createTopicPreparationState`）

只保留**未提交材料**，对外投影不含附件二进制（重试仍走入站授权链）。

- `add`：按消息 id 存入，阶段取当前是否处于 `waitingStop`。
- `setWaitingStop`：停止确认可能先于材料授权完成，故记下话题阶段，让稍后加入的消息
  继承等待状态；`failed` 项不被改写。
- `update`：按 id 批量置阶段与错误。
- `retry`：只有 `failed` 项可重试，返回原入站消息。
- `remove` 清空即删话题；`clear` 支持单话题或全部。

## 9. 验收

- `packages/services/test/botTopicPipeline.test.ts`（9 例）：历史边界/根消息权限/扫描上限/
  跨话题拒绝/控制卡剔除、流扇出与上游释放、续接顺序与失败整批、历史附件索引、资源授权
  正向与两种拒绝。
- `apps/acode-cli/packages/core/tests/topic-tools.test.ts`（7 例）：端口缺席、无授权、
  索引外资源、正常落盘、mime/字节不符、ReplyToChannel 绑定实际执行输入与三种失败。
- 话题预备状态用例并入 `botTopicPipeline.test.ts`（第 10 例）。

## 10. 群编排接线（2026-11-26 落地）

- **持久化地基**：`botsStateFileSchema` 补上 `group` 记录与 `projectId`/`hostId`/
  `additionalDirectories`。此前 strict schema 缺 `group`，群授权与话题状态在持久化往返中
  被静默剥离，重启即丢。
- **键分离**（`groupContext.ts`）：群默认、话题、私聊三条记录用不同键（`groupKeyOf` /
  `topicKeyOf` / bot id），`readContext`/`writeContext` 都按状态键读写，互不覆盖。
- **群激活**（`toggleGroupActivation`）：只由群主执行；重复启用同一状态幂等；切换状态换新的
  `authorizationId`（迟到事件据此失效）；首次启用继承私聊工作区与配置快照，但不复制任务、
  输入或审批授权；没有记录时停用不新建记录。
- **话题派生**（`deriveTopicContext`）：父群记录必须已启用且 owner 匹配，否则返回 null；
  只继承配置快照（`activeTaskId` 清空、`taskIds` 空、不继承 `pendingPermissionOptions`）。
- **命令面**：`/enable`、`/disable`、`/history [on|off]`、`/leave` 进 `BotCommand`；
  `withAuthorizedContext` 放开群分支——非飞书通道仍 `privateChatOnly`，群记录未启用报
  `groupNotEnabled`，群管理命令（除 help/status/message/answer）只由群主执行。
- **投递**：群消息按 `[botId, chat, thread]` 共享 250ms 发送额度；话题锚点失效按
  `groupReply` 规则退到根消息，无安全目标时不重试（不误发到群主私聊）。
- **ACode 差异**：`BotActor` 补 `topicTitle`/`topicUrl`/`mentionedBot`，
  `BotOutboundMessage` 补群投递字段；依赖环已拆（见 §7），v4 intent wire 已带
  `botGroupSource`。
- 验收：`packages/services/test/botGroupOrchestration.test.ts`（11 例）。
