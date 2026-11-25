// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename. Spec: extension-host-port.md §5.
// 扩展日志控制台：缓冲的唯一 owner 是 Main 的监管器；批次推 + logs-request 快照。
import { z } from "zod";

/** Main 缓冲与 Renderer 视图最多留的条数。 */
export const EXTENSION_LOG_BUFFER_LIMIT = 2000;
/** 每条 message 的上限（UTF-8 字节，含截断标记）。日志文件照写完整内容。 */
export const EXTENSION_LOG_MESSAGE_MAX_BYTES = 4096;
export const EXTENSION_LOG_TRUNCATED_MARKER = "…[truncated]";

export const EXTENSION_LOG_LEVELS = ["info", "warn", "error"] as const;
export type ExtensionLogLevel = (typeof EXTENSION_LOG_LEVELS)[number];

export const extensionLogEntrySchema = z.strictObject({
  /** Main 生命周期内从 1 开始递增。 */
  seq: z.number().int().positive(),
  /** Main 收到的时间（毫秒）。 */
  ts: z.number().int().nonnegative(),
  level: z.enum(EXTENSION_LOG_LEVELS),
  /** 该行所属的扩展进程代际；监管器的行取它描述的代际。 */
  gen: z.number().int().nonnegative(),
  /** 只有扩展的 ctx.log 与归因到插件的未捕获错误带插件 id。 */
  pluginId: z.string().min(1).optional(),
  /** 不含日志文件里的 `[extension-host] gen=N [pluginId]` 前缀。 */
  message: z.string(),
});
export type ExtensionLogEntry = z.infer<typeof extensionLogEntrySchema>;

export const getExtensionLogsInputSchema = z.strictObject({
  /** 只要这个 seq 之后的条目；缺省时要整个缓冲。 */
  sinceSeq: z.number().int().nonnegative().optional(),
});
export type GetExtensionLogsInput = z.infer<typeof getExtensionLogsInputSchema>;

export const extensionLogsSnapshotSchema = z.strictObject({
  entries: z.array(extensionLogEntrySchema),
  /** Main 当前最后的 seq（缓冲为空时为 0）。 */
  lastSeq: z.number().int().nonnegative(),
});
export type ExtensionLogsSnapshot = z.infer<typeof extensionLogsSnapshotSchema>;

function utf8Bytes(codePoint: number): number {
  if (codePoint < 0x80) return 1;
  if (codePoint < 0x800) return 2;
  // 孤立代理项按 U+FFFD（3 字节）计。
  if (codePoint < 0x10000) return 3;
  return 4;
}

/** 截断标记本身的 UTF-8 字节数（「…」占 3 字节）。 */
const TRUNCATED_MARKER_BYTES = 3 + "[truncated]".length;

/**
 * 超过上限时按 UTF-8 字节截断（不拆开字符），末尾加截断标记；结果不超过 maxBytes。
 * 纯函数，Renderer 可达：不用 Node 的 Buffer。
 */
export function truncateExtensionLogMessage(
  message: string,
  maxBytes: number = EXTENSION_LOG_MESSAGE_MAX_BYTES,
): string {
  let bytes = 0;
  let end = 0;
  const limit = maxBytes - TRUNCATED_MARKER_BYTES;
  for (const char of message) {
    const size = utf8Bytes(char.codePointAt(0)!);
    if (bytes + size > limit) break;
    bytes += size;
    end += char.length;
  }
  if (end >= message.length) return message;
  return message.slice(0, end) + EXTENSION_LOG_TRUNCATED_MARKER;
}