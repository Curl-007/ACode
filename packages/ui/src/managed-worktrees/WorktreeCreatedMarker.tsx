// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename. Spec: apps/acode-cli/specs/managed-worktree-port.md.
// 会话历史中的「已创建 worktree」：由 CLI 写入历史，桌面、手机与重启后看到的是同一项；
// 默认收起，可展开查看 git 与拷贝输出。
import { TID_WORKTREE_CREATED_MARKER } from "@acode/shared";
import { useACodeIntl } from "@/i18n/IntlProvider.js";
import { WorktreeOutputBlock } from "./WorktreeOutputBlock.js";

export function WorktreeCreatedMarker({
  rowId,
  output,
}: {
  rowId: string | number;
  output: string;
}) {
  const { intl } = useACodeIntl();
  return (
    <div data-row-id={rowId} className="py-1">
      <WorktreeOutputBlock
        testId={TID_WORKTREE_CREATED_MARKER}
        title={intl.formatMessage({ id: "git.managedWorktree.created.title" })}
        status="done"
        output={output}
      />
    </div>
  );
}