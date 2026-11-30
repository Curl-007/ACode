// permission 交互渲染分支（从 V4InteractionDialogs.tsx 拆出，400 行治理）。
// 「允许并切换 guarded/yolo」与 grant 重试语义为上游 v4 A6b 移植
//（apps/acode-cli/specs/guarded-collaboration-mode-port.md）。
import type { ACodePermissionOption, ACodeProvider } from "@acode/shared";
import {
  committedPermissionGrantMode,
  permissionGrantMode,
  type PendingInteraction,
  type PermissionRequestPayload,
} from "@acode/shared/acode-protocol-v4";
import { PermissionDialog } from "@/PermissionDialog.js";
import { useACodeIntl } from "@/i18n/IntlProvider.js";
import { pendingPermissionToLegacyRequest } from "@/v4/pendingInteractionAdapter.js";

export interface PermissionResponseState {
  interactionId: string;
  pending: boolean;
  failed: boolean;
  /** grant 已提交后的重试（上游 v4 A6b）：只有原模式可继续发布，UI 显示已提交的模式。 */
  committedMode?: "guarded" | "yolo";
}

/** grant 模式 mismatch 的失败 ACK 携带已提交模式（上游 v4 A6b）：重试只完成原授权。 */
export function grantCommittedMode(
  optionId: string | undefined,
  ack: { status: string; reasonCode?: string },
): "guarded" | "yolo" | undefined {
  return permissionGrantMode(optionId) && ack.status === "failed"
    ? committedPermissionGrantMode(ack.reasonCode)
    : undefined;
}

/** permission 交互渲染分支（从 V4InteractionDialogs 拆出，400 行治理；上游 v4 A6b 切换面）。 */
export function PermissionInteractionDialog({
  pending,
  sessionId,
  currentMode,
  workspacePath,
  provider,
  permissionResponse,
  permissionResponseFlight,
  setPermissionResponse,
  resolveInteraction,
}: {
  pending: PendingInteraction & { payload: PermissionRequestPayload };
  sessionId: string;
  currentMode: string | undefined;
  workspacePath: string;
  provider?: ACodeProvider;
  permissionResponse: PermissionResponseState | null;
  permissionResponseFlight: { current: string | null };
  setPermissionResponse: (state: PermissionResponseState | null) => void;
  resolveInteraction: (
    interactionId: string,
    answer: { optionId?: string; freeText?: string; content?: Record<string, unknown> },
  ) => Promise<{ accepted: boolean; committedMode?: "guarded" | "yolo" }>;
}) {
  const { intl } = useACodeIntl();
  const request = pendingPermissionToLegacyRequest(sessionId, {
    ...pending,
    payload: pending.payload,
  });
  const response =
    permissionResponse?.interactionId === pending.interactionId ? permissionResponse : null;
  const committedModeLabel = response?.committedMode
    ? intl.formatMessage({ id: `mode.label.glm.${response.committedMode}` })
    : undefined;
  return (
    // 连续 permission 会复用输入框焦点状态，按 interaction 重建。
    <PermissionDialog
      key={pending.interactionId}
      request={request}
      permissionMode={currentMode}
      modeSwitch={pending.payload.modeSwitch}
      committedMode={response?.committedMode}
      workspacePath={workspacePath}
      provider={provider}
      responding={response?.pending}
      responseError={
        response?.failed
          ? committedModeLabel
            ? intl.formatMessage(
                { id: "chat.permission.retryCommittedMode" },
                { mode: committedModeLabel },
              )
            : intl.formatMessage({ id: "chat.permission.responseFailed" })
          : undefined
      }
      onRespond={(
        _requestId,
        option: ACodePermissionOption,
        feedback?: string,
        content?: Record<string, unknown>,
      ) => {
        if (permissionResponseFlight.current === pending.interactionId) return;
        const interactionId = pending.interactionId;
        permissionResponseFlight.current = interactionId;
        setPermissionResponse({
          interactionId,
          pending: true,
          failed: false,
          ...(response?.committedMode ? { committedMode: response.committedMode } : {}),
        });
        void resolveInteraction(interactionId, {
          optionId: option.optionId,
          ...(feedback ? { freeText: feedback } : {}),
          // 确认窗里改的 run 设置（spec workflow-confirmation-settings.md）：只随放行回来。
          ...(content ? { content } : {}),
        }).then((outcome) => {
          if (permissionResponseFlight.current !== interactionId) return;
          permissionResponseFlight.current = null;
          setPermissionResponse({
            interactionId,
            pending: false,
            failed: !outcome.accepted,
            ...(outcome.committedMode ? { committedMode: outcome.committedMode } : {}),
          });
        });
      }}
    />
  );
}

