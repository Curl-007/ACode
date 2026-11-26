# 文件树「保存副本」（移植自上游 file-menu）

> 来源：zai-org/ZCode v4.0.0 `ui/src/file-menu`（`FileSaveAsMenuItem.tsx` + `useFileApplications.ts`，
> Apache-2.0，Copyright 2026 Z.AI Co., Ltd）。ACode 的菜单挂点在文件树行上下文菜单
> （上游挂在该文件的编辑器菜单；ACode 的编辑器菜单只有 open-with 族）。
> 对应模块级审计：`docs/upstream-v4-feature-parity-2026-11-23.md` §6/§7 第 2 项。

## 产品规则

- 入口：文件树行的上下文菜单「保存副本…」，只在**普通文件**上出现（目录、Git deleted 虚拟行不出现）。
- 语义：把该文件的原始字节另存到用户在本机选择的路径；不修改源文件、不改 workspace 状态。
- 上限 50 MiB（`MAX_FILE_COPY_BYTES`）；超限提示并不发保存对话框。
- 读取期间源文件被改写（尺寸或修改时间变化）→ 放弃并提示重试，不落一份可能撕裂的副本。
- 保存对话框取消是正常结果（静默返回，不报错）。
- 远端工作区：字节经该 workspace 的 Host `fileService.readFileRange` 读取，**不把远端路径交给
  本机应用**；保存对话框仍在本机（与上游同一红线）。

## 数据归属与接口

| 数据 | owner | 说明 |
|---|---|---|
| 文件字节 | 行所属 workspace 的 `IFileService`（`stat` + `readFileRange`） | 通过 `useWorkspaceServices(workspacePath, null, workspaceIdentity, remoteTarget)` 解析（远端走该 Host，本机走 base） |
| 保存落点 | `IPlatformService.saveFile` | Web 无该端口时回退同源 Blob 下载（`<a download>`） |
| 读取纪律 | `workspace-file-tree/saveFileCopy.ts` 的 `readFileBytesForCopy` | 纯函数式、无 React 依赖，可直接单测 |

读取顺序：

```
stat(path) ──► type != file → not-a-file（不读）
            └► size > 50MiB → too-large（不读）
readFileRange(offset, min(1MiB, size-offset)) …   ← 有 size 按 size 推进；无 size 读到短块为止
stat(path) ──► size/mtime 与读前不一致 → changed
            └► 一致 → 组装 Uint8Array → saveFile
```

缺失字段的行为：远端旧实现可能不返回 `size`/`mtimeMs`。缺失时跳过对应比较，但真实字节计数仍受
50 MiB 上限约束（读到超限立即放弃，不会无限读）。

## UI 结构

- `WorkspaceFileTreeRowContextMenu.tsx`：从 `WorkspaceFileTreeRowView.tsx` 整体拆出的行上下文菜单
  （400 行门禁；行为与拆分前逐字一致），新增「保存副本」项。
- `WorkspaceFileTreeSaveCopyItem.tsx`：菜单项 + 读取/保存编排 + 忙态与 toast。
- i18n：`workspaceFileTree.saveCopy` / `saveCopyDone` / `saveCopyFailed` / `saveCopyNotAFile` /
  `saveCopyTooLarge` / `saveCopyChanged`（zh-CN + en-US）。

## 验收场景

1. 普通文件 → 菜单出现「保存副本…」；目录与 deleted 行 → 不出现。
2. 读取按 1 MiB 分块且块偏移连续，拼装后逐字节等于源文件（`test/workspaceFileSaveCopy.test.ts`）。
3. `size > 50 MiB` → `too-large`，零次 `readFileRange`。
4. 读前读后尺寸或 mtime 不一致 → `changed`。
5. `size`/`mtimeMs` 缺失 → 读到短块为止，超限仍拒绝。
6. 目标不是文件 → `not-a-file`，零次读取。
7. 取消保存对话框 → 无提示、无错误。
