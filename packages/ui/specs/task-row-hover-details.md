# 会话行悬停详情卡

> 状态：**已落地（2026-11-26）**
> 上游参照：zai-org/ZCode v4.0.0（`a4b44451`，Apache-2.0）
> `ui/src/task-row-hover/`（`TaskRowIdentityHoverCard.tsx` 360 行 + contract + 模块清单）
> 上游行为规格：`docs/ui/task-row-hover-details.md`
> 关联：`docs/upstream-v4-feature-parity-2026-11-23.md` §9.1「任务行悬停详情卡」

## 1. 产品规则

- 侧栏任务行在桌面悬停 300ms 后显示一张只读卡片：任务实际工作目录、最近活动、
  当前分支、变更统计。
- 解决两个具体问题：worktree 任务在行内只有 `GitBranch` 图标，看不出实际执行目录；
  切到非当前会话前无法确认它跑在哪个目录、最近是否活跃。
- 卡片**只读**：不修改任务、workspace、Git 状态，不写任何 store。
- 触屏（`(hover: none)`）不挂载卡片；键盘 `:focus-visible` 聚焦行时延迟打开。
- 指针从行移入卡片不关闭，允许选中、复制卡片里的路径。
- 卡片内右键不冒泡到任务列表的 `ContextMenuTrigger`，保留系统原生「复制」菜单。
- 定位 `side="right"` / `align="start"`，宽 `w-80`，空间不足按 Radix 可用宽度收缩、内部滚动。

## 2. 卡片内容

```
[图标] 工作区 / worktree 标签
       ~/.acode/worktrees/787b/repo
──────────────────────────────────────
最近活动 1 分钟前
分支 main / 游离 HEAD
+12 -3
```

| 字段 | 来源 |
|---|---|
| 标题 | `formatWorktreeLabel(intl, task.worktreeRoot)`；为 null 时回退行内 `workspaceLabel` |
| 图标 | 远端 `Cloud`；受管 worktree `FolderGit2`；本地普通 `Folder` |
| 路径 | `task.cwd ?? task.workspacePath`，按对应 Host 的 home 缩写为 `~` |
| 最近活动 | 复用 `WorkspaceLastActivity`（`getTaskListRowActivity(task).lastActivityAt ?? task.updatedAt`） |
| 分支 | 卡片打开且 `rpcReady` 时调 `gitService.getRepositorySummary({ workspacePath })`；`isRepository` 为真才显示，`headRefType === "detached"` 显示「游离 HEAD」 |
| 变更统计 | `getTaskChangeSummary(task)` 的 `added`/`removed`，`text-diff-added` / `text-diff-removed` |

Git 查询是**一次性快照**：只在卡片打开后查一次，关闭即丢弃，不轮询，不写回任务状态。

## 3. 数据归属

| 数据 | owner | 说明 |
|---|---|---|
| 任务事实 | 调用方的 `task`（`ACodeTaskMeta`） | 卡片不自取任务列表 |
| 本地服务 | `useBaseWorkspaceServices()` | **固定**读本机：同路径远端 tab 处于活动态时不能继承 remote session |
| 远端服务 | `useWorkspaceServicesResolution(workspacePath, remoteSessionId, workspaceIdentity)` | 按任务身份路由到对应 Host |
| 服务判定 | `task.workspaceIdentity?.trim()` | 非空 → 远端分支；空 → 本地分支 |

`task.cwd` 与 `task.workspacePath` 的分工：worktree 任务的 `workspacePath` 是项目主目录，
**不能**用于展示或 Git 查询；路径与 Git 一律用 `cwd ?? workspacePath`。

## 4. 与上游的差异

1. **不显示设备名徽标**。上游远端任务用 `RemoteTaskDeviceLabel`（设备名 + 短状态），
   它依赖 `lib/taskSourceAttribution.ts`、`hooks/RemoteProjectPresentationContext.ts`、
   `hooks/useSourceServerStatuses.ts`、`lib/remoteConnectionPresentation.ts` 四个文件，
   而 ACode **没有 source-server 名注册表**（§9.3 已裁定 `useSourceServerDisplayNames`
   不移植，B2 裁决同样排除设备分区）。本仓只保留 `Cloud` 图标 + 远端路径，
   与行内既有的 `CloudUpload` 远端语义一致；地址、连接类型、连接状态、设置入口
   仍归项目行与会话头部。
2. **禁用条件用 `(hover: none)`，不用 `isWebRemoteControl`**。ACode 没有该标志；
   手机远控壳本身 `isDesktop === false` 且触摸设备命中 `hover: none`，覆盖同一场景。
   桌面浏览器访问远端 workspace 仍会显示卡片——卡片只读，不构成风险。
3. **分组行替换原有 Tooltip**（上游同款）：原 Tooltip 的 `+/-` 变更统计并入卡片，
   拖拽期间（`tooltipsDisabled`）不挂载。
4. 纯函数抽到 `taskRowHoverView.ts` 便于 `node:test` 直测（本仓无 React 组件测试设施）。

## 5. 时序

```
指针进入行 ──300ms──► open=true ──► 挂载内容
                                     ├─ 本地: base systemService.info() → home 缩写
                                     │        base gitService.getRepositorySummary()
                                     └─ 远端: rpcReady ? useWorkspaceServices → 同上
                                                     : 原始路径 + 无分支（不发 RPC）
指针离开行/卡片 ──► open=false ──► 内容卸载，快照丢弃
任务切换 / 行卸载 / disabled 变化 ──► 定时器清除 + open=false
```

## 6. 验收场景

1. 本地任务悬停 → 卡片显示目录（`~` 缩写）、最近活动、分支（仓库时）、变更统计。
2. worktree 任务 → 标题为 `<仓库名> · <bucket>`，路径为 worktree 根目录而非项目主目录。
3. 远端任务已连接 → 远端路径按远端 home 缩写，分支正常查询。
4. 远端任务未连接（`rpcReady === false`）→ 显示原始远程路径，**不发** `system.info` 与 Git 请求，分支行静默消失，卡片本身仍显示。
5. 触屏 → 不挂载卡片；单击仍打开会话。
6. 指针从行移入卡片 → 不关闭；卡片内右键 → 出现系统原生菜单。
7. 分组视图拖拽中 → 不挂载卡片。
8. 非 Git 目录 / Git 查询失败 → 分支行隐藏，不报错。
