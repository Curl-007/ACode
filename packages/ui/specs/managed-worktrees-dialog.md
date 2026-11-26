# 项目菜单「受管 worktree」管理弹窗

> 状态：**已落地（2026-11-26）**
> 上游参照：zai-org/ZCode v4.0.0（`a4b44451`，Apache-2.0）
> `ui/src/project-sidebar/ManagedWorktreesDialog.tsx`(601)
> 关联：`docs/upstream-v4-feature-parity-2026-11-23.md` §9.1「受管 worktree 管理弹窗」；
> 服务契约 `apps/acode-cli/specs/managed-worktree-port.md`

## 1. 产品规则

- 项目行菜单（右键/省略号）在**本机项目**上新增「受管 worktree」入口；点开弹窗列出该项目
  源仓库下所有受管 worktree，按 `sourceRoot` 分组。
- 入口条件：本地桌面（`isDesktop`）、Host 提供 `managedWorktreeService`、项目 `hostId === "local"`。
  远端项目与手机远控不显示——worktree 由本机 Host 独占管理。
- 是否 Git 仓库**不**作为入口条件：交给弹窗空态表达（「还没有 worktree」）。
- 每行展示：`<仓库名> · <bucket>`、分支名（detached 时显示短 SHA）、完整路径、
  使用该 worktree 的任务、`缺失`/`有改动` 徽标、逐行错误。
- 行内动作：打开任务（1 个直接按钮，多个下拉）、复制路径、在文件管理器显示、
  在编辑器打开、删除；`state === "missing"` 的行改为「清理记录」（prune）。
- 读取、删除、清理完成后都向 Host **重新读取**列表，UI 侧不推算结果。
- 删除必须经确认弹窗，列出「删除目录 / 丢弃 ignored 文件 / 影响的任务」；
  有改动且无任务使用时额外提示「将丢弃未提交改动」。
- 删除进行中不允许关闭确认框，避免结果回写到已离开的上下文。

## 2. 数据归属与接口

| 数据 | owner | 说明 |
|---|---|---|
| worktree 列表 | `IManagedWorktreeService.listWorktrees({projectId})` | Host 权威事实（git worktree list + 受管布局 + 任务归属） |
| 删除 | `removeWorktree({projectId, path, force?})` | 结构化 `ManagedWorktreeError`，不解析 git 原文 |
| 清理记录 | `pruneWorktrees({projectId, sourceRoot})` | 目录已被手动删除的登记 |
| 服务获取 | `useOptionalBaseWorkspaceServices()?.managedWorktreeService` | 固定读 base services：远端 tab 下 `useServices()` 指向远端 |
| 编辑器偏好 | `readLastSelectedEditorId()` + `sortInstalledEditorsForOpenWith()` | 与顶部编辑器按钮同一偏好 |

### force 的唯一允许条件

`force` 只在 `dirty === true && tasks.length === 0` 时传：即没有任务在用、只是残留目录。
有任务使用时按钮直接禁用（`error.dirty` 文案），Host 仍会二次校验并返回
`worktree-in-use`。

### 与上游的差异

1. 类型名：上游 UI 层叫 `ManagedWorktreeTask`，本仓共享类型是 `ManagedWorktreeTaskRef`。
2. 弹窗从 601 行拆为 4 个文件（400 行门禁）：
   `dialog-view.ts`（纯函数：名称、错误映射、force 条件、禁用原因，可直测）、
   `useManagedWorktreeList.ts`（服务获取 + 读取状态机）、
   `ManagedWorktreeRow.tsx`（行渲染 + 编辑器偏好）、
   `ManagedWorktreesDialog.tsx`（弹窗壳 + 删除/清理动作）。
3. 入口挂在 `ProjectSidebarProjectsBody` 而非上游 `project-sidebar/index.tsx`——
   本仓项目层主体已拆出到该文件。
4. `isWebRemoteControl` 条件去掉：本仓手机远控壳 `isDesktop === false`，`isDesktop` 已足够。
5. 文案键全部复用 B2 已导入的 `git.managedWorktree.dialog.*`（28 条）+ `common.*`，
   本批**不新增** i18n 键。

## 3. 时序

```
打开弹窗
  └─► useManagedWorktreeList.reload()   （sequence ref：只采纳最后一次）
        └─► service.listWorktrees({ projectId })
              └─► groups / loading / error

删除
  └─► 确认弹窗（冻结 target）
        └─► service.removeWorktree({ projectId, path, force? })
              ├─ ok       → logger.info → reload()
              └─ !ok      → describeRemoveError(code, detail) → 行内 role="alert"
        └─ finally: setRemoving(false); setConfirming(null)
```

读取期间保留上一次结果（`groups !== null` 时不显示加载态），避免列表闪空。

## 4. 验收场景

1. 非桌面 / 无服务 / 远端项目 → 菜单里没有「受管 worktree」。
2. 空列表 → 弹窗显示「还没有 worktree」，不是错误。
3. 有改动且有任务 → 删除按钮 `aria-disabled`，提示「有未提交改动」。
4. 有改动且无任务 → 删除可点，确认框出现「将丢弃未提交改动」。
5. `missing` 行 → 只有「清理记录」，点击后重新读取列表。
6. 删除被 Host 拒绝 → 该行显示对应文案 + 结构化 detail，其他行不受影响。
7. 读取失败 → 错误块 + 重试按钮，不显示空态。
