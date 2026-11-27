// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode:
// - `useZCodeIntl` → `useACodeIntl`；纯逻辑移入 sessionView.ts（含 ACode 两族同名工具的
//   双形状读取，spec §4.1）。
// - `canToggle` / `forceOpen` 按本仓 ToolLayout 的必填/可选形状传入。
//
// spec: packages/ui/specs/session-tool-cards.md
import { BookOpenTextIcon } from "lucide-react";
import type { ReactNode } from "react";
import { ToolDetailSection } from "@/ToolCallBlocks/session/ToolDetailSection.js";
import {
  isSessionToolName,
  parseSessionToolValue,
  readSessionDeliveryStatusKey,
  readSessionListRows,
  readSessionMessageRows,
  readSessionOperationRows,
  readSessionScopePartial,
  readSessionToolId,
  readSessionToolRecord,
  readSessionToolText,
  readSessionWaitStatusKey,
  sessionStatusLabelKey,
  shortSessionToolId,
} from "@/ToolCallBlocks/session/sessionView.js";
import { ToolLayout } from "@/ToolCallBlocks/ToolLayout.js";
import { ToolSnapshotFieldNotice } from "@/ToolCallBlocks/ToolSnapshotFieldNotice.js";
import type { ToolCallBlockRenderContext } from "@/ToolCallBlocks/shared.js";
import { useACodeIntl } from "@/i18n/IntlProvider.js";

export { isSessionToolName } from "@/ToolCallBlocks/session/sessionView.js";

const SESSION_TOOL_ICON = <BookOpenTextIcon className="size-4 shrink-0 text-foreground-subtle" />;

