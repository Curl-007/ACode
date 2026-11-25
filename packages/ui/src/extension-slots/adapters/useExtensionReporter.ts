// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；B1-b 只带当前窗格（ACode 单窗格对话 + 草稿），
// 多分屏报告随窗格扩展补（spec: extension-host-port.md §10）。
import { useEffect } from "react";
import { useACodeIntl } from "@/i18n/IntlProvider.js";
import { useExtensionsService } from "@/extension-slots/adapters/useExtensionSlots.js";
import { useACodeSessionStore } from "@/store/acodeSessionStore.js";
import { logger } from "@/logger.js";

/**
 * Renderer → Window Host 的两份报告（能力 env.* / workbench 的数据源）：
 * - env：界面语言（只在 Renderer）。语言变化时报告一次；挂载时先报当前值。
 * - workbench：屏幕上的会话。ACode 单窗格：当前任务（或草稿）+ 焦点，变化时整份报告。
 * 没有扩展门面（Web/手机远控）时不报告。
 */
export function useExtensionReporter(workspacePath: string, workspaceIdentity?: string): void {
  const service = useExtensionsService();
  const { locale } = useACodeIntl();
  const activeTaskId = useACodeSessionStore(
    (state) => state.getWorkspaceState(workspacePath, workspaceIdentity).activeTaskId,
  );
  const draftSessionId = useACodeSessionStore(
    (state) => state.getWorkspaceState(workspacePath, workspaceIdentity).draftSessionId,
  );
  const sessionId = activeTaskId ?? draftSessionId ?? null;
  const isDraft = activeTaskId === null;

  useEffect(() => {
    if (!service) return;
    void service.reportEnv({ locale }).catch((error: unknown) => {
      logger.lifecycle.warn("[extension-slots] env report failed", {
        message: error instanceof Error ? error.message : String(error),
      });
    });
  }, [service, locale]);

  useEffect(() => {
    if (!service) return;
    void service
      .reportWorkbench({
        sessions: sessionId
          ? [
              {
                sessionId,
                workspace: {
                  workspacePath,
                  ...(workspaceIdentity ? { workspaceIdentity } : {}),
                },
                isDraft,
                focused: document.hasFocus(),
              },
            ]
          : [],
      })
      .catch((error: unknown) => {
        logger.lifecycle.warn("[extension-slots] workbench report failed", {
          message: error instanceof Error ? error.message : String(error),
        });
      });
  }, [service, sessionId, isDraft, workspacePath, workspaceIdentity]);
}
