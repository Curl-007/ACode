# Spec：项目侧栏 / 项目层（B2）移植实施

> 状态：**已完成（2026-11-26）**（B2-a 基础层 + owner + UI、B2-b 入口登记、B2-c 项目批量管理、
> B2-d 分组视图、B2-e 设置入口已落地）。裁决：**「B2 项目侧栏 以上游为准」**（用户 2026-11-26）——引入「项目」
> 作为侧栏一等实体，按上游信息架构实施。
> 上游参照：`zai-org/ZCode` v4.0.0（`a4b44451`，Apache-2.0）
> `packages/ui/src/project-sidebar/`（96 文件 16.6k 行）+ `project-workflow/` +
> `services/src/project/` + `services/src/remote-projects/`。
> 台账：third-party/copied-components.json 增补 project-sidebar 条目。

## 1. 信息架构（上游为准）

侧栏从「workspace 平铺」改为「项目 → 任务」两层：

```
侧栏
├── 项目行（ProjectNode）            ← 项目名、roots 图标、连接状态、更多/查看文件/新建任务
│   ├── 任务行（ProjectTaskRows）    ← 沿用现有任务行操作与未读规则
│   └── 草稿行（draft-task-row）     ← 未提交的新任务
├── 设备分区（RemoteHostSection）    ← 远端 Host 与连接进度
├── 归档（ArchiveManagement）
└── 管理（ProjectManagement）
```

- **项目行**：`0/1 root` 用 Folder/FolderOpen，多 root 用 Folders/FoldersOpen；远端复用连接
  展示模型的五态图标。hover/focus/touch 保留更多、查看文件、新建任务三个入口；右键复用
  相同操作定义；按钮不触发行折叠。
- **任务行**：沿用现有 `WorkspaceSidebar` 任务行操作、shared-host attachment、
  continuous/replayable 传输。CLI 不接收项目 ID。
- **折叠状态**：归常驻侧栏（`useProjectSidebarPreferences`），项目行只接收值与切换命令；
  文件树替换列表后返回不能重置折叠。

## 2. 数据归属（唯一 owner）

| 数据 | owner | 其他方 |
|---|---|---|
| 项目行集合、项目归属、任务归属 | Host `projectService.readTree` | UI 只保存折叠/视图/表单草稿 |
| 任务活动（running/unread） | 实时 sessions-index | 只附加 activity，不补行、不写回归属 |
| 窗口级项目目录（Web 远端） | `windowProjectDirectory` attachment 能力 | 无能力时回退 base 目录 |
| 远端入口列表 | 本机入口 ID（`addEntry`） | 远端 readTree 决定这些项目的权威内容 |
| 项目草稿 | `ProjectEditor` 唯一持有 | 保存才提交，取消不写入 |
| 文件夹信任确认 | `ProjectEditor`（一次性） | 只授权本次创建，不持久化 |

**读取以请求序号拒绝迟到结果**；workspace/remote endpoint 变化立即取消旧结果资格。

## 3. 移植范围（本批）

按上游分层，本批落**桌面本机可用**的完整项目侧栏；Web 远端目录能力（`windowProjectDirectory`）
与远端入口登记保持与上游同一契约，ACode 无该 attachment 时走 `?? services` 回退。

### 3.1 基础层（无 UI）

- `contract.ts`：类型与转出（`ProjectTree`/`ProjectTask`/`VirtualProject` 等从 services 转出）。
- `project-tree-reader.ts`：按 Host 读 `readTree`，组装 `ProjectTree` + `RemoteProjectDirectory`。
- `view.ts` / `grouped-view.ts`：稳定化（`stabilizeProjectTree`）、活动合并
  （`applyProjectTaskActivities`）、分组键。
- `projectOrder.ts` / `view-preference.ts` / `archive-view.ts` / `grouped-expansion.ts`：
  纯函数（顺序、视图偏好、归档视图、分组展开）。

### 3.2 owner 与 hooks

- `ProjectDirectoryProvider.tsx`：窗口级唯一 owner；`useOptionalProjectDirectory` /
  `useOptionalProjectDirectoryActions` / `useOptionalProjectSelectionDirectory` 三个读面。
- `useProjectTree.ts`：树读取 + 请求序号 + 活动合并 + 未读信号。
- `useProjectManagement.ts` / `useProjectPinIntent.ts` / `useProjectSidebarPreferences.ts` /
  `useProjectFileTree.ts` / `useProjectTaskActions.ts` / `useProjectTaskNavigation.ts` /
  `useProjectUnreadSignals.ts` / `useProjectDisplayOrderSync.ts` / `useProjectRemoteSync.tsx`。

### 3.3 UI 组件

