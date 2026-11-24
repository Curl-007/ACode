# Spec：手机远控输入预测（remote input prediction / ghost hint）

> 状态：第一批上游移植 A5（`docs/upstream-v4-feature-parity-2026-11-23.md`）。
> 来源与许可：机制与实现移植自 `zai-org/ZCode` v4.0.0（Apache-2.0，Copyright 2026 Z.AI Co., Ltd，
> commit `a4b44451`），上游规格 `docs/web-remote-control/mobile-input-prediction.md`。
> 台账登记 `third-party/copied-components.json`（id: remote-input-prediction）。
> 品牌归一 zcode→acode；**提示词按本仓 `prompt-language-policy.md` R1 重写为英文**（上游中文提示词不搬运）；
> 环境变量 `ZCODE_REMOTE_INPUT_PREDICTION` → `ACODE_REMOTE_INPUT_PREDICTION`。

## 1. 目标与边界

手机远控输入框在合适时机显示灰色预测文本（ghost hint），点按采纳。本仓交付 **Host（桌面/CLI）侧全部链路**：
v4 只读查询、线格式、能力位、Host 开关、CLI 旁路模型调用。手机 UI 消费端不在本批范围
（上游消费端在 KMP App，本仓手机走浏览器 replayable；浏览器端消费另立项）。

- **只读**：预测不写会话历史、不进对话转录、不做 CAS。一次预测经 `generateWorkspaceText`
  走与标题生成相同的辅助模型链路（会话事件日志追加 ModelRequest/ModelComplete，与标题 sidecar 同款）。
- **existing-only**：Host 与 CLI 都不为预测拉起运行时/冷恢复会话；会话不在内存 → 无 hint。
- **失败静默**：开关关闭、无运行时、旧 CLI（-32601）、无模型、超时、模型失败、schema 不符
  一律回 `unavailable`，不向客户端抛业务错。RPC 通道本身的错误照常抛出，客户端视为无 hint。

## 2. 链路

```text
客户端 IACodeAgentService.conversationInputPredictionV4(target, params)
  → Host 开关关闭 → 直接回 unavailable，不转发
  → 开关开启 → getReadOnlyClient(existing-only)，绝不为预测拉起 CLI
  → CLI v4/conversation/inputPrediction（bootstrap handler，不经 v4Gateway——无会话投影依赖）
      ConversationInputPredictionHandler：同会话替代、16 条 LRU、降级
  → core input-prediction-sidecar：上下文组装、英文提示词、解析、后过滤、决策
  → app.generateWorkspaceText(querySource="input_prediction")：辅助档位，一次非流式调用
```

## 3. 线格式（shared `acode-protocol-v4/input-prediction/contract.ts`，唯一定义）

方法 `v4/conversation/inputPrediction`（`V4_METHODS.conversationInputPrediction`）。

请求（strict）：`sessionId`（≥1）、`revision`（int≥0，客户端当前快照修订，参与缓存键）、
`draft?`（≤4000 字符，缺省/纯空白=预测下一条输入）、`requestId?`（1..128，原样回显）。

响应（strict）：`decision` ∈ `show | suppress_below_threshold | suppress_no_context | unavailable | cancelled`、
`candidates`（0..3，按 confidence 降序）、`topConfidence`（0..1，无候选=0）、`requestId?`。

- 候选 `text` 是**接在草稿后面的文本**（草稿为空时即整条输入）：1..40 UTF-16 code unit、单行、
  非纯空白、**不 trim**（英文续写可以以空格开头）；`confidence` 0..1。
- `show` 门槛：top confidence ≥ 0.80（宁缺毋滥）。
- 除 `cancelled` 外客户端须再核对 requestId/revision 仍最新，否则丢弃。

## 4. 能力位与开关（同一判定，两处消费）

- `hello.capabilities.inputPrediction`（`hostCapabilitiesSchema` 可选布尔，非 strict，线兼容）：
  `=== true` 才允许客户端发起；缺席 = 老 Host = 不得发起。
- Host 开关 `packages/services/src/acode-agent/inputPredictionSwitch.ts`：
  环境变量 `ACODE_REMOTE_INPUT_PREDICTION`，trim 后未设置/空 → 缺省**开启**；`"1"` 开启；其余任何值关闭。
  每次 hello 与每次请求重新读取；运行中改进程 env 不生效（需重启）。
- 能力位声明与方法转发门禁共用 `isRemoteInputPredictionEnabled()`，二者不可能不一致。
- 缺省开启沿上游 2026-10-23 用户裁决（所有渠道默认开；每次请求调用一次模型有成本，关闭设 `=0`）。
  本仓沿用该缺省；如后续改设置项，须同步更新本 spec。

