// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；B1-d 剩余批把视图门面装配从 windowHostExtensions.ts 拆出
// （400 行门禁），语义不变：prepareView/请求/关闭/通知/三个 Renderer 请求面。
import {
  resolvedScopeSchema,
  viewRequestInputSchema,
} from "@acode/shared/extension-host";
import type { IExtensionViewsService } from "#src/extensions/views/contract.js";
import type { ExtensionViewRelay } from "#src/extensions/viewRelay.js";
import type { ExtensionDraftRelay } from "#src/extensions/draftRelay.js";
import type { NotificationRelay } from "#src/extensions/notificationRelay.js";
import { parseNotificationAckResult } from "#src/extensions/grants/service.js";

export function createWindowHostViewsService(deps: {
  views: ExtensionViewRelay;
  drafts: ExtensionDraftRelay;
  notifications: NotificationRelay;
}): IExtensionViewsService {
  const { views, drafts, notifications } = deps;
  return {
    prepareView: (input) =>
      views.prepareView({ ...input, scope: resolvedScopeSchema.parse(input.scope) }),
    viewRequest: (input) => views.viewRequest(viewRequestInputSchema.parse(input)),
    closeView: (input) => views.closeView(input.instanceId),
    onDynamicViewNotifications: (input) => views.onViewNotifications(input.instanceId),
    onDynamicViewOpenRequests: () => views.onOpenRequests,
    async ackViewOpen(ack) {
      views.ackOpen(ack);
    },
    onDynamicDraftRequests: () => drafts.onRequests,
    async ackDraftRequest(ack) {
      drafts.ack(ack);
    },
    onDynamicNotificationRequests: () => notifications.onRequests,
    async ackNotificationRequest(ack) {
      notifications.ack({
        requestId: ack.requestId,
        result: parseNotificationAckResult(ack.result),
      });
    },
  };
}