- `index.tsx`：侧栏主体（`ProjectSidebar`）。
- `ProjectNode.tsx` / `ProjectNodeContent.tsx` / `ProjectSidebarNode.tsx` /
  `ProjectSidebarNavigation.tsx` / `ProjectSidebarListHeader.tsx` / `ProjectFolderIcon.tsx` /
  `ProjectIdentityHoverCard.tsx` / `ProjectSections.tsx` / `PurposeSections.tsx`。
- `ProjectTaskRows.tsx` / `ProjectTaskListContext.ts` / `HomeOnlyWorkspaceRows.tsx`。
- `ProjectCreation.tsx` / `ProjectEditor.tsx` / `ProjectRemovalDialog.tsx` /
  `ProjectFolderTrustDialog.tsx` / `ProjectComposerMenu.tsx`。
- `ProjectManagement.tsx` / `ProjectManagementRow.tsx` / `ProjectManagement` 视图。
- `SortableProjects.tsx` / `WorkspaceDragOverlay.tsx` / `task-mutation.ts` / `timelineDates.ts`。
- `RemoteHostSection.tsx` / `RemoteProjectList.tsx` / `RemoteProjectMenu.tsx` /
  `RemoteProjectPicker.tsx` / `OfflineRemoteProjectRows.tsx` / `RemoteConnectionProgressSection.tsx` /
  `RemoteConversationDisconnected.tsx` / `useRemoteProjectConnectionPresentation.ts` /
  `useRemoteWorkspaceConnectionGate.ts` / `remote-project-connection.ts` / `remote-navigation.ts`。
- `ArchiveGroupCard.tsx` / `ArchiveManagement.tsx` / `useArchiveManagement.ts` / `RemovedProjects.tsx`。
- `useManagedWorktrees.ts` / `ManagedWorktreesDialog.tsx`（随 A1 已落的服务）。

### 3.4 分组视图（`grouped/`）

上游 `grouped/`（20 文件 4.5k 行）依赖 `services/src/task-groups`（556 行，ACode 无此包）。
ACode 有等价能力：`ACodeTaskGroup` + `useGroupedTaskView`（1095 行）+
`workspace-grouped-tasks`（3739 行）。

**ACode 适配**：`grouped/` 的数据源改接 `useGroupedTaskView` 与 `ACodeTaskGroup`，不移植
`services/src/task-groups`。分组拖拽、颜色、虚拟列表、粘性表头沿用上游交互。

## 4. 唯一 owner 与事件顺序

```
Host projectService.readTree  ──┐
                                ├─► ProjectDirectoryProvider（窗口级 owner，请求序号）
实时 sessions-index（activity） ─┘         │
                                            ├─► useProjectTree（树 + 活动 + 未读）
                                            │        │
                                            │        └─► ProjectSidebar（折叠/视图只读这里）
                                            │
                                            └─► ProjectEditor（唯一草稿 owner）
                                                     └─► saveProject / prepareSession（Host 原子预留）
```

- 迟到结果：按请求序号丢弃；workspace/remote endpoint 变化令旧结果失效。
- 拖动只发 `moveTask`；缺 root 经确认重试；失败保持原树。
- 软删项目保留任务归属；恢复需用户显式选择同 roots 的已删项目。

## 5. 验收场景

1. 树读取：按 Host 分组、迟到结果丢弃、endpoint 变化失效。
2. 项目行：0/1 root 与多 root 图标、远端五态图标、三个入口不触发行折叠。
3. 折叠：折叠状态归侧栏，文件树替换列表后返回不重置。
4. 创建：`prepareSession` 固化 cwd、草稿持有 projectId、选择其他项目重建未提升的预热实例。
5. 拖动：只发 `moveTask`、缺 root 确认重试、失败保持原树。
6. 删除与恢复：软删保留归属、恢复需显式选择。
7. 归档：归档视图开关与分组。
8. 文件夹信任：有源文件夹的新建/恢复在 saveProject 前确认，取消保留表单。
9. 分组视图：分组键稳定、拖拽跨组、虚拟列表、粘性表头。

## 6. 批次拆解

- B2-a（本批）：基础层 + owner + 核心 UI（项目行、任务行、折叠、排序、创建/编辑/删除）。
- B2-b：远端项目（设备分区、入口登记、连接门禁、诊断）。
- B2-c：归档与管理视图。
- B2-d：分组视图（接 ACode 的 `useGroupedTaskView`）。
- B2-e：composer 项目菜单、设置页项目页签、导航接线。

## 7. ACode 适配差异

- 品牌归一：`zcode` → `acode`（含 store 名、协议词、i18n 键前缀）。
- 分组数据源：`services/src/task-groups` 不移植，改接 `useGroupedTaskView` + `ACodeTaskGroup`。
- `windowProjectDirectory`：ACode 无该 attachment 能力时走 `?? services` 回退（与上游同一回退语义）。
- 400 行门禁：上游超限文件按职责拆分（`ProjectEditor`/`ProjectComposerMenu`/`group-item` 等）。

