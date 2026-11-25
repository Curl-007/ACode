# Spec：guarded 协作档移植（A6b，裁决：以上游为准）

> 状态：**已实施**（2026-11-25）。用户裁决：第一批登记的全部裁决项**以上游为准**，A6b 由
> 「产品决策待裁决」转为按上游语义移植。来源：`zai-org/ZCode` v4.0.0（Apache-2.0，
> Copyright 2026 Z.AI Co., Ltd，commit `a4b44451`）。台账登记 third-party/copied-components.json。
> 前置：A6a cmd.exe 只读判定已移植（bash-cmd-readonly-policy.md）。

## 1. 产品规则（上游语义）

guarded = 「自主模式」：基础策略同 yolo（免确认直通），但**明确识别的危险 shell 命令**
逐次弹卡确认（approvalMode: "user-once"——只有「允许一次/拒绝」，无始终允许、无持久规则、
无 Hook 改写）。危险文法（guarded/ 目录 705 行）：rm 递归/批量/glob、rsync --delete 族、
find -delete、git reset --hard / clean -f / push --force(+refspec) / checkout|restore 丢树 /
stash clear / worktree remove -f、cmd rd|rmdir /S、del|erase、robocopy /MIR|/PURGE、
dd/mount/umount/mkfs。解释器（bash/sh/python/node…）载荷不递归分析（unsupported→按 yolo 放行，
与上游一致）；解析失败/未知文法 unsupported 同样放行——guarded 只拦「明确识别」的危险。

- 独立 Plan 优先于 guarded：planEnabled 时危险命令仍被 Plan 拒写；Plan 闸门放过的
  （readOnly MCP 等）在闸后补做单次确认（上游 !3450 修复语义）。
- alwaysAsk 工具（CreateWorkflow 等）保留确认，不被 guarded 的 yolo 基础策略跳过；
  会话 allow 规则照常消费。
- 危险命令审批先于 allow 规则：项目/会话 allow 不能跳过 user-once 确认。
- 策略地板 disableBypassPermissionsMode=true 时 guarded 直通失效（与 yolo 同档，ACode 增量）。
- dontAsk（ACode 扩展档）保留：ask 漏斗收敛 deny 的语义对 guarded 的 user-once ask 同样生效。
- 子代理：父 guarded 只收紧内部 yolo 派生（inheritPermissionMode）；严格序
  plan < build < edit < guarded < yolo（上游）；ACode nesting-policy 的 MODE_SEVERITY
  插入 guarded 于 build 与 yolo 之间，dontAsk/auto 排位不变。
- 审批窗「允许并切换」：普通审批可选切 guarded 或 yolo（默认 guarded）；guarded 的
  user-once 审批只提供切 yolo（fullAccessOnly——已在自主模式，切 guarded 无意义）。
  切 yolo 走既有 yolo 确认弹窗（上游 useYoloModeConfirmation，ACode 无此面则随本批移植）。
- automation/off-peak/plan-mode 工具的模式枚举扩入 guarded；off-peak 描述明确
  guarded 语义（英文提示词）。

## 2. 移植面

