// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；B1-d 剩余批 — 授权门面实现（从 windowHostExtensions 拆出，400 行门禁）。
import type { Event } from "@acode/rpc";
import {
  decideExtensionActivationInputSchema,
  describeExtensionEnableInputSchema,
  getExtensionRecentActionsInputSchema,
  grantExtensionInputSchema,
  notificationsShowResultSchema,
  resolvePluginManifest,
  revokeExtensionInputSchema,
  setExtensionNotificationsInputSchema,
  type ExtensionGrant,
  type ExtensionGrantsSnapshot,
} from "@acode/shared/extension-host";
import type { IPluginManagementService } from "#src/plugins/pluginManagement.js";
import type { ServiceLogger } from "#src/logger/serviceLogger.js";
import type { AuditLog } from "#src/extensions/auditLog.js";
import type { GrantsStore } from "#src/extensions/grantsStore.js";
import type { GrantRequestRelay } from "#src/extensions/grantRequestRelay.js";
import type { NotificationRelay } from "#src/extensions/notificationRelay.js";
import type { SessionsBackend } from "#src/extensions/sessionsBackend.js";
import type { IExtensionGrantsService } from "#src/extensions/grants/contract.js";
import { readPluginManifest } from "#src/extensions/manifestReader.js";

/**
 * 授权门面：grant/revoke 写审计并中止在途会话调用；describeEnable 只在带扩展代码时要求确认；
 * 授权状态与静态表都现查，不缓存第二份。
 */
export function createExtensionGrantsService(deps: {
  grants: GrantsStore;
  audit: AuditLog;
  sessions: Pick<SessionsBackend, "abortPlugin">;
  grantRequests: GrantRequestRelay;
  notifications: NotificationRelay;
  pluginManagement: Pick<IPluginManagementService, "listPlugins">;
  inventoryWorkspacePath: string;
  currentGen(): number | null;
  /** 激活决定写进 grants.json 后，按最近一份清单重发静态表与声明。 */
  republishStatic(reason: string): Promise<void>;
  logger: Pick<ServiceLogger, "info">;
}): IExtensionGrantsService {
  const auditGrantChange = (
    pluginId: string,
    capability: "grants.grant" | "grants.revoke",
    tiers: readonly ExtensionGrant[],
  ) =>
    deps.audit.append({
      gen: deps.currentGen(),
      pluginId,
      capability,
      ...(tiers.includes("sessions.fullAccess")
        ? { grant: "sessions.fullAccess" as const }
        : tiers.includes("sessions.write")
          ? { grant: "sessions.write" as const }
          : tiers.includes("sessions.read")
            ? { grant: "sessions.read" as const }
            : tiers.includes("notifications")
              ? { grant: "notifications" as const }
              : {}),
      outcome: "ok",
    });

  const revokeGrants = async (pluginId: string, reason: string) => {
    const revoked = await deps.grants.revoke(pluginId, (tiers) =>
      auditGrantChange(pluginId, "grants.revoke", tiers),
    );
    deps.sessions.abortPlugin(pluginId);
    if (revoked.length === 0) return;
    deps.logger.info(
      undefined,
      `extension grants revoked plugin=${pluginId} tiers=${revoked.join(",")} (${reason})`,
    );
  };

  return {
    onDynamicGrants: () =>
      ((listener: (snapshot: ExtensionGrantsSnapshot) => void) => {
        listener(deps.grants.snapshot());
        return deps.grants.onDidChange(listener);
      }) satisfies Event<ExtensionGrantsSnapshot>,
    async grant(input) {
      const parsed = grantExtensionInputSchema.parse(input);
      const granted = await deps.grants.grant(parsed.pluginId, parsed.grants, (tiers) =>
        auditGrantChange(parsed.pluginId, "grants.grant", tiers),
      );
      deps.logger.info(
        undefined,
        `extension grants granted plugin=${parsed.pluginId} tiers=${granted.join(",")}`,
      );
    },
    async revoke(input) {
      await revokeGrants(revokeExtensionInputSchema.parse(input).pluginId, "user");
    },
    async describeEnable(input) {
      const { pluginId } = describeExtensionEnableInputSchema.parse(input);
      const holders = deps.grants.holders(pluginId);
      if (holders.length === 0) return { confirm: false, holders: [] };
      // 只有带扩展代码（合法、兼容、有 main）的插件需要确认：别的插件启用后没有代码在扩展进程里运行。
      const result = await deps.pluginManagement.listPlugins({
        workspacePath: deps.inventoryWorkspacePath,
        configScope: "user",
      });
      const plugin = result.plugins.find((candidate) => candidate.id === pluginId);
      if (!plugin || plugin.packageStatus === "missing") return { confirm: false, holders };
      const { entry } = resolvePluginManifest(
        { pluginId, name: plugin.name, rootPath: plugin.rootPath },
        await readPluginManifest(plugin.rootPath),
      );
      const hasCode = entry.extension?.state === "ok" && Boolean(entry.extension.main);
      return { confirm: hasCode, holders };
    },
    async getRecentActions(input) {
      const parsed = getExtensionRecentActionsInputSchema.parse(input);
      return { entries: await deps.audit.recent(parsed.pluginId, parsed.limit) };
    },
    async decideActivation(input) {
      const { pluginId, allow } = decideExtensionActivationInputSchema.parse(input);
      // 与静态表重读同一条串行链：决定写进 grants.json 后按最近一份清单重发静态表与声明。
      if (!(await deps.grants.decideActivation(pluginId, allow)))
        throw new Error("the extension is not waiting for activation");
      deps.logger.info(
        undefined,
        `extension activation ${allow ? "allowed" : "declined"} plugin=${pluginId}`,
      );
      await deps.republishStatic(allow ? "activation allowed" : "activation declined");
    },
    async setNotificationsEnabled(input) {
      const { pluginId, enabled } = setExtensionNotificationsInputSchema.parse(input);
      const changed = await deps.grants.setNotificationsEnabled(pluginId, enabled, async () => {
        await deps.audit.append({
          gen: deps.currentGen(),
          pluginId,
          capability: enabled ? "grants.notifications.on" : "grants.notifications.off",
          grant: "notifications",
          outcome: "ok",
        });
      });
      if (changed) {
        deps.logger.info(
          undefined,
          `extension notifications ${enabled ? "on" : "off"} plugin=${pluginId}`,
        );
      }
    },
    onDynamicGrantRequests: () => deps.grantRequests.onRequests,
    async ackGrantRequest(ack) {
      deps.grantRequests.ack(ack);
    },
  };
}

/** 通知回执先过 schema，再交给中继。 */
export function parseNotificationAckResult(value: unknown) {
  return notificationsShowResultSchema.parse(value);
}
