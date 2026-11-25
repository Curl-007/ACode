# managed-worktree 移植实施 spec（上游 v4 A1，路线 1）

- 状态：服务+CLI 链已实施（2026-11-25）；UI 面板（上游 ui/managed-worktrees 17 文件）随 B2-c 项目侧栏批次实施，本 spec §7 保留其清单。
- 裁决：用户裁决「需要裁决的 以上游为准」——A1 从「登记待裁决」转为按上游语义实施（路线 1：受管 worktree 由 Host 统一创建与回收，CLI 只消费 cwd + 创建事实）。
- 上游参照：zai-org/ZCode v4.0.0（Apache-2.0，Copyright 2026 Z.AI Co., Ltd），
  `docs/git/worktree.md`、`packages/shared/src/managed-worktree*`、`packages/services/src/git/managed-worktree*`、
  `packages/services/src/managed-worktree-tasks/`、`apps/zcode-cli/packages/bootstrap/src/zcode-protocol/v4-bridge.ts`。
- 台账：third-party/copied-components.json 增补 ZCode managed worktree 条目；许可快照复用 sha256 fa36dc31…40a49.txt。

## 1. 产品规则

1. workspace key = 项目目录（源仓库 trust identity），cwd = worktree 目录。同一项目的多个 worktree 会话在项目侧栏归并为同一项目，不产生第二身份。
2. 受管 worktree 布局：`<dataBaseDir>/.acode/worktrees/<bucket:4hex>/<repoBasename>`；bucket 由源仓库路径派生，4 位 hex 控制 Windows 路径长度。macOS 根目录放置 `.metadata_never_index`。
3. 「受管」判定必须叠加三重校验：路径布局解析 + `git worktree list` 命中 + `.git` gitdir/反向链接/commondir 严格校验。布局命中但校验失败 → 按普通目录处理（fail-safe），不进入受管删除流。
4. 仅本地 workspace 支持 cwd≠workspacePath（`WorktreeCwdLocalOnlyError`）；远程 identity 一律拒绝，不做格式猜测。
5. fork 到新 worktree（forkAssistant.targetCwd）：child 会话目录 = targetCwd.cwd，项目身份 = 从 cwd 派生的 trust identity（源仓库路径），创建事实（path/sha/ref/output）随 child 首条 timeline 落盘。
6. 创建事实 timeline：`worktree_creation` worklog part + `WorktreeCreated` 事件；冷恢复 hydration 必须重放，投影在轮首 lightBoundary 插入 worktreeCreated 行。
7. 删除受管 worktree 是受门禁的破坏性操作：removal gate 同时检查 agent 会话占用与 terminal cwd 占用；有占用 → 拒绝并返回占用清单，不静默强删。
8. 权限/记忆的项目身份使用 `AgentRuntimeConfig.projectDirectory`（存在时）而非 cwd；fork 到 worktree 的 child 权限迁移只保留 deny/ask 规则，allow 规则不带入（新目录未授信）。
9. worktreeCwd 能力经 v4 capability 协商：Host 只对盖过受信 stamp 的 client 开放 cwd/targetCwd 字段；未协商/未盖章 → 拒绝，不静默忽略。

## 2. 状态所有者

- 目录布局与路径解析：`packages/shared/src/managed-worktree/`（纯函数，无 IO；layers app）。
- trust identity 解析与目录关系分类：`@acode/adapters/config`（resolveWorkspaceHookTrustIdentityForWorkspace / classifyLocalSessionDirectory，node:fs IO 归 adapters）。
- 待落盘创建事实：AgentRuntime `RuntimeSidecarOwner`（runtime-worktree-creation.ts，CLI-05 I8：pending 可变事实 owner + 冻结 port，`??=` 幂等、原子 take）。
- worktree 创建/删除执行：services git managed-worktree repo（唯一写入路径；两步 `--no-checkout` + populate checkout，沿用 session-worktree-manager.ts 先例，替代上游 `--detach` 单步，规避 ACode git posture 限制）。
- 删除门禁与任务编排：services managed-worktree-tasks（removal gate 输入 = agent 会话 busy 态 + terminal cwd 清单，二者经注入端口获取，不反向 import runtime）。
- 会话 cwd 覆盖：v4-binder createSessionRecord（workspaceRefWithCwd）；resume 用 resolveResumeWorkspaceRef（本地 stored path 优先）。

