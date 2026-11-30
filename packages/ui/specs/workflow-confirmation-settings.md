# 确认窗里可调的 run 设置（UI 半）

> 状态：**已落地（2026-11-30）**：确认窗设置小节 + Allow `content` + 模型不可用时置灰放行项
> 上游参照：zai-org/ZCode v4.0.0（`a4b44451`，Apache-2.0）
> `ui/src/components/workflow-timeline/WorkflowAskSettingsLines.tsx`(约 420) /
> `WorkflowAskSettingsParts.tsx`(288) / `workflowAskSettings.ts`(76) /
> `useWorkflowSettingsModelChoices.ts`(215) / `permissionWorkflowSettings.ts`
> 上游行为规格：`docs/dynamic-workflow/launch.md`「Adjusting the settings in the window」
> 关联：`apps/acode-cli/specs/workflow-confirmation-settings.md`（CLI 半：回填、executor 钩子、
> 结果文案）；`docs/upstream-v4-feature-parity-2026-11-23.md` §9.1「确认窗可调 run 设置」

## 1. 产品规则

- `CreateWorkflow` / `AmendWorkflow` 的确认窗在批准前可以改**子代理模型**与**并发上界**。
  这两项原本只能由模型在工具入参里写；用户在窗里看到后要么接受、要么整窗拒绝让模型重来。
- 入口是 CLI `resolveInput` 回填的 `adjustable_settings` 块：**块在场才画控件**。旧 agent 不写
  这块，窗里照旧只读显示调用设过的值（既有的两行）——agent 不会应用的改动，窗里就不该让用户改。
  - `subagent_model: false`（宿主没有模型目录）→ 只让调上界，模型那一格是一句话。
- 改过的值随**放行**应回来（v4 `resolveInteraction.answer.content`，键名 = 工具入参名：
  `subagent_model` / `max_concurrency`）。三态与 `AmendWorkflow` 的模型面逐字同规：省略 =
  没改，`null` = 回到默认（会话模型 / 本机上限），值 = 设定。
- 拒绝 / Refine 不带设置：什么都没启动，改设置没有意义。
- 步进器上界就是 **CLI 的钳制值**（本机天花板 `concurrency_ceiling`）：窗里显示的数就是会生效
  的那一条界，不存在「批准了一个会被 clamp 的数」。
- 所选模型在清单读回后已不存在（被删/停用）：放行项置灰，等用户换一个——同「配置」弹层的
  Apply。沿用它只会让 agent 在落设置时失败；把失败推迟到批准之后，是把一次本可以当场说清的事
  记到下一次工具失败上。
- 「恢复原值」把两项一起回到这次调用入参里的值（应答随之为空）。

## 2. 状态所有者

| 状态 | owner | 说明 |
|---|---|---|
| 草稿 `draft`（模型 + 上界） | `WorkflowAskSettingsSection`（挂载时读一次入参） | 父组件按 `requestId` 用 `key` 重挂，不靠 effect 追 |
| 最新应答 content / 模型不可用 | `PermissionDialog` | 块经 `onContentChange` / `onBlockedChange` 上报；Allow 时放进 `onRespond` 第 4 参 |
| 命令载荷 | `PermissionInteractionDialog` → `resolveInteraction` | `content` 只在有值时出现 |
| 设置的应用与失败 | CLI `ToolEntry.applyInputAdjustments` | UI 不解释键名，只发工具自己的字段 |

```
WorkflowPermissionBlock（读 adjustable_settings）
  └─ WorkflowAskSettingsSection（草稿）
       ├─ onContentChange(content | undefined) ─► PermissionDialog 收纳
       └─ onBlockedChange(blocked) ─────────────► 放行项置灰

Allow ─► onRespond(requestId, option, feedback, content)
  └─ resolveInteraction(interactionId, {optionId, content})
     └─ CLI：v4AnswerToPermissionResponse → adjustments → applyInputAdjustments
```

## 3. 实现形态

- 读取：`readWorkflowAdjustableSettings(request.raw)`（`createWorkflowInput.ts`）；块形状对才认。
- 纯规则：`components/workflow-timeline/workflowAskSettings.ts`（起点、只发改过的键、`null` 语义），
  与「配置」弹层共用 `workflowRunSettings.ts` 的 `workflowRunSettingsChange`。
- 控件：`WorkflowAskSettingsSection` 复用「配置」弹层的 `WorkflowRunSettingsModelField` /
  `WorkflowRunSettingsBoundField`；模型清单、触发器文案与「换模型取默认思考档」抽到
  `useWorkflowSettingsModelChoices`，弹层与确认窗同一份（各写一份迟早会选出不同的清单）。
- 接线：`WorkflowPermissionBlock` 在块在场时用设置小节**替换**两行只读事实；旧 agent 分支原样保留。

## 4. 与上游的差异（本批）

1. **控件形态是字段而不是「句子里的值」**。上游把两个值嵌进两句话（`子代理运行在 [模型 ▾]`）；
   ACode 已有两个受控字段组件（模型选择器 + 步进器），直接复用，外面加一个带标题的小节。
2. **上界是硬上限**。上游的 `concurrency_ceiling` 装「默认并发」，步进器没有上界；ACode 的
   `DynamicWorkflowRunPort.concurrencyCeiling` 是硬天花板，步进器与 resolveInput 用同一个钳制。
3. **没有 `model_bindings`**。ACode 的脚本没有「按名点模型」这一层，上游那句「子代理默认运行在」
   的改口没有对应物。
4. **没有「原为 X ↺」的逐行回显**。改过的值由「恢复原值」一键回退；逐行 before/after 不做。
5. 重置按钮是 ACode 新加的（上游只有逐行 ↺），文案键 `chat.permission.workflow.settings.reset`。

## 5. 验收场景

1. 窗里有 `adjustable_settings`（目录在场）→ 设置小节出现：模型选择器 + 并发步进器，起点是
   这次调用的入参与本机天花板。
2. 只调并发后 Allow → 应答带 `{max_concurrency: N}`；把并发调回天花板 → `null`。
3. 换成别的模型后 Allow → `{subagent_model: "providerId/modelId"}`；换回「会话模型」→ `null`。
4. 什么都不改 → Allow 只带 optionId（content 缺席）。
5. 点 Deny 或 Refine → 带任何草稿也不发 content。
6. 所选模型在本机清单里已不存在 → 放行项置灰，换一个模型后恢复。
7. 旧 agent（没有 `adjustable_settings`）→ 不画控件，只读的两行照旧。
8. 点「恢复原值」→ 两项回到起点，Allow 恢复为不带 content。

实现落点：`packages/ui/test/workflowAskSettings.test.ts`（纯规则 4 例 + 接线/文案 3 例）。
