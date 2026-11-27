# run 详情侧板「保存为工作流 / 再次运行」

> 状态：**已落地（2026-11-28）**
> 上游参照：zai-org/ZCode v4.0.0（`a4b44451`，Apache-2.0）
> `ui/src/project-workflow/WorkflowRunSaveControls.tsx`（360 行）、
> `WorkflowRunPaneSaveSlots.tsx`（88 行）、`useWorkflowRunSave.ts`（180 行）、
> `store/workflowRunSavedStore.ts`（148 行）
> 上游行为规格：`docs/dynamic-workflow/transcript-and-notifications.md`
> 「Saving the run, and running it again」
> 后端：`apps/acode-cli/specs/saved-workflows-run-surface.md`（`v4/workflows/forRun` + `save`）
> 关联：`docs/upstream-v4-feature-parity-2026-11-23.md` §9.1「完成卡保存/重跑」

## 1. 产品规则

- run 详情侧板在状态头**下方**挂一条：跑完的 run 显示「保存为工作流」；已有对应定义时
  显示「已保存为 `<name>`」+「再次运行」。
- 「保存」动词只对 `completed` 的 run 摆：它说的是「这次跑完的东西值得留下」，跑死
  （`errored` / `stopped`）的 run 没有这个结论可下（上游同款门：`canSave: status === "completed"`）。
  **芯片不受此门影响**——它说的是磁盘上有没有那份文件。
- 挂载门槛：投影缺席（被 8-run 上限淘汰 / 冷启动）照挂——run 记录可能仍在 journal 里；
  `superseded` 的 run 不挂——要保存的是取代它的那一份。
- 保存弹层三项：名称（必填，非空才可提交）、说明（留空用名称）、保存到（项目 / 全局）。
- 同名不是错误而是需要再确认一次：第一次提交回 `target_exists`，按钮翻成「覆盖保存」，
  再点才带 `overwrite: true`（覆盖是用户的决定，不是一次保存的副作用）。
- 保存成功后**不重查** `forRun`：写回结果里已有 name / scope / path，立刻翻成已保存态，
  避免卡面闪回「未保存」。
- 「再次运行」把 `startSavedWorkflow` 发进**这条 run 的父会话**，实参用这次 run 跑过的
  那一份（`forRun` 回带的 `runArgs`）。会话正忙等拒绝原因复用中枢启动的
  `workflows.hub.launch.error.*` 词表，不另造一套。
- 只读：不写任何 store；查询不改变 run / 会话状态。

## 2. 状态机

```
controller.state === undefined   ──► 不画任何东西（等 forRun 回来）
state 回来，entry 缺席：
   canSave === true              ──► 「保存为工作流」→ 弹层
   canSave === false             ──► 整条缺席
entry 在场                        ──► 「已保存为 <name>」+「再次运行」
```

## 3. 数据归属

| 数据 | owner | 说明 |
|---|---|---|
| forRun 答案 | `agentService.findSavedWorkflowForRun({ workspace, runId })` | workspace 级、只读；远端未连接（`rpcReady === false`）时不发 |
| 保存 | `agentService.saveSavedWorkflowFromRun(...)` | 落 `v4/workflows/save`；服务端从 dwf journal 取脚本原文 |
| 再次运行 | `sendCommand(startSavedWorkflow)` → `tab.parentSessionId` | 与 Stop / Resume 同一条会话连接 |
| 启动错误词表 | `mapSavedWorkflowLaunchError`（中枢启动器导出） | 能力缺席 / 拒绝词表 / 兜底三档 |
| workspace 身份 | `tab` 的 `workspacePath` / `workspaceIdentity` / `remoteSessionId` | 经 `useWorkspaceServicesResolution` 路由到对应 Host |

控制器状态（`state` / `saving` / `launching`）留在 hook 内：同名 run 的详情页同一时刻只开
一个，没有共享答案的需要（见 §4.1）。

## 4. 与上游的差异

1. **不移植 `workflowRunSavedStore`**。上游用它让完成卡与侧板共享同一次查询；ACode 首版
   只有侧板一个挂载点，出现同屏多卡时再抽 store。
2. **不移植「交给模型提炼保存」**（上游 `sendLead` 那一半）。它依赖一条「把提炼请求发进
   父会话」的中转消息契约，本仓没有对应面；弹层只留手动保存。
3. **「再次运行」不弹「运行于」窗**。上游对声明了实参或全局档的 entry 开
   `SavedWorkflowLaunchDialog`；ACode 直接在当前父会话里启动，实参取 `runArgs`。全局档由
   CLI 在 agent 机器上解析，会话所在项目就是「运行于」的自然答案。
4. **不移植 `checkNameTaken` 预检**：同名由保存的 `target_exists` 回答，少一次往返。
5. **完成卡（聊天区 RunWorkflow 工具卡）本期未接**：`ToolCallBlockRenderContext` 只带
   `workspacePath`，不带 `remoteSessionId` / `workspaceIdentity`，远端 workspace 会解析到
   本机服务；详情页的 `tab` 自带完整身份。接完成卡需要先把远端身份穿进工具卡上下文，
   另立一项。
6. 纯函数抽到 `workflowRunSaveView.ts` 便于 `node:test` 直测（本仓无 React 组件测试设施）。

## 5. 行数门

`WorkflowRunSidePane.tsx` 是 ratchet 里的超限遗留文件（505 行，只许缩不许涨）。本次把
actor / 脚本 / 产物三个「打开…」处理器抽到 `app-shell/useWorkflowRunOpenHandlers.ts`
（行为逐字不变），再挂保存条，最终 470 行。

## 6. 时序

```
挂载（终态 / 投影缺席）
  ──► rpcReady ? findSavedWorkflowForRun ──► state
                                              ├─ entry → 芯片 + 再次运行
                                              └─ 无    → canSave ? 保存按钮 : 缺席

点「保存」
  ──► saveSavedWorkflowFromRun(name, meta, scope)
        ├─ ok            → state.entry 就地替换 → 芯片
        ├─ target_exists → 按钮翻「覆盖保存」→ 再提交带 overwrite: true
        └─ 其它 reason   → 弹层内错误文案（闭集 6 条 + generic）

点「再次运行」
  ──► startSavedWorkflow{ name, scope, args?: runArgs } → 父会话
        ├─ accepted / noop → 会话顶部出现启动卡
        └─ 其它           → 行内错误（workflows.hub.launch.error.<reason>）
```

## 7. 验收场景

1. 跑完的 run → 保存条；填写名称提交 → 文件落 `.acode/workflows/<name>.dwf.ts`，
   条翻成「已保存为 … / 再次运行」。
2. 同名已存在 → 第一次提交显示「同名工作流已存在」且按钮变「覆盖保存」；再点成功。
3. 没有脚本原文的旧 run → 保存回「这次运行没有留下脚本原文…」。
4. 失败的 run 未保存过 → 整条缺席；已保存过（候选 / 脚本 / 名字命中）→ 芯片 + 再次运行。
5. 再次运行 → 当前对话顶部出现启动卡；会话忙 → 行内 `session_busy` 文案，不新建会话。
6. 远端 run → 查询与保存走远端 agent；未连接时不发查询，条按「无定义」渲染。
7. `superseded` 的 run → 整条不挂。
8. 切换 run tab（同一组件实例被复用）→ 换 run 先清空；在飞请求的响应按当时捕获的
   `runId` 丢弃，不落到新 tab（查询还额外有 effect 级 `cancelled` 标记）。
