# Spec：context 组成分类器与圆环精度修正（A2a）

> 状态：第一批上游移植 A2 的独立半批（侦察登记见 `context-composition-port-assessment.md`）。
> 来源与许可：分类纯函数与投影机制移植自 `zai-org/ZCode` v4.0.0（Apache-2.0，
> Copyright 2026 Z.AI Co., Ltd，commit `a4b44451`），上游规格
> `apps/zcode-cli/docs/design/v2/model/context-composition.md` §3.1。
> 台账登记 `third-party/copied-components.json`（ZCode context composition classifier）。
> **范围只做 A2a**：分类器 + 圆环（contextUsageBreakdown）精度修正 + debug 日志细类别。
> v4 查询/预演/修订号/Host 客户端（A2b）不在本批——上游唯一消费方是 Extension Host，随 B1 排期。

## 1. 修复的缺口（ACode 现状已逐条核对，与上游改前同构）

`buildContextUsageSnapshot`（core/runtime/methods/context-usage.ts）现有 7 类分解的漏算：

1. `<system-reminder>` 外形的 user 消息被整体排除出 Messages——环境、ToolSearch 公告、
   todo、runtime_mode 等提醒在请求里真实存在却漏算；MCS 下提醒变 system 消息同样漏算。
2. compact summary（`metadata.compactBoundary`）混在 Messages，不单列。
3. 指令（AGENTS.md/记忆索引）与技能按 builder sections 估算，不读请求里的真实公告文本
   （`context_prefix`/`skills_listing`）。
4. 新轮通知（`inputPresentation=task_notification`）外形像提醒但已按可信来源计回 Messages
   （这条 ACode 已修，保留语义）。

## 2. 设计：一份分解，两个出口

分类纯函数 `classifyContextComposition`（新目录 `core/src/runtime/context-composition/`）
产出 **11 细类别**；圆环 7 粗类别由 `projectContextCompositionToUsageSources` 投影。
只有一处计算，`buildContextUsageSnapshot` 改为消费分类结果。

| 细类别 | 内容 | 投影到粗类别 |
|---|---|---|
| system_prompt | system 注入 sections（非 tools 源） | system_prompt |
| meta_user_context | `context_prefix` 公告真实文本；无 metadata 的旧版 reminder 前缀 | meta_user_context |
| skills | `skills_listing` 公告真实文本 | skills |
| tool_prompt | sections source=tools | tool_prompt |
| system_tool_schemas | 请求 tools 非 mcp__/app__、非 deferred | system_tool_schemas |
| mcp_tool_schemas | mcp__ 前缀 | mcp_tool_schemas |
| app_tool_schemas | app__ 前缀（ACode 无 MCP Apps，恒 0，保留映射） | system_tool_schemas |
| deferred_tool_schemas | deferred 工具只计 {name, description} | 按 toolOrigin 归 system/mcp |
| reminders | 其余已知 reminder 来源（含 MCS system 提醒、attachment entry） | meta_user_context |
| compact_summary | metadata.compactBoundary 消息 | messages |
| messages | 其余消息；task_notification 通知在此 | messages |

- 消息大小口径不变：`JSON.stringify({role, content, toolCalls, toolCallId, toolName})` +
  `estimateTokens`。一条消息多来源（MCS 合并）按各来源正文长度分摊，取整误差归最后一份。
- 工具序列化**复用 `stringifyToolContractForEstimation`**（P5 口径合一 R4，
  tools-schema-token-metrics.md）：不照抄上游字段清单，两个度量点与分类器三处同一口径。
- 技能/指令条目（items）只作明细不重复累计；类别大小取公告真实文本。
- **粗类别枚举一字不改**：权威 `acodeContextUsageBreakdownSourceSchema`
  （shared/acode-session-runtime-types.ts）与 contracts `ContextUsageBreakdownSource`，
  细类别常量放 core 侧（本批无 v4 线格式，不进 shared）。
- 0 值类别不进圆环；细类别恒 11 个含 0 值（debug 日志按 tokens>0 过滤）。

## 3. ACode 适配点（与上游不等价处，已核对）

1. **deferred 判定**：上游 `ModelToolContract.deferLoading`（native 模式 exposure 写入）；
   ACode 无 native（波 1）、契约无此字段。分类器输入改收 `deferredToolNames?: ReadonlySet<string>`，
   由调用方从 `isDeferredTool(tool, registry.get(name)?.metadata)`（tool/search/exposure.ts
   权威判定）派生。**local 模式公告只列名字**（无 description），deferred 条目按
   {name, description} 计是保守上界——与上游 native 口径一致，spec 如实登记该差异。
   未提供集合时（compact/辅助请求等无 registry 场景）全部按完整 schema 计（改前行为）。
2. **app__ 工具**：ACode 无 MCP Apps（B5 未移植），细类别保留恒 0，投影映射不变。
3. **skillItems 来源**：保持 ACode `skillLoadOutcome`（上游 currentSkillCatalog 是另一批重构，不搬）。
4. **指令源归一**：`normalizedInstructionSources` 从 request-user-context.ts 导出（原私有）。
5. **reminder source 闭集**：用 ACode `SYSTEM_REMINDER_SOURCES`（isKnownSystemReminderSource），
   不搬上游闭集。

## 4. originEntries 管道（分类器关键输入）

- `buildProviderRequestMessages` 增产 `originEntries`（与 messages 同索引的**全部**来源条目，
  `origins.get(entry)` 已有能力）；sourceEntries（代表条目）保留不动。
- 贯穿：`ProviderRequestMessageProjectionResult` → turn-loop `runModelBackedTurnStep` options →
  turn-model-step → `RunModelTextRequestOptions.originEntries?` → buildContextUsageSnapshot。
- media/capability 投影只改内容不删消息（已核对 map 保索引），entries 索引对齐安全。
- 缺席时分类器回退 sourceEntries → 消息形态（旧行为兜底，compact 等旁路请求不受影响）。

## 5. 状态所有者与不变量

- 分类是无状态纯函数；快照 owner 仍是 `buildContextUsageSnapshot`（runtime 方法）。
- `buildContextUsageBreakdownFromSnapshot` 消费面形状零变化（7 粗类别 + chars）。
- P5 守护测试（tools-schema-token-metrics 场景 3 口径合一）必须继续通过。
- debug 日志增 `compositionCategories`（id/chars/tokens/itemCount，不记条目名）；
  `toolSchemaRatioPercent` 判据字段不变。
- 既有 snapshot 调试字段（systemPromptSections/systemTools/mcpTools/skills/messageBreakdown）保留。

## 6. 验收场景（测试钉死）

1. 提醒全入 reminders（MCS 开/关两态）；指令/技能按真实公告文本计（小于 section 估算）。
2. compact summary 单列；task_notification 入 messages。
3. 工具四分流：内置/mcp__/app__/deferred（deferred 只计 name+description，不受 schema 大小影响）。
4. 投影守恒：粗类别 token 和 = 细类别和；reminders→meta_user_context、compact→messages、
   deferred 按 origin 分流。
5. 条目上限 50、名字截断 200、0 值类别剔除。
6. 多来源分摊取整守恒。
7. P5 口径合一回归（既有测试）。

## 7. 不做

- 不做 v4 查询/预演/修订号/Host 客户端（A2b 随 B1）；不动粗类别枚举与圆环 UI；
  不搬上游 native deferLoading 契约字段；不改 skillLoadOutcome 读取路径。