// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: 品牌改名（zcode→acode）、schema 导入路径；实现与注释保留。
//
// spec: apps/acode-cli/specs/mcp-tool-progress.md
import type { ToolProgress } from "@acode/shared/acode-protocol-v4";
import { toolProgressSchema } from "@acode/shared/acode-protocol-v4";

export const TID_TOOL_CALL_PROGRESS = "tool-call-progress";

/** 从行上读出运行中进度（`ToolCallRow.progress`）。schema 不通过时当作没有，不抛。 */
export function readToolCallProgress(raw: unknown): ToolProgress | null {
  if (typeof raw !== "object" || raw === null) return null;
  const parsed = toolProgressSchema.safeParse((raw as { progress?: unknown }).progress);
  return parsed.success ? parsed.data : null;
}

/**
 * 工具摘要行里的细进度条：有 fraction 用 determinate，否则 indeterminate 扫光；
 * message 跟在后面。颜色只用 brand / surface token，遵守 DESIGN.md。
 */
export function ToolCallProgressIndicator({ progress }: { progress: ToolProgress }) {
  const fraction = progress.fraction;
  return (
    <span
      className="inline-flex min-w-0 items-center gap-2"
      data-testid={TID_TOOL_CALL_PROGRESS}
      {...(fraction !== undefined ? { "data-fraction": fraction.toFixed(3) } : {})}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={1}
      {...(fraction !== undefined ? { "aria-valuenow": fraction } : {})}
    >
      <span className="text-foreground-subtlest">·</span>
      <span className="relative inline-block h-1 w-16 shrink-0 overflow-hidden rounded-full bg-surface-hover">
        {fraction !== undefined ? (
          <span
            className="absolute inset-y-0 left-0 rounded-full bg-brand transition-[width] duration-200"
            style={{ width: `${Math.round(fraction * 100)}%` }}
          />
        ) : (
          <span className="tool-call-progress-indeterminate absolute inset-y-0 w-1/3 rounded-full bg-brand" />
        )}
      </span>
      {progress.message ? (
        <span className="min-w-0 truncate text-ui-sm text-foreground-subtle">
          {progress.message}
        </span>
      ) : null}
    </span>
  );
}
