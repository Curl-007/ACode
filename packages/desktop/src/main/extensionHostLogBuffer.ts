// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；从监管器拆出（400 行门）。
// 日志环形缓冲 + 同轮批量推送（spec: extension-host-port.md §5）：缓冲唯一 owner 是 Main 监管器。
import {
  EXTENSION_LOG_BUFFER_LIMIT,
  truncateExtensionLogMessage,
  type ExtensionLogEntry,
  type ExtensionLogLevel,
} from "@acode/shared/extension-host";

export interface ExtensionLogBuffer {
  /** 写日志文件（格式不变：`[extension-host] gen=N [pluginId] message`），同一行进环形缓冲。 */
  log(level: ExtensionLogLevel, message: string, options?: { gen?: number; pluginId?: string }): void;
  /** 缓冲快照：sinceSeq 之后的部分（缺省整份）。 */
  snapshot(sinceSeq: number | undefined): { entries: ExtensionLogEntry[]; lastSeq: number };
}

export function createExtensionLogBuffer(deps: {
  logger: { info: (...args: unknown[]) => void; warn: (...args: unknown[]) => void; error: (...args: unknown[]) => void };
  prefix(target: number): string;
  currentGen(): number;
  /** 同一轮事件循环追加的条目合成一批，推给每个已就绪的 Window Host。 */
  push(entries: ExtensionLogEntry[]): void;
}): ExtensionLogBuffer {
  /** 最近 EXTENSION_LOG_BUFFER_LIMIT 条，seq 连续递增。扩展进程崩溃、重启后照常保留。 */
  const logEntries: ExtensionLogEntry[] = [];
  let logSeq = 0;
  /** 本轮事件循环追加、还没推给 Window Host 的条目。 */
  let pendingLogs: ExtensionLogEntry[] = [];
  let logFlushScheduled = false;

  const flushLogs = () => {
    logFlushScheduled = false;
    const entries = pendingLogs;
    pendingLogs = [];
    deps.push(entries);
  };

  return {
    log(level, message, options = {}) {
      const target = options.gen ?? deps.currentGen();
      deps.logger[level](
        `${deps.prefix(target)}${options.pluginId ? ` [${options.pluginId}]` : ""} ${message}`,
      );
      logSeq += 1;
      const entry: ExtensionLogEntry = {
        seq: logSeq,
        ts: Date.now(),
        level,
        gen: target,
        ...(options.pluginId ? { pluginId: options.pluginId } : {}),
        message: truncateExtensionLogMessage(message),
      };
      logEntries.push(entry);
      if (logEntries.length > EXTENSION_LOG_BUFFER_LIMIT) logEntries.shift();
      pendingLogs.push(entry);
      if (!logFlushScheduled) {
        logFlushScheduled = true;
        setImmediate(flushLogs);
      }
    },
    snapshot(sinceSeq) {
      const firstSeq = logEntries[0]?.seq ?? logSeq + 1;
      const entries =
        sinceSeq === undefined
          ? [...logEntries]
          : logEntries.slice(Math.max(0, sinceSeq - firstSeq + 1));
      return { entries, lastSeq: logSeq };
    },
  };
}