## 3. 接口与协议

- shared v4：`createSession.cwd` / `createSession.worktreeCreation`（worktreeCreationRecordSchema：path、sha、ref nullable、output≤64k）；`forkAssistant.targetCwd`（forkTargetCwdSchema：cwd、childSessionId、worktreeCreation）；rows `worktreeCreated` timelineMarker；拆分叶 worktree-command.ts 守 400 行门。
- contracts：WorktreeCreationFact / WorktreeCreationTimelinePart（timelineType "worktree_creation"）；SessionEventType.WorktreeCreated + payload。
- core：`AgentRuntimeConfig.projectDirectory`；StableConversationForkOptions.targetCwd → StableConversationForkTargetCwd{directory,projectID,worktreeCreation}；`recordPendingWorktreeCreation(fact)`。
- Host↔CLI：capability `worktreeCwd` 进 V4_CAPABILITY_KEYS 闭集；acodeAgentService 以 worktreeCwdClients WeakSet + HOST_WORKTREE_COMMAND symbol stamp 盖章，renderer 未盖章的 cwd/targetCwd 一律拒绝。
- 服务面：IManagedWorktreeService 经 ServiceChannels.ManagedWorktrees + accessor/client 代理；createServiceDescriptor 第二参 allowedMethods 白名单显式列方法。

## 4. 事件顺序（fork 到 worktree）

```
renderer → Host(capability+stamp 校验) → v4 forkAssistant(targetCwd)
  → binder: workspaceRefWithCwd(本地校验) + trust identity(cwd) → projectID
  → runtime.forkStableConversationAtMessage(targetCwd)
      → buildForkedSessionInput(placement=worktree) + migrateForkPermissionToWorkspace(去 allow)
      → child input 记 worktreeCreation → recordPendingWorktreeCreation(child runtime)
  → child 首 turn: persistPendingWorktreeCreationTimeline(worklog part + WorktreeCreated 事件)
  → hydration/projection: worktree_creation → worktreeCreated 行(轮首 lightBoundary)
```

## 5. ACode 适配差异（Modified by ACode）

- 品牌 `.zcode` → `.acode`；dataBaseDir 经 resolveACodeDataBaseDir（ACODE_DATA_BASE_DIR env || homedir；env 用途/优先级/错误行为以本 spec 为准，缺省 homedir，非法值回落 homedir）。
- git 创建两步化（posture 约束）；上游 `--detach` 单步语义等价（HEAD detached 于指定 sha）。
- carryChanges / quitBlocker：按上游裁决纳入（carryChanges 随 fork targetCwd 支持；quitBlocker 归 removal gate 占用清单）。
- 上游 connectionProfiles/sourceServers 不存在于 ACode：remote 面拒绝 cwd，不做映射。

## 6. 验收场景（测试）

1. 布局解析：合法/非法 bucket、越界路径、win32 大小写等价（shared 单测）。
2. trust identity：.git 文件 gitdir 指向、反向链接不符、commondir 不符 → 各归位（adapters 单测）。
3. workspaceRefWithCwd：远程 identity 抛 WorktreeCwdLocalOnlyError；本地覆盖成功。
4. fork targetCwd：child input 目录=worktree、projectID=源仓库、allow 规则被剥离、worklog part + WorktreeCreated 事件落盘（core 单测）。
5. pending owner：重复 record 幂等（??=）、consume 原子、turn 持久化一次。
6. removal gate：agent busy / terminal cwd 占用 → 拒绝 + 清单；空闲 → 允许。
7. capability：未盖章 client 携带 cwd/targetCwd → 拒绝。

## 7. 剩余实施清单

- CreatingRows 侧栏行 + useTaskWorktreePlacement（任务 cwd/worktreeRoot 元数据投影）随 B2-c 侧栏批次。
- worktree 管理弹窗（listWorktrees/removeWorktree/pruneWorktrees 的 UI 消费；服务面已就绪）。
- quitBlocker reportCreatingCount → Main 退出阻断（ACode 暂无 quitBlockerReporter 面，登记后续）。

## 7b. UI 批次已实施（2026-11-25）