export function SessionToolCallBlock(context: ToolCallBlockRenderContext) {
  const { intl } = useACodeIntl();
  const { toolCall } = context.toolCallNode;
  const name = toolCall.toolName ?? toolCall.kind;
  const t = (key: string, values?: Record<string, string | number>) =>
    intl.formatMessage({ id: `chat.toolCall.session.${key}` }, values);
  const input = readSessionToolRecord(toolCall.input);
  // 已有 output 是当前投影的唯一结果；只有字段缺失才读取旧快照 rawOutput，避免旧成功覆盖新失败。
  const result = parseSessionToolValue(
    toolCall.output === undefined ? readSessionToolRecord(toolCall.raw).rawOutput : toolCall.output,
  );
  const output = readSessionToolRecord(result);
  // 大结果预算会把 JSON 转成保存提示或截断文本；解析失败不是空结果，必须保留原文。
  const resultText = readSessionToolText(result);
  const summary = readSessionToolRecord(output.summary);
  const targetId =
    readSessionToolId(output.session) ??
    readSessionToolId(summary.session) ??
    readSessionToolText(input.sessionId) ??
    readSessionToolId(input.session);
  const target =
    readSessionToolText(summary.title) ?? (targetId ? shortSessionToolId(targetId) : "");
  const sessions = readSessionListRows(output);
  const operations = readSessionOperationRows(output, input);
  const failed = toolCall.status === "failed" || Boolean(context.errorText);
  const aborted = failed || toolCall.status === "denied" || toolCall.status === "stopped";
  const running =
    !aborted &&
    (context.isRunning || toolCall.status === "pending" || toolCall.status === "in_progress");
  const statusText = (value: unknown) => t(sessionStatusLabelKey(value));
  let status: string | undefined;
  if (aborted)
    status = failed ? t("failed") : t(toolCall.status === "denied" ? "rejected" : "stopped");
  else if (running) status = t(toolCall.status === "pending" ? "pending" : `${name}.running`);
  else if (resultText) status = t("textResult");
  else if (name === "SendToSession") status = t(readSessionDeliveryStatusKey(output));
  else if (name === "WaitSessions") status = t(readSessionWaitStatusKey(output));
  let primary: string | undefined = target;
  if (name === "ListSessions")
    primary =
      !aborted && Array.isArray(output.sessions)
        ? t("found", { count: sessions.length })
        : readSessionToolText(input.title);
  if (name === "WaitSessions")
    primary = operations.length ? t("count", { count: operations.length }) : undefined;
  const sections: ReactNode[] = [];
  const add = (key: string, label: string, content: ReactNode, copy?: string) =>
    sections.push(
      <ToolDetailSection key={key} label={label} value={copy}>
        {content}
      </ToolDetailSection>,
    );
  const paragraph = (value: string) => (
    <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{value}</p>
  );
  const joined = (values: (string | undefined)[]) => values.filter(Boolean).join("\n");
  if (name !== "ListSessions" && name !== "WaitSessions" && target)
    add(
      "target",
      t("target"),
      <p title={targetId} className="[overflow-wrap:anywhere]">
        {target}
      </p>,
    );
  if (name === "SendToSession") {
    // fleet 族用 message，session-control 族用 prompt；两族都要能显示消息原文。
    const message = readSessionToolText(input.prompt) ?? readSessionToolText(input.message);
    if (message) add("prompt", t("message"), paragraph(message), message);
  }
  if (aborted) {
    const error = context.errorText || status || t("failed");
    add("error", t("result"), paragraph(error), error);
  } else if (resultText) {
    add("textResult", t("result"), paragraph(resultText), resultText);
  } else if (name === "ListSessions" && Array.isArray(output.sessions)) {
    add(
      "sessions",
      t("sessions"),
      sessions.length ? (
        <ul className="space-y-2">
          {sessions.map((row, index) => (
            <li key={index} className="flex min-w-0 gap-3">
              <span title={row.id} className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                {row.title || t("unknownSession")}
              </span>
              <span className="shrink-0 text-foreground-subtlest">{t(row.statusKey)}</span>
            </li>
          ))}
        </ul>
      ) : (
        paragraph(t("empty"))
      ),
      sessions
        .map((row) => `${row.title || t("unknownSession")} — ${t(row.statusKey)}`)
        .join("\n") || undefined,
    );
    if (readSessionScopePartial(output)) add("scope", t("scope"), paragraph(t("partial")));
  } else if (name === "ReadSession" && output.view === "summary") {
    add("summary", t("result"), paragraph(statusText(summary.status)));
  } else if (
    name === "ReadSession" &&
    output.view === "messages" &&
    Array.isArray(output.messages)
  ) {
    const messages = readSessionMessageRows(output);
    add(
      "messages",
      t("messages"),
      messages.length ? (
        <div className="space-y-3">
          {messages.map((row, index) => (
            <div key={index} className="space-y-1">
              <p className="text-ui-sm text-foreground-subtlest">{t(row.roleKey)}</p>
              {paragraph(row.text)}
            </div>
          ))}
        </div>
      ) : (
        paragraph(t("noMessages"))
      ),
      messages.map((row) => `${t(row.roleKey)}\n${row.text}`).join("\n\n") || undefined,
    );
  } else if (name === "SendToSession" && !running) {
    const result = joined([status, readSessionToolText(output.reason)]);
    add("result", t("result"), paragraph(result), result);
  } else if (name === "WaitSessions" && operations.length) {
    add(
      "operations",
      t("sessions"),
      <ul className="space-y-3">
        {operations.map((row, index) => (
          <li key={index} className="space-y-1">
            <div className="flex min-w-0 gap-3">
              <span className="min-w-0 flex-1 [overflow-wrap:anywhere]" title={row.id}>
                {row.id ? shortSessionToolId(row.id) : t("unknownSession")}
              </span>
              <span className="shrink-0 text-foreground-subtlest">{t(row.statusKey)}</span>
            </div>
            {row.reason ? paragraph(row.reason) : null}
            {row.attention ? paragraph(row.attention) : null}
          </li>
        ))}
      </ul>,
      operations
        .map((row) =>
          joined([
            row.id ? shortSessionToolId(row.id) : t("unknownSession"),
            t(row.statusKey),
            row.reason,
            row.attention,
          ]),
        )
        .join("\n\n"),
    );
    if (!running) add("waitResult", t("result"), paragraph(status ?? t("unknown")));
  } else {
    add("empty", t("result"), paragraph(running ? t("waitingResult") : t("noResult")));
  }
  if (!aborted && readSessionToolText(output.nextCursor))
    add("more", t("result"), paragraph(t("more")));
  const handleLoadFullToolCallFields = context.onLoadFullToolCallFields;
  return (
    <ToolLayout
      toolId={toolCall.toolId}
      icon={SESSION_TOOL_ICON}
      showIcon={context.showIcon !== false}
      canToggle={context.canToggle ?? true}
      forceOpen={context.forceOpen ?? false}
      kindLabel={t(name)}
      primaryText={primary}
      statusLabel={status}
      showStatusLabel={Boolean(status)}
      showFailureStatus={failed}
      statusTooltip={failed ? context.errorText : undefined}
      isRunning={running}
      title={targetId ?? (typeof primary === "string" ? primary : undefined)}
      disableSummaryContentAnimation={context.disableSummaryContentAnimation}
      renderContent={() => (
        <>
          <div
            data-session-details
            className="min-w-0 space-y-3 rounded-xl border border-border bg-surface/40 p-3"
          >
            {sections}
          </div>
          <ToolSnapshotFieldNotice
            refs={toolCall.snapshotRefs ?? []}
            onLoadFullToolCallFields={
              handleLoadFullToolCallFields
                ? () => handleLoadFullToolCallFields(toolCall.toolId)
                : undefined
            }
          />
        </>
      )}
    />
  );
}
