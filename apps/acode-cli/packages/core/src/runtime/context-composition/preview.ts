// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: 预演公告链按 ACode turn-loop 实际产出重写（spec: extension-host-port.md §10
// B1-c）：ACode 无 buildRuntimeContextAnnouncements/buildRequestAnnouncements/
// baselineCurrentEnvironment/collectSkillsListing，预演只模拟 turn-loop 真实序列。
// 草稿预演：按所查模型模拟「下一个请求」，在 entries 的副本上走一遍请求准备，再用同一分类函数出数。
// 不做：persistAnnouncements（会落库）、写历史、发请求、跑 hooks、环境与 Git 的 IO 探测、
// 会消费一次性状态的提醒（Memory 更新、计划退出、silent turn、todo、重启孤儿任务、ultracode 关键词）。
import { countContextPrefixMessages } from "../deps.js";
import type { ContextBuildResult, Model, TraceContext } from "../deps.js";
import { buildContextHistoryEntries } from "../methods/context-history-entries.js";
import {
  systemReminderAttachmentEntry,
  type RuntimeMessageEntry,
} from "../../agent/message-history.js";
import { buildRuntimeProviderRequestMessages } from "../helpers/runtime-provider-request-messages.js";
import {
  buildRuntimeModeReminderBody,
  buildRuntimeOutputStyleReminderBody,
} from "../helpers/runtime-reminders.js";
import { projectToolSearchRequest } from "../methods/tool-search-request.js";
import type { AgentRuntimeInternal } from "../internal.js";
import { classifyContextComposition, type ContextCompositionBreakdown } from "./classifier.js";
import { collectContextCompositionItems } from "./items.js";
import { isDeferredTool } from "../../tool/search/exposure.js";

export async function previewContextComposition(
  runtime: AgentRuntimeInternal,
  input: { model: Model; traceContext: TraceContext },
): Promise<ContextCompositionBreakdown> {
  const { model, traceContext } = input;
  // 可接受的副作用：与技能面板同一条初始化路径（启动 MCP、内存里装好前缀），都不落库。
  await runtime.ensureContextInitialized(traceContext, model);
  await runtime.initializeMcp(traceContext);
  const contextResult = buildPreviewContextResult(runtime, model);
  // 预演按普通用户轮：automation 派生轮的写工具硬过滤不在这里重演。
  const tools = runtime.getTools(model);
  const canonical = runtime.messageHistory.borrowReadOnlyRuntimeEntries();
  const entries = simulateRequestEntries(runtime, {
    contextResult,
    entries: [
      ...buildContextHistoryEntries(contextResult),
      ...canonical.slice(countContextPrefixMessages(canonical)),
    ],
  });
  // 与 turn-loop 同序：tool search 投影 → provider 投影（cache-control 在投影后统一设置）。
  const toolSearchProjection = projectToolSearchRequest(runtime, model, tools, entries);
  const prepared = buildRuntimeProviderRequestMessages(runtime, {
    entries: toolSearchProjection.entries,
    applyCacheControl: true,
    model,
  });
  return classifyContextComposition({
    sections: contextResult.sections,
    messages: prepared.messages,
    originEntries: prepared.originEntries,
    sourceEntries: prepared.sourceEntries,
    tools: toolSearchProjection.tools,
    deferredToolNames: new Set(
      toolSearchProjection.tools
        .filter((tool) => isDeferredTool(tool, runtime.getToolRegistry().get(tool.name)?.metadata))
        .map((tool) => tool.name),
    ),
    ...collectContextCompositionItems(runtime),
  });
}

/**
 * 按所查模型新建 context 前缀，不写回 runtime：不调 rebuildContextPrefix，
 * 不改 contextBuilder / latestContextBuildResult / 历史，也不把 envInfo 写回 config。
 */
function buildPreviewContextResult(
  runtime: AgentRuntimeInternal,
  model: Model,
): ContextBuildResult {
  const snapshot =
    runtime.contextSourceSnapshot ??
    runtime.createConfigOnlyContextSnapshot(runtime.workingDirectory);
  return runtime
    .createContextBuilderFromSnapshot(snapshot, runtime.memoryRoot, {
      memoryIndexContent: runtime.memoryIndexContent,
      model,
      persistEnvInfo: false,
    })
    .build();
}

/**
 * 预演的请求前公告，只含 turn-loop 中**无副作用**且**总会出现**的两条提醒：
 * runtime_mode 与 output_style（turn-loop.ts）。tool search 公告由 projectToolSearchRequest 产出。
 * 环境/skills/agent listing 在 ACode 由 context 前缀与 tool search 投影承载，没有独立的公告函数。
 */
function simulateRequestEntries(
  runtime: AgentRuntimeInternal,
  input: {
    contextResult: ContextBuildResult;
    entries: RuntimeMessageEntry[];
  },
): RuntimeMessageEntry[] {
  const entries = input.entries;
  const outputStyle = runtime.config.outputStyle;
  const modeReminder = buildRuntimeModeReminderBody(
    entries,
    runtime.getMode(),
    runtime.getPlanEnabled(),
  );
  if (modeReminder) entries.push(systemReminderAttachmentEntry("runtime_mode", modeReminder));
  const outputStyleReminder = buildRuntimeOutputStyleReminderBody(outputStyle);
  if (outputStyleReminder)
    entries.push(systemReminderAttachmentEntry("output_style", outputStyleReminder));
  return entries;
}
