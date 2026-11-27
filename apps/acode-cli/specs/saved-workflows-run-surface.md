# 从一次 run 出发的两个 v4 方法（forRun / save）

> 状态：**后端已落地（2026-11-28）**；UI（完成卡保存/重跑）随后单独落地
> 上游参照：zai-org/ZCode v4.0.0（`a4b44451`，Apache-2.0）
> `zcode-cli/packages/bootstrap/src/zcode-protocol/saved-workflows-run.ts`（201 行）
> 关联：`docs/upstream-v4-feature-parity-2026-11-23.md` §9.1「完成卡保存/重跑」

## 1. 为什么需要这两个方法

已保存工作流中枢（`v4/workflows/*` 六法）能列出/读取/改元数据/删/移/查运行历史，
但**不能**回答两件完成卡必须回答的事：

1. 这次 run 对应哪个已保存工作流？（决定卡片画「保存」还是「已保存 / 再次运行」）
2. 把这次 run 跑过的脚本存成定义。

`workflows/save` 因此**只收 `runId`，不收脚本**：要写下去的正文是这次 run 实际执行的
那一份，它在 dwf journal 的 `RunRecord.scriptText` 里。经由调用方转一圈有两处会坏——
修订过的 run 该存**结算它的**那一份；而工具行入参被快照裁成预览的老对话里，调用方手上
根本没有完整脚本。

## 2. 协议

| 方法 | 类型 | 参数 | 结果 |
|---|---|---|---|
| `v4/workflows/forRun` | 只读 | `workspace`, `runId`, `candidates[]?`（≤8） | `{entry?, match?, runArgs?}` |
| `v4/workflows/save` | 文件写 | `workspace`, `runId`, `name`, `meta`, `scope?`, `overwrite?` | ok / fail |

`match` 闭集：`candidate`（对话里 SaveWorkflow 认领过）/ `script`（正文逐字节相同）/
`name`（run 名与定义名相同）。

`save` 失败原因闭集：

| reason | 含义 |
|---|---|
| `invalid_name` | 名字不合法（先验后拼路径，这是路径穿越防线本身） |
| `run_not_found` | journal 里没有这个 run |
| `script_missing` | 老 run 没有 `scriptText`（该列始于 workflow-live-run） |
| `target_exists` | 同名已存在且未声明 `overwrite` |
| `compile_failed` | 脚本类型检查不过；`detail` 是有界诊断 |
| `write_error` | 写盘失败（只读挂载、权限） |

**覆盖是用户的决定**：`overwrite !== true` 且同名即拒绝，由调用方摆警告后再来一次。
覆盖判定排在类型检查之前，与 SaveWorkflow 工具同序。

## 3. 命名与纪律

- 解析器、序列化器、名字规则、meta 校验全部只从 `@acode/core` / `@acode/contracts` 取，
  handler 不解析 frontmatter、不拼 YAML。
- `run_not_found` / `script_missing` 是 ACode 侧新增的两条：本仓 `RunRecord.scriptText`
  只在 workflow-live-run 之后落库。上游没有这两条（它的 run 记录恒有脚本）。
- `forRun` 查不到 run 时**只跳过**「脚本比对」与「按名匹配」两条，候选仍然算数——
  一条查不到的 run 不该让整个查询失败。
- journal 缺席（注入的 store 没有 `workflowJournalStore` 端口）按 run 查不到处理，
  回业务分支而不是抛协议错误。

## 4. 数据归属

| 数据 | 来源 |
|---|---|
| run 脚本 / 实参 / 名字 | `resolveDynamicWorkflowJournalStore(sessionStore).getRun(runId)` |
| 已保存定义 | `listSavedWorkflows` / `resolveSavedWorkflow`（每次现扫目录，不缓存） |
| 写入 | `saveSavedWorkflow`（`serializeSavedWorkflow` 落盘） |
| 遮蔽事实 | `findSavedWorkflowShadowing`（另一档同名时回 `hides_global` / `hidden_by_project`） |

## 5. 验收场景

1. 保存：run 有脚本 → 文件落 `.acode/workflows/<name>.dwf.ts`，frontmatter 带 meta，正文逐字节保留。
2. 同名再存 → `target_exists`；带 `overwrite: true` → 成功且 `overwritten: true`。
3. 脚本编译不过 → `compile_failed` + 非空 `detail`，**一个字节都不写**。
4. run 不存在 / 没有脚本原文 / 名字非法 → 三条各自独立的业务分支。
5. `forRun` 三条规则按序：候选 → 脚本逐字节相同 → run 名相同。
6. `forRun` 命中时带回 `runArgs`；run 不在时没有 `runArgs`。
7. 候选里不合法或已被删掉的名字不算数。
8. journal 缺席 → 与 run 查不到同路径处理。

## 6. 未做

- UI（完成卡的保存弹层与「再次运行」）单独落地；本文件只覆盖协议与 handler。
- 全局档（`scope: "global"`）行为由 `@acode/core` 的 `savedWorkflowRoot` 决定，
  本方法逐字透传；该路径不在本 spec 的测试范围内（`homedir()` 无法在 handler 层隔离）。
