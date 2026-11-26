# 设置页「归档管理」分区

> 状态：**已落地（2026-11-26）**
> 上游参照：zai-org/ZCode v4.0.0（`a4b44451`，Apache-2.0）
> `ui/src/project-sidebar/ArchiveManagement.tsx`(189) + `ArchiveGroupCard.tsx`(172) +
> `useArchiveManagement.ts`(266) + `archive-view.ts`(54)
> 关联：`docs/upstream-v4-feature-parity-2026-11-23.md` §9.1「设置页归档管理分区」

## 1. 产品规则

- 设置页「数据与统计」组新增「归档管理」分区：按**项目 × 主机**分组列出所有已归档任务，
  可搜索、可按更新时间/创建时间排序、可按项目筛选。
- 每组可展开查看任务行（标题 + 时间），逐项「取消归档」或「永久删除」；
  组级菜单可「全部取消归档」「全部永久删除」。
- 顶部「全部永久删除」按钮：有筛选条件时文案变成「永久删除筛选结果」，
  只删**当前筛选出的**任务，不碰筛选外的归档。
- 删除是**永久**的：不进回收站、不可撤销。因此必须经确认弹窗，且确认时冻结身份集合
  （`archiveTaskKey`），搜索变化或新归档不能扩充已确认的批次。
- 空态分两种：完全没有归档 → 「暂无已归档会话」；有归档但筛不出来 → 「没有匹配的归档会话」。
- 读取失败显示错误 + 重试，不当成空列表。

## 2. 数据归属与接口

| 数据 | owner | 说明 |
|---|---|---|
| 项目树（含归档任务） | `ProjectDirectoryProvider` → `useProjectTree` | 与侧栏同一份目录，不另建第二份事实 |
| 分组与筛选 | `project-sidebar/archive-view.ts`（**已移植**，此前只被测试引用） | 纯函数，无 React |
| 取消归档 | `mutateProjectTask({kind:"archive", archived:false})` | 与侧栏同一命令路径 |
| 永久删除 | `IACodeTaskService.deleteArchivedTasks({taskIds})` | **本仓既有**批量删除面，逐项事务 + 归档 guard |
| 主机标签 | `project-sidebar/remoteHostLabel.ts`（本批新增） | 从上游 `RemoteHostSection.tsx` 摘出单个函数 |

### 与上游的关键差异：删除链路

上游删除走 `sessionDeletionPreview*`（预览 → 批准 → `permanentlyDeleteProjectTask`），
那条链路依赖 CLI 的 `v4/storage/sessionData/deletionPreview{Batch,Execute}` 三个方法
与 session store 的 `inspectSessionDeletions`/`beginSessionDeletion`/`completeSessionDeletion`。
**本仓这三样全都没有**（`transport.ts` 只有 `sessionDataMeasure`/`sessionDataPurge`）。

因此本仓不移植预览链路，改用既有的 `deleteArchivedTasks`：

```
勾选/筛选出的任务
  └─► 确认弹窗（冻结 archiveTaskKey 集合，显示任务数）
        └─► deleteArchivedTasks({ workspacePath, workspaceIdentity, taskIds })
              └─► 逐项事务：deletedTaskIds / skippedTaskIds / failedTaskIds
                    └─► 结果行「成功 N 项，失败 M 项，跳过 K 项」+ refresh()
```

上游预览能给出的「将保留哪些附件 / 哪些分叉独立」信息，本仓这条链路给不出——
`deleteArchivedTasks` 只删任务索引记录，不清理 CLI 会话数据。这是**语义差异**，
不是遗漏：本仓的删除更保守（不动会话数据），所以不需要预览。

## 3. 与上游的差异

- 删除链路换成 `deleteArchivedTasks`（见 §2）。上游 `reason.*` 词表（running / in-use /
  not-found / not-archived / changed / unavailable）本仓只有 `not-archived` 与 `unavailable`
  两类真实来源：前者来自 `mutateProjectTask` 的归档 guard，后者来自工作区服务缺席。
  其余四个词保留在文案表里但不主动产生（未来接上预览链路时可直接用）。
- `useArchiveManagement` 里的 `previewProjectTaskDeletions` / `permanentlyDeleteProjectTask`
  / `resolveRemoteWorkspaceSessionIdForTarget` / `clearBrowserRecentVisitsForTask` 全部不搬。
- 本仓新增 `project-sidebar/remoteHostLabel.ts`：上游该函数住在 `RemoteHostSection.tsx`，
  本仓没有那个文件（B2 裁决去掉了远端连接状态 UI），只摘出这一个纯函数。
- 分组逻辑 `archive-view.ts` 此前已移植但生产代码零消费者；本批接上后成为唯一消费者。
- 设置分区注册：`settingsPageConfig.ts` 的 `dataAndStats` 组，排在 `migration` 之前。
- `SettingsPage.tsx` 已到 legacy ratchet 上限（1725 行基线，当前 1332），
  本批只在已有分支链里加一个 `activeSection === "archives"` 分支，净增约 8 行。

## 4. 验收场景

1. 无归档 → 「暂无已归档会话」；有归档但搜索无命中 → 「没有匹配的归档会话」。
2. 搜索中文/英文标题即时过滤；清除搜索恢复全量。
3. 排序切「创建时间」后，行内时间与排序键同时切换。
4. 项目筛选只显示该项目的归档；「所有项目」恢复全量。
5. 组内「取消归档」→ 该任务从归档列表消失，回到侧栏未归档列表。
6. 组内「永久删除」→ 确认弹窗显示 1 项，确认后结果行计数 +1。
7. 顶部按钮在有筛选时文案为「永久删除筛选结果」，且只删筛选结果。
8. 确认弹窗打开期间新增归档 → 确认后只删打开时冻结的那批。
9. 删除进行中按钮禁用（busy），完成后自动 `refresh()`。
10. 读取失败 → 错误行 + 重试按钮，重试成功后正常渲染。

自动化覆盖：`packages/ui/test/settingsArchives.test.ts`（分组/筛选纯函数 + 接线与文案守护）。