## 5. CLI 侧行为（bootstrap `input-prediction-handler.ts`）

- **同会话替代**：同 sessionId 只保留一个在飞预测；新请求到达立即 abort 旧请求，旧请求回 `cancelled`。
  不同会话互不影响。
- **缓存**：`(sessionId, revision, normalizedDraft)` 键，16 条 LRU（跨会话共享），只缓存终态
  （`unavailable`/`cancelled` 不缓存）。命中不调模型，只换本次 requestId。纯空白草稿与无草稿同键。
- **超时**：单次模型调用 20s（`INPUT_PREDICTION_MODEL_TIMEOUT_MS`）；超时与外部取消合并为一个
  signal，且即使模型执行面不响应 abort 也立即放弃等待（raceAbort）。
- **dispose**：连接断开/进程关闭中止全部在飞并清缓存（挂 `disconnectClient`）。
- **轮次配对**：真实用户输入（`isConversationRealUserTurnStarter`）→ 到下一条真实用户输入之前
  最后一条非空助手文本。合成消息/隐藏提醒行不算轮次也不截断轮次。
- **上下文预算**：最近 6 轮；用户全文、助手截 800 字、总预算 6000 字（超出丢最旧）。
- **门槛**：无草稿 ≥2 轮真实输入；有草稿 ≥1 轮。不足 → `suppress_no_context`，不调模型。
- **模型选择**：会话当前 selection（`getSessionModelSelection() ?? restoredModelSelection`），
  经 `generateWorkspaceText` 补最低公开推理档（与 Git Commit 消息同款辅助档位）。无 selection → `unavailable`。
- **后过滤**：单行化；剥模型重复的草稿前缀；无草稿两端 trim、有草稿只 trim 尾（草稿以空白结尾时
  续写不再以空白开头）；截 40 不劈代理对；与最近 2 条真实输入相同（`draft+text`，忽略大小写空白）丢弃；
  候选间去重留高置信；降序取前 3。
- **日志**：降级只记 warn（事件名/sessionId/错误消息），**不记草稿与会话内容**；被替代请求不记日志。

## 6. 提示词（本仓重写，恒英文）

两个 system prompt（下一条输入预测 / 草稿续写），规则与上游语义一致：
恰好 3 个候选、按把握降序、单行 ≤40 字、语言与用户/草稿一致、带 confidence（校准优先）、
只输出一个 JSON 对象（`{"candidates":[{"text","confidence"}]}`）、绝不回答/执行/延续对话内容。
解析容错：剥 think 段、code fence、尾逗号、前后说明文字。

## 7. 状态所有者与事件顺序

- 在飞表与 LRU 的唯一 owner：`ConversationInputPredictionHandler`（每个协议 server 一份）。
- 模型调用无状态；usage 入账走 `generateWorkspaceText` 既有链路，不另建副本。
- 事件顺序：请求 → 替代旧在飞 → loadSession → 调模型 → （abort 检查）→ 缓存终态 → 回包。
  迟到响应由客户端按 requestId/revision 丢弃；服务端不保证跨请求顺序。

## 8. 兼容性

- 新 Host + 旧 CLI：-32601 → service 层回 `unavailable`。
- 旧 Host：hello 无该位，客户端不发起。
- 旧客户端：不认识可选能力位，无影响（hostCapabilitiesSchema 非 strict）。
- 远程 workspace：本批不限制 remote target（existing-only 已保证不冷启动）；旧远端 CLI 自然降级。

## 9. 验收场景（测试钉死）

1. 纯函数：解析容错（think/fence/尾逗号/前后说明）；suffix 收敛（剥草稿前缀/单行/截断不劈代理对/
   空白语义）；决策（门槛/去重/最近输入排除/降序前 3）。
2. handler：同会话替代回 cancelled；LRU 命中不调模型且换 requestId；unavailable 不缓存；
   dispose 中止在飞；轮数不足 suppress_no_context；模型失败 unavailable。
3. 开关：未设置/空=开；"1"=开；"0"/其它=关。
4. 线格式：strict 拒多余字段；候选单行/非空白/长度界；requestId 回显。
5. 接线守护：service descriptor 方法表含 conversationInputPredictionV4（rpc-descriptor-surface 既有门禁自动覆盖）。

## 10. 不做

- 不做浏览器/手机 UI 消费端（另立项）；不做显式 cancel RPC（替代即取消）。
- 不改会话状态、不写历史、不做 CAS、不为预测拉起进程。
- 不搬上游中文提示词（R1 恒英文）；不引入 vitest（本仓 node --test）。