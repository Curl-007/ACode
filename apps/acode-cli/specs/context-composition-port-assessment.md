# Spec：context 组成（A2）移植侦察与拆分裁决登记

> 状态：**侦察完成，未实施**。第一批上游移植 A2（`docs/upstream-v4-feature-parity-2026-11-23.md`）
> 原估 3–4 天；实测可拆成「独立有价值的分类器修正」与「依赖 B1 消费方的查询面」两半。
> 对照基线：上游 `zai-org/ZCode` v4.0.0（`a4b44451`）↔ ACode `feature/upstream-v4-batch1`。
> 上游规格：`apps/zcode-cli/docs/design/v2/model/context-composition.md`（174 行）。

## 1. 结论摘要

A2 = **A2a 分类器 + 圆环精度修正**（独立价值，ACode 现有圆环数值受益）
+ **A2b v4 查询/预演/修订号/Host 客户端**（上游唯一消费方是 Extension Host contextPump，
ACode 无 B1 则无第一方消费方）。建议 A2a 先行、A2b 随 B1 排期。

## 2. A2a：分类器与圆环修正（可独立移植）

上游 `buildContextUsageSnapshot` 已改为调 `classifyContextComposition` 纯函数（11 细类别），
圆环 7 粗类别由 `projectContextCompositionToUsageSources` 投影。修正的 ACode 同样存在的缺口
（ACode `context-usage.ts` 与上游改前逐字同构，已核对）：

| 缺口 | ACode 现状（已核对） |
|---|---|
| `<system-reminder>` 开头的 user 消息被排除，环境/agent listing/ToolSearch 公告/todo 提醒漏算 | `context-usage.ts` conversationMessageBreakdown 同款过滤 |
| compact summary 归 messages 不单列 | 同 |
| 指令/技能按 builder sections 估算不读真实公告文本 | 同 |
| 提醒在 MCS 下变 system 消息同样漏算 | 同（ACode 有 MCS） |

依赖符号核对（ACode 已有）：`isKnownSystemReminderSource`、`isRuntimeAttachmentEntry`、
`parseMcpToolName`、`stringifyForEstimation`、`isMetaUserContextMessage`、`estimateTokens`、
`ContextSection`、`metadata.compactBoundary`、`inputPresentation=task_notification`、
`ProviderEntryOrigins.get()`（originEntries 可从投影同处产出，管道补 ~10 行）。

ACode 适配点（与上游不等价处，实施 spec 需明确）：
- **deferLoading**：上游在 `ModelToolContract.deferLoading` 标记；ACode deferred 判定在
  exposure catalog（`metadata.shouldDefer`/`mcpPresentation`），契约无此字段。分类器输入需改由
  exposure 结果或 registry metadata 派生 deferred 集合，不照搬契约字段。
- **app__ 页面工具**：ACode 无 MCP Apps（B5），`app_tool_schemas` 细类别保留但恒 0（投影不变）。
- **粗类别枚举**：ACode 权威在 `acode-session-runtime-types.ts`
  `acodeContextUsageBreakdownSourceSchema`（非上游 legacy-types 位置），只引用不扩展。
- `normalizedInstructionSources` 在 ACode 是私有函数，需导出（items 明细用）。

规模：分类器 ~350 行 + 投影/线格式纯函数 + context-usage 接线改造 + originEntries 管道 +
测试（上游 classifier.test 310 行场景可移植）。估 2–3 天。
**圆环枚举与形状一字不改**，只有数值更准（提醒计入「其他」、指令按真实文本计）。

## 3. A2b：查询/预演/修订号/Host 客户端（依赖 B1，暂缓）

- `v4/conversation/contextComposition` 查询 + `contextCompositionChanged` 通知 +
  `ContextCompositionRevisionTracker`（bootstrap，每 server 一份）+ Host
  `contextCompositionClient`（existing-only + 通知路由）。
- **上游唯一消费方是 `services/src/extensions/contextPump.ts`（Extension Host P1，B1）**；
  UI 无直接消费（已全仓核对）。ACode 无 B1 时此面无第一方消费方。
- 预演（preview.ts）依赖上游 runtime 公告函数族（`buildRequestAnnouncements`/
  `baselineCurrentEnvironment`/`collectRuntimeAgentListing`/`previewSessionContextAnnouncement` 等），
  ACode 公告产出在 context builder + turn-loop 内联，**结构不同**，预演需按 ACode 公告链路重写
  （不是逐字移植），且要守住「不落库、不写历史、不消费一次性提醒」边界。
- 上游 Host client 捆绑 `modelRequestMetrics` 遥测通知——ACode 剥离（no-telemetry）。
- 变更触发点 ACode 基座已有：`invalidateToolCache`（config.ts:186）、`rebuildContextPrefix`、
  compact-active、session-facade.setModel、会话订阅挂点（server-operations.ts:2779）。

估 4–6 天（含预演重写），**建议随 B1 Extension Host 立项一起做**，先落 A2a。

## 4. 裁决请求

1. A2a 先行（圆环精度修正，独立 spec 实施）？
2. A2b 随 B1 排期确认？

裁决前本文只做事实登记。A2a 实施 spec 另立（含 ACode 适配点与验收场景）。