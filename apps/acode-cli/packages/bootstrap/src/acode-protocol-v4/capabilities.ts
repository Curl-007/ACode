import {
  V4_CAPABILITY_KEYS,
  v4CapabilityQueryParamsSchema,
  v4CapabilityQueryResultSchema,
  type V4CapabilityQueryResult,
} from "@acode/shared/acode-protocol-v4";

/**
 * Resolve the v4 capability query at the CLI protocol boundary. Parsing is
 * intentionally strict so malformed or future capability keys cannot become
 * an accidental opt-in.
 */
const SUPPORTED_V4_CAPABILITIES: ReadonlySet<string> = new Set([
  V4_CAPABILITY_KEYS.independentPlanState,
  // 受管 worktree（上游 v4 A1，specs/managed-worktree-port.md §3）：本 CLI 已实现
  // createSession.cwd / worktreeCreation 与 forkAssistant.targetCwd 的消费面。
  V4_CAPABILITY_KEYS.worktreeCwd,
  V4_CAPABILITY_KEYS.extensionInputSource,
]);

export function queryV4Capability(rawParams: unknown): V4CapabilityQueryResult {
  const params = v4CapabilityQueryParamsSchema.parse(rawParams);
  return v4CapabilityQueryResultSchema.parse({
    capability: params.capability,
    supported: SUPPORTED_V4_CAPABILITIES.has(params.capability),
  });
}
