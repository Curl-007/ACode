// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: 上游是「句子里的值即控件」的两行布局；ACode 复用「配置」弹层已有的两个字段
// 组件（WorkflowRunSettingsModelField / BoundField）放进一个带标题的小节，天花板取代默认并发。
//
// 确认窗里的两项 run 设置（spec: apps/acode-cli/specs/workflow-confirmation-settings.md）。
// 草稿住在这里，改动经 onContentChange 事件式地交给 PermissionDialog（它在 Allow 时把它放进
// 应答的 content）；换请求靠父组件按 requestId 重挂，不靠 effect 追。唯一的 effect 是「所选模型
// 不可用」：它取决于异步读回的模型清单，不是用户的一次操作，只能在清单到达后回报给父组件。

import { useEffect, useState } from "react";
import { useACodeIntl } from "@/i18n/IntlProvider.js";
import type { WorkflowAdjustableSettings } from "@/ToolCallBlocks/renderers/createWorkflowInput.js";
import {
  WorkflowRunSettingsBoundField,
  WorkflowRunSettingsModelField,
} from "./WorkflowRunSettingsFields.js";
import { useWorkflowSettingsModelChoices } from "./useWorkflowSettingsModelChoices.js";
import {
  initialWorkflowAskSettingsDraft,
  workflowAskSettingsChangedLines,
  workflowAskSettingsContent,
  type WorkflowAskSettingsContent,
} from "./workflowAskSettings.js";
import type { WorkflowRunSettingsDraft } from "./workflowRunSettings.js";

export function WorkflowAskSettingsSection({
  adjustable,
  disabled = false,
  input,
  onBlockedChange,
  onContentChange,
  workspacePath,
}: {
  adjustable: WorkflowAdjustableSettings;
  disabled?: boolean;
  /** 确认窗的工具入参（CLI resolveInput 归一化过的那一份）。 */
  input: unknown;
  /** 所选模型读好清单后仍不可用：Allow 要等用户换一个（与弹层 Apply 同一条规则）。 */
  onBlockedChange?: (blocked: boolean) => void;
  onContentChange?: (content: WorkflowAskSettingsContent | undefined) => void;
  /** 会话模型清单的作用域（PermissionDialog 给）。 */
  workspacePath: string;
}) {
  const { intl } = useACodeIntl();
  const ceiling = adjustable.concurrencyCeiling;
  // 起点在挂载那一刻定下：父组件按 requestId 重挂，同一个请求的入参不会变。
  const [initial] = useState(() => initialWorkflowAskSettingsDraft(input, ceiling));
  const [draft, setDraft] = useState<WorkflowRunSettingsDraft>(initial);
  const update = (next: WorkflowRunSettingsDraft) => {
    setDraft(next);
    onContentChange?.(workflowAskSettingsContent(initial, next, ceiling));
  };
  const changed = workflowAskSettingsChangedLines(initial, draft, ceiling);

  const choices = useWorkflowSettingsModelChoices({ workspacePath });
  const face = choices.describe(draft.model);
  const blocked =
    adjustable.subagentModel && !choices.loading && !choices.noCatalog && face.unavailable;
  useEffect(() => {
    onBlockedChange?.(blocked);
  }, [blocked, onBlockedChange]);

  const title = intl.formatMessage({ id: "chat.permission.workflow.settings.title" });

  return (
    <div
      className="space-y-2 rounded-lg border border-border bg-surface px-2.5 py-2"
      data-testid="workflow-permission-settings"
    >
      <div className="flex min-w-0 items-baseline justify-between gap-2">
        <p className="min-w-0 text-ui-sm font-medium text-foreground-subtle">{title}</p>
        {changed.model || changed.bound ? (
          <button
            type="button"
            className="shrink-0 rounded-md text-ui-xs text-foreground-subtlest transition-colors hover:text-foreground-subtle"
            data-testid="workflow-permission-settings-reset"
            onClick={() => update(initial)}
          >
            {intl.formatMessage({ id: "chat.permission.workflow.settings.reset" })}
          </button>
        ) : null}
      </div>
      <WorkflowRunSettingsModelField
        disabled={disabled || choices.loading}
        groups={choices.groups}
        leadingItem={choices.sessionModelItem}
        noCatalog={!adjustable.subagentModel || choices.noCatalog}
        onLevelChange={(level) => {
          if (draft.model.kind !== "model" || level === draft.model.level) return;
          update({ ...draft, model: { ...draft.model, level } });
        }}
        onValueChange={(value) => update({ ...draft, model: choices.pick(value, draft.model) })}
        thoughtOption={face.thoughtOption}
        triggerLabel={face.triggerLabel}
        value={face.value}
        {...(adjustable.subagentModel && draft.model.kind === "session"
          ? { badge: { text: choices.sessionBadge, tone: "subtle" as const } }
          : adjustable.subagentModel && face.unavailable
            ? {
                badge: {
                  text: intl.formatMessage({
                    id: "chat.toolCall.workflow.run.settings.model.unavailable",
                  }),
                  tone: "warning" as const,
                },
              }
            : {})}
      />
      <WorkflowRunSettingsBoundField
        bound={draft.bound}
        ceiling={ceiling}
        disabled={disabled}
        onChange={(bound) => update({ ...draft, bound })}
      />
    </div>
  );
}
