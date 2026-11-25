import type { ModelToolContract } from "../deps.js";
import { registerBuiltInTools } from "../deps.js";
import type { AgentRuntimeInternal } from "../internal.js";
import { resolveEmbeddedSearchBranchCapability } from "../../embedded-search/capability.js";
import {
  resolveBuiltInToolAllowlist,
  resolveRuntimeDynamicWorkflowToolsIncluded,
  resolveRuntimeScriptWorkflowToolsIncluded,
} from "../helpers/tool-allowlist.js";
import { isToolNameDisallowed } from "../../tool/tool-visibility.js";
import { getRuntimeToolCachePort } from "../runtime-tool-cache.js";

export function resolveRuntimeEmbeddedSearchEnabled(runtime: AgentRuntimeInternal): boolean {
  const builtInToolAllowlist = resolveBuiltInToolAllowlist(runtime.config);
  const decision = resolveEmbeddedSearchBranchCapability({
    bashAvailable:
      (builtInToolAllowlist === undefined || builtInToolAllowlist.includes("Bash")) &&
      !isToolNameDisallowed("Bash", runtime.config.toolDisallowlist),
  });
  return decision.useEmbeddedSearchBranch;
}

export function refreshBranchAwareBuiltInTools(runtime: AgentRuntimeInternal): void {
  const embeddedSearchEnabled = resolveRuntimeEmbeddedSearchEnabled(runtime);
  if (embeddedSearchEnabled) {
    runtime.registry.unregister("Glob");
    runtime.registry.unregister("Grep");
  }

  // 工具按需检索注册门透传（specs/tool-search.md R4/R12）：本函数是第二个注册
  // 入口，分支刷新不得摘掉两个控制工具——判据与 runtime-tools.ts 首次装配一致
  //（runtime 启动选项非 off 才注册），否则 exposure 按 tool_unavailable 误降级。
  registerBuiltInTools(runtime.registry, {
    bashTimeoutPolicy: runtime.config.bashTimeoutPolicy,
    includeSkill: Boolean(runtime.skillPort),
    includeAgent: Boolean(runtime.subagentPort),
    // 会话工具 surface 与首次装配同源（上游 v4 CLI session-control）：本函数是第二个
    // 注册入口，必须复用 runtime.sessionControlKind；省略会让同名变体选择失效，
    // 未绑定时也会因 SESSION_CONTROL_TOOL_NAMES 命中而整族不注册（与首装同结论）。
    sessionControlKind: runtime.sessionControlKind,
    embeddedSearchEnabled,
    includeToolSearch:
      runtime.config.toolSearchMode !== undefined && runtime.config.toolSearchMode !== "off",
    // 本函数是**第二个**
    // 注册入口，且刻意只传一个精简选项集。对「只有 true 才注册」的门（OffPeak / Cron / Workflow…）
    // 省略是安全的；但动态工作流灰度门的极性相反——「缺席即开启」，省略等于把首次装配剃掉的
    // 十个工具在 shell 快照初始化时原样加回来（registry.register 会覆盖同名项，
    // silentDuplicateWarnings 还把告警吞掉，所以全程无声）。推导因此必须与 runtime-tools.ts
    // 共用同一个 helper，不能在这里重写一遍判断。
    includeDynamicWorkflow: resolveRuntimeDynamicWorkflowToolsIncluded(runtime.config),
    // 脚本工作流门同上：缺席即开启的极性，省略会把首次装配剃掉的 RunWorkflow 原样加回来。
    includeScriptWorkflow: resolveRuntimeScriptWorkflowToolsIncluded(runtime.config),
    agentProfiles: runtime.config.subagents?.profiles,
    allowedTools: resolveBuiltInToolAllowlist(runtime.config),
    disallowedTools: runtime.config.toolDisallowlist,
    silentDuplicateWarnings: true,
  });
  // R1-01 B4：cachedTools 归 RuntimeToolCacheOwner，写面经端口。
  getRuntimeToolCachePort(runtime).invalidateCachedTools();
}

export function filterEmbeddedSearchRuntimeVisibleTools(
  runtime: AgentRuntimeInternal,
  tools: ModelToolContract[],
): ModelToolContract[] {
  if (!resolveRuntimeEmbeddedSearchEnabled(runtime)) return tools;
  return tools.filter((tool) => tool.name !== "Glob" && tool.name !== "Grep");
}
