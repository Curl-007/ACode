# Spec：项目存储层移植（B2 第一片，裁决：以上游为准）

> 状态：**B2-a 已实施**（2026-11-25）。用户裁决（2026-11-25）：全部登记裁决项以上游为准。B2 项目层按上游语义
> 移植，A1 managed-worktree 随之走路线一。来源：`zai-org/ZCode` v4.0.0（Apache-2.0，
> commit `a4b44451`）。上游语义真源：project-storage/CONTRACT.md（本 spec 只记 ACode 适配）。
> 台账登记 third-party/copied-components.json。

## 1. 范围（B2 拆三片，本片 = 存储基座）

| 片 | 内容 | 状态 |
|---|---|---|
| B2-a（本片） | shared/sqlite-migrations 模块（681 行）+ services/project-storage（2080 行）+ TaskIndexRepo/worker 装配 | ✅ 已实施 |
| B2-b | services/project（IProjectService + 自动归档 + 彻底删除数据）+ remote-projects + CLI sessionData 执行面 | ✅ 已实施 |
| B2-c | ui/project-sidebar（96 文件 16.6k 行）+ windowHostController 投影交织 | 后续 |

A1 managed-worktree 依赖本片 + B2-b 的 resolveSessionDirectories/prepareSession。

## 2. 产品规则（上游 CONTRACT.md 摘要）

- 项目 = Host 组织态（hosts/projects/project_roots 表，tasks-index 同库）；任务归属
  project_id 可 NULL（合法未归类）。CLI 事实（cli_* 列）只由 syncer 写，组织操作不写。
- 首次迁移只从旧 settings.lastWorkspaceSession 建项目（不扫历史任务目录复活入口）；
  历史任务按唯一 root 匹配归位，无匹配保持 NULL；账本不重跑。
- handoff_pending 位图（DELETE=1/TITLE=2/ORPHAN=4/OWNERSHIP_DECIDED=8）交接旧行意图；
  已判定归属（含 NULL）不被重复事实重算。
- fork 子任务同事务继承父行 project_id/cwd/worktree_root/execution_directories；
  父归属不可用回滚。
- 创建回执 session_creation_commands 以 (workspace_key,client_id,command_id) 幂等分配
  sessionId；reserveCreatedTask 预留行无 CLI 事实不进列表；releaseReservedTask 只撤无事实行。
- 远程单目录合同：可信 ownerHostId 非 local 只允许恰一固定 root；创建必须有项目。
- 迁移经 sqlite-migrations 公共端口：checksum 冻结、表级备份（空间不足跳过并告警）、
  单事务、失败回滚；同路径进程内串行 admission。

## 3. ACode 适配（与上游不等价处）

1. **迁移 ID 保留上游**（0005_projects…0010_task_worktree_root，含 previousIds 别名），
   便于后续上游同步对账；ACode 本地账本 0001–0004 语义与上游不同（0004 两边同 ID 不同
   checksum 是既有分叉，两库独立编号互不影响——ACode 库从未应用上游 0004）。
   tasksDatabase 既有 runner 不动（0001–0004 冻结）；项目迁移走独立 schema_migration
   账本（上游同款四列），由 TaskIndexRepo.initialize 在既有 runner 之后调用。
2. **无 source-server/connectionProfiles 面**：ACode settings 无这两个字段（远程只有
   SSH attachment）。migrateConnectionHosts 保留实现（读可选字段，缺席即空转）；
   ProjectMigrationContext.settings 类型收窄为 ACode AppSettings 的 Pick。
   buildServerRemoteWorkspaceIdentity ACode 已有（remote-workspace-identity.ts）核对后复用。
3. **品牌归一**：`.zcode/workspace`→`.acode/workspace`、`~/.zcode/backup`→`~/.acode/backup`、
   `.zcode-migration-backups`→`.acode-migration-backups`、ZCODE_AGENT_PROVIDER→ACODE_AGENT_PROVIDER。
4. **worker 装配**：ACode tasksStorageWorker 无 settings 注入——按上游补
   createSettingService().get() 传入 prepareTasksIndexStorage；TaskIndexRepo constructor
   扩 (migrationSettings, storageHostId, path, timeout) 四参（上游同款），既有调用点
   缺省兼容（无 settings 时首次迁移建 0 个项目，历史任务按 root 归位——与上游
   「settings 缺失不推断项目」语义一致）。
5. **task-groups 依赖**：ACode 分组面在 session/task-index/（无独立 task-groups 模块）；
   本片不搬上游 admitTaskGroup/0006_task_group_admissions（ACode 无该表），登记到 B2-b
   随 project 服务对照现有 groupedView 面再裁决。manifest requires 去掉 task-groups。
6. **400 行**：project-repository.ts 794 行拆读写两叶；legacy-tasks 345 行整文件；
   其余均 <400。sqlite-migrations 各文件 <400。
7. **测试**：上游 project-storage 测试面核对后移植；本片新增 node:test 覆盖
   首次迁移/幂等/fork 继承/创建回执/远程单目录/checksum 冻结。

## 3b. B2-b 实施记录（2026-11-25）

- services/project 整包 + remote-projects（去 connection-membership：ACode 无
  Source Server connectionProfiles 面，hostId 按 target 派生 remote-host-identity.ts）。
- CLI sessionData 执行面：shared session-data 契约（measure/purge；deletionPreview/
  Execute 归档永久删除 UI 面延后）、adapters session-data-files 端口 + sessions 仓储
  owned-trees/referrers/purge（拆 session-purge.ts 叶）、bootstrap session-data
  host 组装 + server 路由 + entrypoint files 装配、agent 服务 measure/purge 载体选择。
- 装配：node.ts projectService/remoteProjectService/scheduler（start + 设置补扫 +
  dispose 双路径）、accessor/client proxy、ServiceChannels.Project/RemoteProjects、
  syncer.activeTaskRefs、settings.lastActiveWorkspace/remote workspacePurpose、
  identity sourceServerId 解析。
- 测试：projectService 6 用例 + session-data 5 用例（bootstrap 补 test script）。
- 延后登记：connection-membership（Source Server profile 稳定身份）、
  sessionDeletionPreview/Execute（归档永久删除 UI）、legacy-single-root 装配
  （旧 Server 只读适配器已移植未接线）、B2-c 侧栏 UI。

## 4. 不做（本片）

- 不搬 project 服务与 UI（B2-b/c）。
- 不动 CLI 侧 schema_migration（adapters 自有 runner，两账本独立）。
- 不搬 STORAGE_MIGRATION_COMMAND CLI 命令面（上游建窗前一次性命令，随 B2-b 装配再搬）。

## 5. 验收

- 首次启动：settings 保留 workspace → 项目按序建立；历史任务唯一 root 归位；
  conversation 目录不建项目；重跑不重算。
- fork 继承、创建回执幂等、releaseReservedTask 三态、远程单目录拒绝。
- 迁移 checksum 冻结（改 SQL 即红）；备份空间不足跳过并告警。
- pnpm typecheck / lint / architecture --changed / services 测试全绿。