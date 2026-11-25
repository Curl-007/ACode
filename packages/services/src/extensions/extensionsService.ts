// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；从 windowHostExtensions 拆出（400 行门）。
// Renderer 门面：贡献表/状态/日志三个订阅面 + executeCommand/reload/两个报告 + 日志快照。
import { randomUUID } from "node:crypto";
import { Emitter, type Event } from "@acode/rpc";
import {
  executeCommandInputSchema,
  extensionEnvSchema,
  getExtensionLogsInputSchema,
  workbenchReportSchema,
  type ContributionSnapshot,
  type ExtensionHostStatus,
  type ExtensionLogEntry,
  type ExtensionLogsSnapshot,
  type ExtensionStaticTable,
  type ExtensionWindowToMainMessage,
  type IExtensionHostChannel,
} from "@acode/shared/extension-host";
import type { ServiceLogger } from "#src/logger/serviceLogger.js";
import type { ExtensionsContributionsMessage, IExtensionsService } from "#src/extensions/contract.js";
import type { EnvState } from "#src/extensions/envState.js";
import type { WorkbenchState } from "#src/extensions/workbenchState.js";

export interface ExtensionsServiceState {
  contributions: Emitter<ExtensionsContributionsMessage>;
  hostStatus: Emitter<ExtensionHostStatus>;
  logs: Emitter<ExtensionLogEntry[]>;
  logRequests: Map<
    string,
    { resolve(snapshot: ExtensionLogsSnapshot): void; reject(error: Error): void }
  >;
  status(): ExtensionHostStatus;
  snapshot(): ContributionSnapshot | null;
  table(): ExtensionStaticTable;
  connection(): { gen: number; host: IExtensionHostChannel } | null;
  disposed(): boolean;
  workbench: WorkbenchState;
  env: EnvState;
  refreshStatic(reason: string): void;
  postToMain(message: ExtensionWindowToMainMessage): void;
  logger: Pick<ServiceLogger, "info">;
}

export function createExtensionsService(state: ExtensionsServiceState): IExtensionsService {
  return {
    onDynamicContributions: () =>
      ((listener: (message: ExtensionsContributionsMessage) => void) => {
        listener({ kind: "static", table: state.table() });
        listener(state.snapshot() ?? { kind: "detached" });
        return state.contributions.event(listener);
      }) satisfies Event<ExtensionsContributionsMessage>,
    onDynamicHostStatus: () =>
      ((listener: (next: ExtensionHostStatus) => void) => {
        listener(state.status());
        return state.hostStatus.event(listener);
      }) satisfies Event<ExtensionHostStatus>,
    async executeCommand(input) {
      const parsed = executeCommandInputSchema.parse(input);
      const target = state.connection();
      if (!target) throw new Error("extension host is not connected");
      await target.host.executeCommand(parsed);
    },
    async reload() {
      state.logger.info(undefined, "reload extensions requested");
      // 先请 Main 重启：不等清单读取，扩展进程卡死或已停止时也能马上生效。新代际牵线时的推送排在
      // 这次重读之后，拿到的是重读后的声明。
      state.postToMain({ type: "extension-host/reload" });
      state.refreshStatic("reload");
    },
    async reportWorkbench(report) {
      const parsed = workbenchReportSchema.parse(report);
      state.workbench.report(parsed);
      // 窗格与焦点变化才报告，频率低。
      state.logger.info(
        undefined,
        `workbench report sessions=${parsed.sessions.length} drafts=${parsed.sessions.filter((session) => session.isDraft).length}`,
      );
    },
    async reportEnv(next) {
      const parsed = extensionEnvSchema.parse(next);
      // 只在语言变化时报告，频率低。
      state.logger.info(undefined, `env report locale=${parsed.locale}`);
      state.env.report(parsed);
    },
    getLogs(input) {
      const parsed = getExtensionLogsInputSchema.parse(input ?? {});
      if (state.disposed()) return Promise.reject(new Error("extensions service disposed"));
      const requestId = randomUUID();
      return new Promise<ExtensionLogsSnapshot>((resolve, reject) => {
        state.logRequests.set(requestId, { resolve, reject });
        try {
          state.postToMain({ type: "extension-host/logs-request", requestId, input: parsed });
        } catch (error) {
          state.logRequests.delete(requestId);
          reject(error instanceof Error ? error : new Error(String(error)));
        }
      });
    },
    onDynamicLogs: () => state.logs.event,
  };
}