| 层 | 落点 |
|---|---|
| core | guarded/ 目录 8 文件整包（word/options/wrappers/cmd/git/find/windows-delete/command）；bash-command-parser 补 words: CommandWord[]（AST 定位词，含 time wrapper 恢复）；bash.ts capability 在 guarded 下先走 matchDangerousCommand → userApprovalRule；types.ts capability+context 增 userApprovalRule/mode；permission/service：guardedSingleUseAsk + yolo 直通扩 guarded + Plan 闸后补确认 + alwaysAsk 保留；permission-flow：user-once 时 suggestedUpdates 置空、Hook 不参与（runHooks=false、PreTool 覆盖跳过）、approval 带 approvalMode；call-runner：guarded 输入 structuredClone+freeze 快照、cwd 固定；broker（Deny）：guarded 无客户端时抛配置错误；permission-full-access → grantPermissionMode(mode) 参数化 + receipt 模式校验 + committed reasons |
| contracts | CollaborationMode 增 guarded；PermissionBrokerRequest/PendingPermission/PermissionRequestedPayload 增 approvalMode；inheritPermissionMode/restrictPermissionMode（上游函数）；receipt schema mode 枚举扩；automation/off-peak/plan-mode/fleet 模式枚举扩 |
| shared | submissionModeSchema/executionPermissionModeSchema/acodeTaskModeSchema/acodeSessionModeSchema/acodeEnginePermissionModeSchema/ACodeTaskMode/task-realtime-core/switchCollaborationMode 增 guarded；ACODE_AGENT_MODE_OPTIONS 增 guarded 条目；snapshot：PERMISSION_GUARDED_OPTION_ID/permissionGrantMode/modeSwitch/approvalMode；command：permissionGrantCommittedReasons/committedPermissionGrantMode |
| bootstrap | permission-options：user-once 过滤选项；product-projection：modeSwitch 三态 + approvalMode 透传；interaction-broker：fullAccess(mode) + user-once 拒切 guarded；interaction-registry：resolvePermissionMode；interaction-background handler：permissionGrantMode 路由；model-config SWITCHABLE_MODES；session-mgmt guarded 失败不降级；event-reducer approvalMode |
| ui | display-help/display：guarded label/icon/颜色；PermissionDialog：modeSwitch 选择器 + allowAndSwitch 行 + useYoloModeConfirmation；V4InteractionDialogs：grant mode 记录 + committedMode；composerRecent：FullAccessRecentReceipt（若本地无此面则登记为上游增量不移植，见 §3）；i18n guarded keys |

## 3. ACode 适配（与上游不等价处）

1. **dontAsk/auto 扩展档保留**：上游 auto 是 deny 桩，ACode auto 是风险分类器
   （specs/auto-mode-risk-classifier.md）——不动。dontAsk 不进上游 strictness 表但进
   ACode MODE_SEVERITY（既有裁决），guarded 插在 build(4) 与 yolo 之间需重排序值。
2. **策略地板/熔断**：ACode isYoloTrustBypassActive 谓词扩 guarded（同档受地板压制）；
   熔断 ask 降级对 guarded user-once 无冲突（user-once 本就 ask）。
3. **bash-target-risk 防御层保留**（ACode 自研，上游无）：guarded matcher 先于 target-risk
   判定（危险文法命中即 user-once，不再走 critical 分级）；未命中时既有分级照常。
4. **composerRecent 权限记忆**：ACode 无 FullAccessRecentReceipt/pendingCommandRegistry
   富记录面（上游「新任务默认权限」特性未移植）——本批不补该特性，V4InteractionDialogs
   只加 committedMode 回读，grant 不进 recent 记忆。登记为上游增量缺席，非缺陷。
5. **测试**：上游 guarded-*.test.ts 6 份全部移植——command/deletion 经 vitest-shim
   机械改写（260 用例）；mode/approval/user-interaction 手写 node:test（ACode 语义边界：
   dontAsk 收敛、nesting-policy 严格序、guarded 不消费 hook modify）；subagent 因无
   createTestAgentRuntime 基建改写为 broker 包装 + executor 组合直测（memory-dream 同款裁决）。
6. **alwaysAsk 直通例外**：ACode checkAlwaysAsk 的 yolo 直通（C11 裁决）对 guarded 关闭
   ——上游 alwaysAsk 压过一切放行分支，guarded 保留 CreateWorkflow 等逐次确认。
7. **应答边界落点**：单次确认的 escalate/持久授权拒绝放在 permission-flow 的 race try 内
   （异常走既有 catch → PermissionResolved deny + 错误结果），不裸抛穿 executor。
6. **400 行**：guarded/ 8 文件均 <400；service/flow/dialog 增量控制在既有豁免面内。

## 4. 验收

- guarded 危险命令逐次确认（allow_once/deny 二选项），确认后仅本次执行；再次执行再弹。
- yolo 下同一命令不弹（对照）；build 下走既有审批（对照）。
- planEnabled+guarded：危险命令 deny（Plan 优先）。
- cmd/git-bash dialect 的删除文法命中；POSIX rm/rsync/find/git 命中；--help/dry-run 豁免。
- 子代理：父 guarded + 声明 bypassPermissions → guarded；严格序收窄。
- 审批窗切 guarded/yolo 授权链走通；user-once 只可切 yolo。
- pnpm typecheck / lint / architecture --changed / 相关包测试全绿。