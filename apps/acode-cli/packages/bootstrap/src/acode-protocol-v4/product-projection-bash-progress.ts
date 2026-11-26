import {
  executionOutputPreviewSchema,
  type ConversationDelta,
  type ToolCallRow,
} from "@acode/shared/acode-protocol-v4";
import {
  SessionEventType,
  type SessionEvent,
  type ToolCallProgressPayload,
  type ToolCallStartedPayload,
} from "@acode/contracts";

/** 进度只能更新已运行的 Bash，不创建行、不把终态或后台任务复活。 */
export function projectToolActivity(
  event: SessionEvent,
  row: ToolCallRow | undefined,
): ConversationDelta[] {
  if (!row) return [];
  if (event.type === SessionEventType.ToolCallStarted) {
    const payload = event.payload as ToolCallStartedPayload;
    return [
      {
        op: "row.upserted",
        row: {
          ...row,
          status: "running",
          startedAt: event.timestamp.getTime(),
          ...(payload.display?.kind === "mcp_tool" ? { display: payload.display } : {}),
        },
      },
    ];
  }
  // MCP 进度与 Bash 输出进度是同一事件类型、两条载荷（spec: apps/acode-cli/specs/mcp-tool-progress.md）：
  // 先问 MCP 分支（按行的 display 判定），不是 MCP 行才落回下面的 Bash 分支。
  if (event.type === SessionEventType.ToolCallProgress && isMcpProgressTarget(row)) {
    return projectMcpToolProgress(event, row);
  }
  if (row.toolName !== "Bash" || row.status !== "running" || row.backgrounded) return [];
  const parsed = executionOutputPreviewSchema.safeParse(
    (event.payload as ToolCallProgressPayload).outputPreview,
  );
  if (!parsed.success) return [];
  return [{ op: "row.upserted", row: { ...row, outputPreview: parsed.data } }];
}

/**
 * MCP 行是否该接这次进度事件（与 Bash 分支同一纪律：只接运行中、非后台）。
 * 写成类型谓词，调用方才能安全地读 `row.progress` 之外的行字段。
 */
export function isMcpProgressTarget(row: ToolCallRow | undefined): row is ToolCallRow {
  return (
    row !== undefined &&
    row.kind === "toolCall" &&
    row.status === "running" &&
    !row.backgrounded &&
    row.display?.kind === "mcp_tool"
  );
}

/**
 * MCP `notifications/progress` 折成行上的进度（spec: apps/acode-cli/specs/mcp-tool-progress.md）。
 *
 * 与 Bash 分支同一事件类型、同一行字段（`row.progress`），但载荷不同：Bash 给
 * `outputPreview`，MCP 给 `progress`/`total`/`message`。只有运行中的 MCP 行接：
 * 终态行不再复活，后台行不覆盖（与上面 Bash 分支同一条纪律）。
 */
export function projectMcpToolProgress(
  event: SessionEvent,
  row: ToolCallRow | undefined,
): ConversationDelta[] {
  if (event.type !== SessionEventType.ToolCallProgress) return [];
  if (!isMcpProgressTarget(row)) return [];
  const payload = event.payload as ToolCallProgressPayload;
  if (payload.progress === undefined) return [];
  // total 缺失或非正数时不填 fraction：UI 画不确定态，写 0 会显示成「0%」。
  const fraction =
    payload.total !== undefined && payload.total > 0
      ? Math.min(1, Math.max(0, payload.progress / payload.total))
      : undefined;
  return [
    {
      op: "row.upserted",
      row: {
        ...row,
        progress: {
          ...(fraction !== undefined ? { fraction } : {}),
          ...(payload.total !== undefined ? { total: payload.total } : {}),
          ...(payload.message !== undefined ? { message: payload.message.slice(0, 200) } : {}),
          updatedAt: event.timestamp.getTime(),
        },
      },
    },
  ];
}

/** 统一在投影事务中清掉预览，涵盖 result/error、Stop、转后台与轮次收口。 */
export function clearSettledOutputPreviews(deltas: ConversationDelta[]): ConversationDelta[] {
  return deltas.map((delta) => {
    if (
      (delta.op !== "row.upserted" && delta.op !== "row.appended") ||
      delta.row.kind !== "toolCall" ||
      !delta.row.outputPreview ||
      (delta.row.status === "running" && !delta.row.backgrounded)
    )
      return delta;
    const { outputPreview: _preview, ...row } = delta.row;
    return { ...delta, row };
  });
}
