// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: 上游 file-menu 的「保存副本」挂在该文件的编辑器菜单；ACode 挂在文件树行
// 上下文菜单（ACode 的编辑器菜单只有 open-with 族）。读取纪律见 saveFileCopy.ts：经所属
// workspace 的 Host 读字节（远端不把路径交给本机应用），读前读后 stat 核对，50 MiB 上限；
// 保存走 IPlatformService.saveFile，Web 无该端口时回退 Blob 下载。
import { useCallback, useState } from "react";
import type { OpenInEditorRemoteTarget } from "@acode/shared";
import { ContextMenuItem } from "@/components/ui/context-menu.js";
import { toast } from "@/components/ui/toast.js";
import { useOptionalPlatform } from "@/hooks/usePlatform.js";
import { useWorkspaceServices } from "@/hooks/useWorkspaceServices.js";
import { useACodeIntl } from "@/i18n/IntlProvider.js";
import { getPathLeaf } from "@/lib/path.js";
import { logger } from "@/logger.js";
import { readFileBytesForCopy } from "@/workspace-file-tree/saveFileCopy.js";

const REASON_MESSAGE_ID: Record<"not-a-file" | "too-large" | "changed", string> = {
  "not-a-file": "workspaceFileTree.saveCopyNotAFile",
  "too-large": "workspaceFileTree.saveCopyTooLarge",
  changed: "workspaceFileTree.saveCopyChanged",
};

export function WorkspaceFileTreeSaveCopyItem({
  path,
  workspacePath,
  workspaceIdentity,
  remoteTarget,
  label,
}: {
  path: string;
  workspacePath: string;
  workspaceIdentity?: string;
  remoteTarget?: OpenInEditorRemoteTarget;
  label: string;
}) {
  // 远端 workspace 读字节必须走该 workspace 的 Host 服务；本机走 base。
  const services = useWorkspaceServices(workspacePath, null, workspaceIdentity, remoteTarget);
  const platform = useOptionalPlatform();
  const { intl } = useACodeIntl();
  const [busy, setBusy] = useState(false);
  const save = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await readFileBytesForCopy(services.fileService, path);
      if (!result.ok) {
        toast(intl.formatMessage({ id: REASON_MESSAGE_ID[result.reason] }));
        return;
      }
      const suggestedName = getPathLeaf(path) || "file";
      if (platform?.saveFile) {
        const saved = await platform.saveFile({
          data: result.bytes.slice().buffer as ArrayBuffer,
          suggestedName,
        });
        if (saved.canceled) return;
        if (!saved.success || !saved.path) throw new Error(saved.error || "save_failed");
        toast(intl.formatMessage({ id: "workspaceFileTree.saveCopyDone" }, { path: saved.path }));
        return;
      }
      // Web 无平台保存端口：同源 Blob 下载，文件名用原文件名。
      const url = URL.createObjectURL(new Blob([result.bytes as BlobPart]));
      const link = document.createElement("a");
      link.href = url;
      link.download = suggestedName;
      link.click();
      // 立即 revoke 会让部分浏览器取消下载；下一轮宏任务再回收。
      setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch (error) {
      logger.warn("[file-tree] 保存副本失败", { path, error });
      toast(intl.formatMessage({ id: "workspaceFileTree.saveCopyFailed" }));
    } finally {
      setBusy(false);
    }
  }, [busy, services.fileService, platform, intl, path]);
  return (
    <ContextMenuItem disabled={busy} onSelect={() => void save()} data-testid="workspace-file-save-copy">
      {label}
    </ContextMenuItem>
  );
}