- packages/ui/src/managed-worktrees：contract/contexts/errors/label/useWorktreeSupport/
  useManagedWorktreeCreations(+Settlements)/WorktreeOutputBlock/WorktreeCreatedMarker/
  WorktreeComposerControls(Toggle+BranchPicker)/ForkDestinationMenu/ManagedWorktreeCreationView。
- store：draftWorktree/draftWorktreeCreationId/worktreeHandoff 字段 + setDraftWorktree/
  beginWorktreeHandoff/finishWorktreeHandoff/viewWorktreeCreation 动作；startDraft 重置。
- SessionPane：forkToWorktree（Host 编排 CAS 信封）+ draft worktree 首发分支（projectId 经
  projectService.saveProject reuseExistingRoot 幂等解析——ACode 无 B2-c 项目选择器）+
  ForkDestinationContext.Provider + 创建/交接覆盖视图 + finishWorktreeHandoff effect。
- ConversationRowView：fork 目的地菜单分支 + worktreeCreated 输出块渲染。
- WorkspaceShellLayout：settlement 处理（session-started → 打开会话 + handoff；dismissed →
  首条消息回草稿）+ composer 开关/分支胶囊（仅本地 project 草稿态）。
- i18n：73 键 × en-US/zh-CN（品牌替换 ZCode→ACode）。
- ACode 适配：用户气泡复用 ConversationRowView 同族样式（无独立 Bubble 组件）；
  inWorktree 暂恒 false（依赖 useTaskWorktreePlacement，随 B2-c）。

## 8. 已实施（2026-11-25，服务+CLI 链）

- shared 类型/布局/trust 模块、v4 协议字段（worktree-command/capabilities/rows/session-release）、contracts fact/事件。
- core owner（runtime-worktree-creation）+ fork 放置 + 权限迁移（去 allow）+ projectDirectory 消费（config/events/project-memory）。
- adapters trust/classify 导出；bootstrap create-app/binder/handlers/workspace（workspaceRefWithCwd/resolveResumeWorkspaceRef）/hydration 重放/projection worktreeCreated 行/capability 回答。
- Host：worktreeCwd 能力协商（worktreeCwdSupport）+ HOST_WORKTREE_COMMAND stamp 门 + supportsWorktreeCwd/queryCommandResult/releaseSessionsUnderDirectory + runSessionOperation 删除闸门包裹（send/subscribe）。
- services git/managed-worktree repo（两步创建 + carry/copy/list 拆叶；check-ignore 位置参数批用换行输出 + core.quotePath=false，git 2.46 不支持 -z 位置参形）；managed-worktree-tasks（context/actions/flow/recovery/state/removal/removal-gate 拆叶）；terminal listTerminalIdsUnderPath/isCwdBlocked；node.ts 装配 + accessor/client 代理。
- git posture R4-10 三形状增补（spec git-posture-gateway.md 先落档）。
- 测试：shared 布局 6 + posture R4-10 正反例；services removal gate 5 + 编排 5 + 能力协商 3 + 真 git repo 集成 5；CLI owner 3 + workspace 6 + hydration 3 + projection 2 + capability 2。全部通过。
- 台账 ZCode managed worktree 条目（27 项）；收口表 A1 行更新。

## B2-c 侧栏创建中行（2026-11-26 落地）

- `ManagedWorktreeCreatingRows`：行集合只来自 Host 的创建记录（`useManagedWorktreeCreations`），
  按 `workspacePath` 过滤；没有记录时整段不渲染。不在 renderer 推算阶段或进度。
- 点击：切到该 workspace（`activateTabByPath`，不存在时 `addTab`），并在主区
  `viewWorktreeCreation(workspacePath, creation.id)` 展示这条记录；活动态 = 同 workspace 且
  `activeTaskId === null` 且 `draftWorktreeCreationId === creation.id`。
- 呈现：`phase === "failed"` 用警示图标 + `git.managedWorktree.creation.failed`，其余用转圈 +
  `git.managedWorktree.creation.sidebarRow`；标题优先用 `promptText`，缺省用 forkTitle。
- 位置：`WorkspaceSidebarItem` 的 `CollapsibleContent` 内、`TaskList` 之前。
- 验收：`packages/ui/test/worktreeCreatingRows.test.ts`（5 例）。
