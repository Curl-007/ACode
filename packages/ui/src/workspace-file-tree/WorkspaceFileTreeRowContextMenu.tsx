// 从 WorkspaceFileTreeRowView 拆出（400 行门禁）：行上下文菜单整体搬到这里，
// 行为与拆分前逐字一致；新增项「保存副本」（saveFileCopy.ts / WorkspaceFileTreeSaveCopyItem）。
import type { ReactNode } from "react";
import type { EditorInfo, OpenInEditorRemoteTarget } from "@acode/shared";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "@/components/ui/context-menu.js";
import type { WorkspaceFileTreeContextMenuLabels } from "@/workspace-file-tree/types.js";
import { WorkspaceFileTreeSaveCopyItem } from "@/workspace-file-tree/WorkspaceFileTreeSaveCopyItem.js";

export interface WorkspaceFileTreeRowContextMenuProps {
  children: ReactNode;
  labels: WorkspaceFileTreeContextMenuLabels;
  canOpenPrimary: boolean;
  canOpenInBrowser: boolean;
  canRevealInFileManager: boolean;
  installedEditors: EditorInfo[];
  openWithDisabled: boolean;
  onOpenPrimary(): void;
  onOpenInEditor(editor: EditorInfo): void;
  onOpenInBrowser(): void;
  onRevealInFileManager(): void;
  onCopyAbsolutePath(): void;
  onCopyRelativePath(): void;
  onAddToChat(): void;
  /** 「保存副本」目标；目录/已删除文件为 null（不渲染该项）。 */
  saveCopy: {
    path: string;
    workspacePath: string;
    workspaceIdentity?: string;
    remoteTarget?: OpenInEditorRemoteTarget;
  } | null;
}

export function WorkspaceFileTreeRowContextMenu(props: WorkspaceFileTreeRowContextMenuProps) {
  const { labels } = props;
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{props.children}</ContextMenuTrigger>
      <ContextMenuContent className="w-52">
        <ContextMenuItem disabled={!props.canOpenPrimary} onSelect={() => props.onOpenPrimary()}>
          {/* 修复：第一项之前复用了默认外部应用文案，Finder/Explorer 置顶后会显示成“在 Finder 中打开”。
              这里改为复用行主动作：文件打开预览，目录走当前行的展开/收起逻辑。 */}
          {labels.open}
        </ContextMenuItem>
        <ContextMenuSub>
          <ContextMenuSubTrigger disabled={props.openWithDisabled}>
            {labels.openWith}
          </ContextMenuSubTrigger>
          <ContextMenuSubContent className="w-44">
            {props.installedEditors.map((editor) => (
              <ContextMenuItem key={editor.id} onSelect={() => props.onOpenInEditor(editor)}>
                {editor.name}
              </ContextMenuItem>
            ))}
          </ContextMenuSubContent>
        </ContextMenuSub>
        {props.canOpenInBrowser ? (
          <ContextMenuItem onSelect={() => props.onOpenInBrowser()}>{labels.openInBrowser}</ContextMenuItem>
        ) : null}
        <ContextMenuSeparator />
        <ContextMenuItem
          disabled={!props.canRevealInFileManager}
          onSelect={() => props.onRevealInFileManager()}
        >
          {labels.reveal}
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => props.onCopyAbsolutePath()}>
          {labels.copyAbsolutePath}
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => props.onCopyRelativePath()}>
          {labels.copyRelativePath}
        </ContextMenuItem>
        {props.saveCopy ? (
          <WorkspaceFileTreeSaveCopyItem
            path={props.saveCopy.path}
            workspacePath={props.saveCopy.workspacePath}
            workspaceIdentity={props.saveCopy.workspaceIdentity}
            remoteTarget={props.saveCopy.remoteTarget}
            label={labels.saveCopy}
          />
        ) : null}
        <ContextMenuSeparator />
        <ContextMenuItem onSelect={() => props.onAddToChat()}>{labels.addToChat}</ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}