### 7.0 B2-b 远端入口登记（ACode 适配）

上游的远端入口由连接向导显式 `saveHost` + `addEntry` 写入；ACode 的远端 workspace 是
「已连接的 tab」，项目层原本没有生产者。落地方案：

- `useRemoteProjectEntrySync`（provider 内）：把**已连接且带 workspaceIdentity 的远端 tab**
  幂等投影为 Host + 入口（`projectId = legacy-single-root:<path>`，上游同款旧单目录形态）。
- 归属边界不变：远端会话事实仍由 `useRemoteWorkspaceHistory` 与 tabStore 唯一持有；
  该 hook 只写「本机有哪些远端项目入口」，不建连接、不改 tab、不写会话。
- 项目树仍按 Host 读权威 `readTree`；入口只是展示缓存，远端返回真实项目后由
  `resolveEntryProject` 自动升级（服务层已有 CAS 去重）。
- 离线/不可解析由 `mergeProjectTrees` 的 `availability.online` / `unresolved` 表达，
  项目行沿用同一状态做灰显与「连接设备」操作。

未移植：上游的设备分区（远程设备卡、连接进度条、诊断面板）——ACode 的远程连接状态由
既有 `ReconnectingRemoteWorkspaceLogTooltip` 与侧栏 workspace 行承载；再建一套设备分区会
形成第二份连接状态展示。

### 7.0.1 B2-c 项目批量管理 / B2-d 分组视图（ACode 适配）

- **B2-c**：上游是设置页「项目」分区（`ProjectManagement` + `ProjectManagementRow` +
  `project-management-view` 约 900 行）。ACode 的 `SettingsPage.tsx` 已到 god-component
  行数棘轮上限（1347），因此改为项目分区菜单打开的 `ProjectManagementDialog`，只保留三条
  真实动作：软删、恢复、清理已删项目数据（`measureProjectData` / `deleteProjectData` 已是
  B2 服务层能力）。不做上游的「设备全集批量移除」与「疑似未使用」推断。
- **B2-d**：分组视图由 ACode 既有 `WorkspaceGroupedTasksSection` + `useGroupedTaskView`
  承担，侧栏工具栏的视图切换（项目 / 分组 / 时间线 / 归档）即是入口；不再移植上游
  `TaskGroupedView`（547 行），避免两套分组渲染与两套拖拽排序。

### 7.1 不移植的上游 hook 与理由（B2-a 实测）

| 上游 | ACode 处置 | 理由 |
|---|---|---|
| `useProjectUnreadSignals` | 不移植 | ACode 已有唯一未读写入 owner：`lib/taskStatusUnreadSync.ts`（后台终态）+ `setActiveTaskId` 的 compare-and-clear。再挂一份会形成第二条写入路径。ACode 也没有 `onDynamicTaskUnreadSignal` 与手机远控查看状态（`WebRemoteControlStatus.mobileTaskView`）。 |
| `useTaskGroups` | 不移植 | ACode 无 `services/src/task-groups`；分组由 `useGroupedTaskView` + `ACodeTaskGroup` 提供（§3.4）。 |
| `useSourceServerDisplayNames` | 不移植 | ACode 无 `sourceServerManagementService` 名称注册表；设备标签取 `RemoteProjectHost` 自身投影。 |
| `useProjectDisplayOrderSync` | 不移植 | ACode 的 `IWindowControllerService` 无 `setProjectDisplayOrder`（手机远控排序上报）。 |
| 任务栏/Dock 角标写入 | 不移植 | `root/useRootPlatformEffects.ts` 的 `syncWindowUnreadCount` 已是单写者。 |
| `task-mutation` 的归档批删预检/永久删除 | 不移植 | ACode 无 `previewArchivedTaskDeletion(s)` / `permanentlyDeleteArchivedTask`；侧栏不提供批量永久删除入口。 |
| `task-mutation` 的 `readProjectTaskMeta` | 不移植 | ACode 的 `IWindowControllerService` 无 `getTaskMeta`；回落 base 服务会在远端任务上写错 Host。 |
| `ProjectComposerMenu` | 不移植 | ACode 的 composer 已有 workspace 切换菜单（`ChatEmptyWorkspacePreviewMenu`），项目行也提供「新建任务」；再挂一个项目菜单会形成第三条创建入口，违反「唯一写入路径」。 |
| `ProjectManagement` / `ArchiveManagement` 视图 | 不移植（B2-c/B2-e 已裁定） | 项目批量管理已改为分区菜单对话框（§7.0.1）；归档由既有 `WorkspaceArchivedTasksFlatSection` 承担；设置页项目页签因 `SettingsPage.tsx` 棘轮上限不新增分区，入口放在项目分区菜单。 |
| `WindowHostControllerMutation.rename` | 不移植 | ACode 的 mutation 联合没有 `rename`；改名继续走既有 workspace 作用域入口。 |
