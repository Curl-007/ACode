// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: 从上游 session.tsx 抽出纯函数（无 React、无别名依赖）便于 node:test 直测，
// 并补齐 ACode 两族同名工具的双形状读取（spec §4.1）。
//
// spec: packages/ui/specs/session-tool-cards.md

/** 本卡认领的工具名；fleet 族其余工具仍走兜底卡（spec §5）。 */
export const SESSION_TOOL_NAMES = [
  "ListSessions",
  "ReadSession",
  "SendToSession",
  "WaitSessions",
] as const;

export function isSessionToolName(name: string): boolean {
  return (SESSION_TOOL_NAMES as readonly string[]).includes(name);
}

/** 工具输出可能是字符串化 JSON；解析失败原样返回，不能当空结果。 */
export function parseSessionToolValue(value: unknown): unknown {
  if (typeof value === "string") {
    try {
      return JSON.parse(value);
    } catch {
      return value;
    }
  }
  return value;
}

export function readSessionToolRecord(value: unknown): Record<string, unknown> {
  const parsed = parseSessionToolValue(value);
  return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : {};
}

export function readSessionToolText(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

export function readSessionToolRows(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.map(readSessionToolRecord) : [];
}

/**
 * 会话 id 双形状：session-control 用 `session.sessionId`，fleet 用 `session_id`/`sessionId`。
 * 两族同名工具（ListSessions / SendToSession）都可能产出其中任一形状。
 */
export function readSessionToolId(value: unknown): string | undefined {
  const record = readSessionToolRecord(value);
  return (
    readSessionToolText(readSessionToolRecord(record.session).sessionId) ??
    readSessionToolText(readSessionToolRecord(record.session).session_id) ??
    readSessionToolText(record.sessionId) ??
    readSessionToolText(record.session_id)
  );
}

/** 长 id 只留头尾，避免撑破摘要行；短 id 原样。 */
export function shortSessionToolId(value: string): string {
  return value.length > 20 ? `${value.slice(0, 12)}…${value.slice(-6)}` : value;
}

/** 状态词键：只映射已知值，未知一律 unknown（不把原始枚举漏给用户）。 */
export function sessionStatusLabelKey(value: unknown): string {
  const status = readSessionToolText(value) ?? "";
  const known: Record<string, string> = {
    unknown: "unknown",
    idle: "idle",
    running: "running",
    needs_attention: "attention",
    accepted: "accepted",
    queued: "queued",
    completed: "completed",
    interrupted: "stopped",
    failed: "failed",
  };
  return known[status] ?? "unknown";
}

export interface SessionListRowView {
  id?: string;
  title: string;
  statusKey: string;
}

/**
 * `ListSessions` 行双形状：session-control 的 `{session, title, status}` 与
 * fleet 的 `{session_id, title, name, status}`。
 */
export function readSessionListRows(output: unknown): SessionListRowView[] {
  return readSessionToolRows(readSessionToolRecord(output).sessions).map((row) => {
    const id = readSessionToolId(row);
    const title =
      readSessionToolText(row.title) ??
      readSessionToolText(row.name) ??
      (id ? shortSessionToolId(id) : undefined);
    return {
      ...(id ? { id } : {}),
      title: title ?? "",
      statusKey: sessionStatusLabelKey(row.status),
    };
  });
}

/**
 * `SendToSession` 回执双形状：session-control 的 `admission` + `delivery`，
 * fleet 的 `outcome` + `delivery`（无 admission）。
 */
export function readSessionDeliveryStatusKey(output: unknown): string {
  const record = readSessionToolRecord(output);
  const admission =
    readSessionToolText(record.admission) ??
    (readSessionToolText(record.outcome) === "sent"
      ? "accepted"
      : readSessionToolText(record.outcome) === "rejected"
        ? "rejected"
        : undefined);
  if (admission === "rejected") return "rejected";
  if (admission === "accepted")
    return readSessionToolText(record.delivery) === "queued" ? "queued" : "accepted";
  return "unknown";
}

/** `WaitSessions` 终态词。 */
export function readSessionWaitStatusKey(output: unknown): string {
  const status = readSessionToolText(readSessionToolRecord(output).status) ?? "";
  const known: Record<string, string> = {
    completed: "waitEnded",
    timed_out: "timedOut",
    cancelled: "cancelled",
    unknown: "unknown",
  };
  return known[status] ?? "unknown";
}

export interface SessionOperationRowView {
  id?: string;
  statusKey: string;
  reason?: string;
  attention?: string;
}

/**
 * `WaitSessions` 操作列表：有回执时按回执，否则用输入里的待等待操作（状态记为 pending，
 * 表示还没结果——不能推断成 completed）。
 */
export function readSessionOperationRows(
  output: unknown,
  input: unknown,
): SessionOperationRowView[] {
  const operations = readSessionToolRows(readSessionToolRecord(output).operations);
  if (operations.length) {
    return operations.map((row) => {
      const operation = readSessionToolRecord(row.operation);
      const id = readSessionToolId(operation);
      return {
        ...(id ? { id } : {}),
        statusKey: sessionStatusLabelKey(row.status),
        ...(readSessionToolText(row.reason) ? { reason: readSessionToolText(row.reason) } : {}),
        ...(readSessionToolText(readSessionToolRecord(row.attention).message)
          ? { attention: readSessionToolText(readSessionToolRecord(row.attention).message) }
          : {}),
      };
    });
  }
  return readSessionToolRows(readSessionToolRecord(input).operations).map((row) => {
    const id = readSessionToolId(row);
    return { ...(id ? { id } : {}), statusKey: "pending" };
  });
}

export interface SessionMessageRowView {
  roleKey: string;
  text: string;
}

/** `ReadSession` messages 视图：只收有 text 的行，角色折叠成 4 个已知值 + message 兜底。 */
export function readSessionMessageRows(output: unknown): SessionMessageRowView[] {
  const roles = new Set(["user", "assistant", "system", "tool"]);
  return readSessionToolRows(readSessionToolRecord(output).messages)
    .filter((row) => typeof row.text === "string")
    .map((row) => {
      const role = readSessionToolText(row.role) ?? "";
      return {
        roleKey: roles.has(role) ? `role.${role}` : "message",
        text: row.text as string,
      };
    });
}

/** 搜索结果覆盖不足：有不可用来源，或 scope 列表为空。 */
export function readSessionScopePartial(output: unknown): boolean {
  const scope = readSessionToolRecord(readSessionToolRecord(output).searchScope);
  const unavailable = readSessionToolRows(scope.unavailableSources).length > 0;
  const emptyScopes = Array.isArray(scope.scopes) && scope.scopes.length === 0;
  return unavailable || emptyScopes;
}
