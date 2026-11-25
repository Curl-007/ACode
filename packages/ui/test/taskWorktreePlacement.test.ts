// B2-c 会话 worktree 位置测试（spec: apps/acode-cli/specs/managed-worktree-port.md）。
// 覆盖：元数据字段进任务元数据契约、cwd 缺省回退、worktree 可用性只由确定"不存在"触发只读。
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "..", "..", "..");

test("任务元数据契约带 worktreeRoot 与 cwd（会话头部与 worktree 位置同一数据源）", () => {
  const source = readFileSync(
    join(repoRoot, "packages/shared/src/acode-task-types-core.ts"),
    "utf8",
  );
  assert.match(source, /worktreeRoot\?: string;/);
  assert.match(source, /cwd\?: string;/);
});

test("hook 只在本地会话读元数据，远程会话不读", () => {
  const source = readFileSync(
    join(repoRoot, "packages/ui/src/managed-worktrees/useTaskWorktreePlacement.ts"),
    "utf8",
  );
  // 本地判定：没有 workspaceIdentity 也没有 remoteSessionId。
  assert.match(source, /const local = !workspaceIdentity\?\.trim\(\) && !remoteSessionId;/);
  // 元数据缺失时 cwd 回退 workspacePath。
  assert.match(source, /cwd: meta\?\.cwd \?\? workspacePath/);
  // 只有确定"不存在"才判只读。
  assert.match(source, /worktreeAvailable: !worktreeRoot \|\| unavailableRoot !== worktreeRoot/);
  // 删除 worktree 后靠 state:projects 广播重查，不轮询。
  assert.match(source, /event\.channel === "state:projects"/);
  assert.doesNotMatch(source, /setInterval/);
});

test("hook 由 managed-worktrees 公开面导出", () => {
  const source = readFileSync(join(repoRoot, "packages/ui/src/managed-worktrees/index.ts"), "utf8");
  assert.match(source, /useTaskWorktreePlacement/);
  assert.match(source, /TaskWorktreePlacement/);
});
