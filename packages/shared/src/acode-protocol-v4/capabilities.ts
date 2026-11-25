import { z } from "zod";

/**
 * v4 runtime capability keys. The key set is deliberately closed: a caller
 * must opt into a schema-backed capability before it can be queried.
 */
export const V4_CAPABILITY_KEYS = {
  independentPlanState: "independentPlanState",
  // 会话 cwd 可与 workspace 不同（受管 worktree，上游 v4 A1）：createSession.cwd /
  // worktreeCreation、forkAssistant.targetCwd、按 Host workspace key 冷恢复。
  // 旧 CLI 会静默丢弃这些字段并把会话建在 workspace 目录，Host 必须先确认再发。
  worktreeCwd: "worktreeCwd",
  /** 结构化输入来源（扩展代发，上游 v4 B1-d）；旧 CLI 会拒绝扩展来源。 */
  extensionInputSource: "extensionInputSource",
} as const;

export const v4CapabilityKeySchema = z.enum([
  V4_CAPABILITY_KEYS.independentPlanState,
  V4_CAPABILITY_KEYS.worktreeCwd,
  V4_CAPABILITY_KEYS.extensionInputSource,
]);
export type V4CapabilityKey = z.infer<typeof v4CapabilityKeySchema>;

/** Strict, single-capability query. Unknown or misspelled keys are rejected. */
export const v4CapabilityQueryParamsSchema = z
  .object({ capability: v4CapabilityKeySchema })
  .strict();
export type V4CapabilityQueryParams = z.infer<typeof v4CapabilityQueryParamsSchema>;

/**
 * The response repeats the queried key so a stale/misrouted response cannot be
 * interpreted as the answer to another capability. `supported` is the sole
 * affirmative bit; consumers must use `=== true` and otherwise fail closed.
 */
export const v4CapabilityQueryResultSchema = z
  .object({
    capability: v4CapabilityKeySchema,
    supported: z.boolean(),
  })
  .strict();
export type V4CapabilityQueryResult = z.infer<typeof v4CapabilityQueryResultSchema>;
