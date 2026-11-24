# Spec：受管 worktree 任务（A1）移植侦察与裁决登记

> 状态：**侦察完成，未实施**。第一批上游移植 A1（`docs/upstream-v4-feature-parity-2026-11-23.md`）
> 原估 3–5 天，实测依赖闭包远超预估，本文登记事实与两条路线供产品裁决。
> 对照基线：上游 `zai-org/ZCode` v4.0.0（`a4b44451`）↔ ACode `feature/upstream-v4-batch1`。
> 上游规格：`docs/git/worktree.md`（808 行）；上游实现 `services/src/managed-worktree-tasks`（1089 行）
> + `git/managed-worktree`（620 行 repo）+ `ui/src/managed-worktrees`（891 行）。

## 1. 结论摘要

**A1 不是独立特性，是「项目层（B2）+ CLI cwd 身份链」两个大工程的产品面。**
直接移植被三个 ACode 缺失的基座阻断；按 ACode 现有 workspace 模型做等价降级版可行，
但语义与上游不等价（无项目归组、无多 root），需要产品裁决后再立实施 spec。

## 2. 阻断依赖（实测，ACode 全缺）

### D1：项目存储层（B2 的核心，约 2k 行 + schema）

上游 service 的 19 处仓储调用全部落在 `ProjectRepositoryContract`：
- `requireProject(projectId)`：startNewTask 校验「worktree 只从项目主目录检出」、listWorktrees/
  pruneWorktrees/listStartRefs 按 project.roots 枚举源仓库。
- `reserveCreatedTask`：CLI 首发前预留任务行（cwd/worktreeRoot/additionalDirectories/creationCommand
  幂等回执，session_creation_commands 表）。
- `resolveSessionDirectories`：forkToWorktree 从 tasks-index 读父任务 cwd 与项目（不信任 UI）。
- `listTasksByWorktree`：删除前占用检查。
- `releaseReservedTask`：失败/放弃时释放预留。

ACode tasks-index（`session/tasksDatabase/schema-v1.ts`）**没有** `root_path`/`worktree_root`/
`project_id`/`execution_directories` 列，没有项目表，没有 creation receipts 表。
上游这些列在 `project-storage/schema.baseline.sql`（独立 sqlite，含 hosts/projects/roots 表）。

### D2：CLI 会话 cwd ≠ workspace 的身份链（约 20 文件）

上游「任务属于项目 workspace（key 不变），执行路径是 worktree」贯穿：
- `createSession.cwd` + `forkAssistant.targetCwd`（strict schema，Host-only 字段 +
  `HOST_WORKTREE_COMMAND` symbol 盖章，renderer 携带即拒）。
- `workspaceRefWithCwd` / `resolveResumeWorkspaceRef`：冷恢复执行路径取持久化目录。
- `classifyLocalSessionDirectory`（adapters）：same/worktree/removed-worktree/other 四态归属判定，
  冷恢复/激活路径的归属证明（projectID 是有损 slug 不能单独作证，MR !3520 CR-01）。
- `resolveWorkspaceHookTrustIdentity`（shared/managed-worktree/trust-identity.ts，105 行）：
  受管 worktree 归一到源仓库——Hook Trust、项目权限（project_id）、项目记忆、MCP key、
  插件信任、hook-review target 解析 **7 个消费方**共用同一 resolver。
- `session/releaseUnderDirectory`：删除前卸载驻留会话（busy 判定复用 residency facts）。
- `recordPendingWorktreeCreation` + `worktree_creation` timeline part + `worktreeCreated` row marker
  + 冷恢复 hydration + 分享投影剥离（本机路径不出公开载荷）。
- sessions-index `worktreeSessionIds` 摘要查询。

ACode 现状：`SessionInfo` 已有 projectID/directory 字段，`projectIdFromDirectory` 已有 3 个消费点，
但 **trust-identity resolver、四态归属分类器、cwd 命令面、timeline part 全缺**。
ACode 的 `create-app.ts` 直接 `projectIdFromDirectory(workingDirectory)`，无归一。

### D3：Host 装配面（约 8 文件）

- `IManagedWorktreeService` descriptor + channels + accessor（手机/旧 Host 缺省）。
- `supportsWorktreeCwd` 能力位（CLI hello 声明 + Host 启动屏障集合）。
- `queryCommandResult`（commands/query 对账，ACode 已有 commandsQuery 可复用）。
- removalGate（删除租约，与 Agent/终端共享）+ 终端 `isCwdBlocked` + `listTerminalIdsUnderPath`
  （ACode 终端服务无这两个方法）。
- quitBlockerReporter（创建中阻止退出，desktop main 确认弹窗；ACode 无此机制）。
- git posture 适配：上游 `worktree add --detach` 单步完整 checkout；ACode posture 网关
  **强制 `--no-checkout` + populate 档 checkout 两步**（`session-worktree-manager.ts` 已有先例，
  gitWorktreeRepo 620 行需按此改写创建路径）。

## 3. 两条路线

### 路线一：随 B2 项目层整体移植（上游等价语义）

先落 project-storage（或等价项目模型）+ D2 身份链，再搬 service/UI。
估 2–3 周，与 B2（1.5–3 周）合并排期。**适合决定要项目层的场景。**

### 路线二：workspace 级降级版（ACode 等价语义，无项目概念）

- 任务归属 = workspacePath（现有 key），worktree 只从 workspace 根检出（单 root）。
- tasks-index 增 `root_path`/`worktree_root` 两列（migration），任务行预留走现有
  taskIndexRepo 写入串行链；fork 父任务定位按 (workspace_key, task_id) 直查。
- D2 身份链**不可省**（安全边界）：trust-identity resolver + 四态分类器 + cwd 命令面 +
  Host 盖章 + releaseUnderDirectory + timeline part 仍要全落。
- UI：worktree 复选框资格改判「本地桌面 + Git 仓库 + 无远程 identity」（去掉 draftProjectId）；
  managed-worktrees UI 模块 891 行可大部分复用（projectId 触点仅 7 处，改传 workspacePath）。
- 估 8–12 天。**语义差异**：无多 root 项目归组、listWorktrees 按单仓库、
  additionalDirectories 映射退化为 workspace 根单目录。

## 4. 不做（无论哪条路线）

- 不搬上游 `carryChanges`（携带未提交改动）首版——ACode CLI session worktree 明确不携带，
  产品语义先对齐再立项。
- 不搬 quitBlocker 首版（ACode 无退出确认机制，创建中退出风险以 UI 提示替代，另登记）。
- 不动模型面 Bash 的 worktree 审批（系统面不借道，ACode 既有裁决）。

## 5. 裁决请求

1. 要项目层吗？要 → 路线一随 B2；不要 → 路线二。
2. 路线二的语义差异（单 root、无项目归组）可接受吗？
3. carryChanges 与 quitBlocker 的后置登记确认。

裁决前本 spec 只做事实登记，不立实施 spec、不改代码。