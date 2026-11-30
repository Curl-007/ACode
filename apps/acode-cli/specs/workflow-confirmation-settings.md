# 确认窗里可调的 run 设置（子代理模型 / 并发上界）

> 状态：**CLI 半已落地（2026-11-30）**；UI（确认窗设置块与 Allow 应答 content）随后单独落地
> 上游参照：zai-org/ZCode v4.0.0（`a4b44451`，Apache-2.0）
> `contracts/src/tools/workflow-settings.ts`(约 130 行) / `core/src/tool/handlers/workflow-settings-adjustment.ts`(200)
> 上游行为规格：`docs/dynamic-workflow/launch.md`「Adjusting the settings in the window」
> 关联：`docs/upstream-v4-feature-parity-2026-11-23.md` §9.1「确认窗可调 run 设置」

## 1. 产品规则

- `CreateWorkflow` / `AmendWorkflow` 的确认窗在批准前可以改两项：**子代理模型**与
  **并发上界**。目前这两项只能由模型在工具入参里写；用户在确认窗看到后要么接受、
  要么整窗拒绝让模型重来。
- 用户的选择随**放行**应答回来（`resolveInteraction.answer.content`，v4 命令 schema 已有
  `content` 字段），键名就是工具自己的入参名：`subagent_model` / `max_concurrency`。
  三态与 `AmendWorkflow` 的模型面逐字同规：省略 = 没改，`null` = 回到默认
  （会话模型 / 默认并发），值 = 设定。
- 拒绝、Refine 不带设置：什么都没启动，改设置没有意义。
- 设置**只由工具自己**解释：executor 只把 `adjustments` 交给工具声明的
  `applyInputAdjustments` 钩子，绝不通用地改写入参（自由改写 = 批准后换掉用户没看过的
  输入，是权限面的缺口）。

## 2. 协议与数据流

```
resolveInput（CreateWorkflow / AmendWorkflow）
  └─ 回填 adjustable_settings:{ subagent_model: boolean, concurrency_ceiling?: number }
     （入参通道；与 script_line_offset 同一姿态：解析结果不是可填参数，模型填了被覆盖）

确认窗（UI）读 tool input.adjustable_settings 决定摆不摆设置块

Allow 应答：answer.content = { subagent_model?, max_concurrency? }
  └─ bootstrap v4AnswerToPermissionResponse → ACodePermissionResponse.adjustments
     └─ PermissionBrokerResult.adjustments
        └─ executor：allowed 且命中 entry.applyInputAdjustments 时
           input' = applyInputAdjustments(input, adjustments, context)
           （失败 = 整次调用失败，什么都不启动；成功后 handler 看到的就是 input'）
           └─ applied（真正生效的键）→ ToolExecutionContext.inputAdjustments
              └─ handler 在结果文案里说明「批准之前用户改过设置」
```

- `acodePermissionResponseSchema` 新增可选 `adjustments: Record<string, unknown>`（additive，
  `.strict()` 下老生产者不带它照旧）。
- `PermissionBrokerResult` 同步新增可选 `adjustments`。
- executor 只在 `decision === "allow"` / `"modify"` 且 `entry.applyInputAdjustments` 在场时调用；
  钩子抛错按工具失败返回，不放行。

## 3. 工具的落点（CreateWorkflow / AmendWorkflow）

- 回填块：`dynamicWorkflowRunPort` 不在场时不写（不会开窗也不会有 run）；`subagent_model`
  取 `context.modelCatalogPort !== undefined`；`concurrency_ceiling` 取
  `port.concurrencyCeiling?.()`（缺席则不写）。
- `applyInputAdjustments` 与 `resolveInput` 共用同一套解析：
  `resolveModelReference`（目录解析成规范形，解不出/无目录 → 失败）与
  `clampWorkflowMaxConcurrency`。
- `null` → 删键；与入参原值相同的改动不写回（返回的 input 与原值等价即可）。
- 改动后的输入**必须**仍过工具的 `runtimeInputSchema`；executor 在钩子返回后统一校验，
  失败按工具失败返回。

## 4. 验收场景

1. resolveInput 回填 `adjustable_settings`；无 run 端口时不回填。
2. 应答 content = `{max_concurrency: 4}` → handler 收到 4；`null` → 键被删。
3. 应答 content 带未知键 → 工具只取认得的两个键（工具各自实现），其余忽略。
4. 窗里选了一个目录里解不出的模型 → 整次调用失败、不启动 run（错误码与 `subagent_model`
   原路径一致）。
5. 没有 `applyInputAdjustments` 的工具收到 `adjustments` → 忽略（不改变入参）。
6. `decision === "deny"` 时带 content → 不调用钩子。
7. 钩子抛错 → 工具调用失败，不执行 handler。
8. 生效的改动经 `applied` 进 handler：结果文案说「批准之前用户改过设置」，被调整的那一项不再
   重复旧句；没调整的那一项照旧出现。

实现落点：`core/src/tool/handlers/workflow-settings-adjustment.ts`（回填/应用/文案）与
`core/src/tool/executor/permission-approved-input.ts`（allow/modify 共用的输入收口）；
验收测试 `apps/acode-cli/tests/workflow-confirmation-settings.test.mjs`。

## 5. 未做（本批）

- UI：确认窗的设置块、模型选择器接线、Allow 应答带 content。
- `model_bindings`（脚本点名的模型 → 规范形）：ACode 的脚本没有「按名点模型」这一层，
  回填与应答都没有对应物。
