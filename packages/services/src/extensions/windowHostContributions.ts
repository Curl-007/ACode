// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；B1-a 贡献表下行订阅（400 行门禁拆出）。
import type { IDisposable } from "@acode/rpc";
import {
  applyContributionMessage,
  contributionMessageSchema,
  type ContributionSnapshot,
  type IExtensionHostChannel,
} from "@acode/shared/extension-host";
import type { ServiceLogger } from "#src/logger/serviceLogger.js";
import type { ExtensionsContributionsMessage } from "#src/extensions/contract.js";

// 扩展进程的贡献表下行：只持最近一份快照并转给 Renderer；旧代际与过期修订的消息一律丢弃。

export function subscribeContributions(options: {
  host: IExtensionHostChannel;
  gen: number;
  currentGen(): number | null;
  snapshot(): ContributionSnapshot | null;
  setSnapshot(next: ContributionSnapshot | null): void;
  fire(message: ExtensionsContributionsMessage): void;
  logger: Pick<ServiceLogger, "debug" | "info" | "warn">;
}): IDisposable {
  const { gen, logger } = options;
  return options.host.onDynamicContributions(undefined)((raw) => {
    if (options.currentGen() !== gen) return;
    const parsed = contributionMessageSchema.safeParse(raw);
    if (!parsed.success) {
      logger.warn(undefined, `dropped an invalid contribution message gen=${gen}`);
      return;
    }
    const next = applyContributionMessage(options.snapshot(), parsed.data);
    if (!next) {
      logger.debug(undefined, `dropped a stale contribution message gen=${gen}`);
      return;
    }
    options.setSnapshot(next);
    if (parsed.data.kind === "snapshot") {
      logger.info(
        undefined,
        `contributions snapshot gen=${next.gen} rev=${next.rev} extensions=${next.extensions.length}`,
      );
    }
    options.fire(parsed.data);
  });
}
