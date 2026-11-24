// buildContextUsageSnapshot 接线验收（apps/acode-cli/specs/context-composition-classifier.md §6）。
// 驱动真实 buildContextUsageSnapshot / buildContextUsageBreakdownFromSnapshot，runtime 用最小桩件。
// 本文件为 ACode 自撰测试，场景依据移植 spec；随 context-composition-classifier 台账条目登记。
import assert from "node:assert/strict";
import { test } from "node:test";

const { buildContextUsageSnapshot, buildContextUsageBreakdownFromSnapshot } = await import(
  "../packages/core/src/runtime/methods/context-usage.ts"
);
const { systemReminderAttachmentEntry } = await import(
  "../packages/core/src/agent/message-history.ts"
);
const { buildProviderRequestMessages } = await import(
  "../packages/core/src/runtime/helpers/provider-request-messages.ts"
);
const {
  buildToolUsageDetail,
  buildMessageRoleBreakdown,
  estimatedMetricFromKnown,
  buildContextUsageCategory,
} = await import("../packages/core/src/runtime/methods/context-usage.ts");
const { estimateTokens } = await import("../packages/core/src/context/utils.ts");
const { compactContextUsageSnapshot } = await import(
  "../packages/core/src/runtime/methods/context-usage-log-compact.ts"
);

const TOKENIZER = "acode.estimateTokens.v1";

/** 最小 runtime 桩：分类器读 latestContextBuildResult/registry/skillLoadOutcome/指令快照。
 * registry 用最小 get 桩（跟随 tool-search-wiring.test.ts 的 deferredRegistry 约定），
 * 只承担 metadata 查询，不走完整 ToolEntry 注册面。 */
function createRuntimeStub(options = {}) {
  const metadataByName = new Map(
    (options.toolMetadata ?? []).map((item) => [item.name, item]),
  );
  const registry = { get: (name) => metadataByName.get(name) };
  return {
    registry,
    latestContextBuildResult: {
      sections: [
        { name: "Identity", source: "identity", injectionTarget: "system", cacheHint: "stable", chars: 120, tokens: 40 },
        { name: "Tool guidance", source: "tools", injectionTarget: "system", cacheHint: "stable", chars: 60, tokens: 20 },
      ],
    },
    skillLoadOutcome: { skills: [] },
    contextSourceSnapshot: undefined,
    memoryRoot: undefined,
    memoryIndexContent: undefined,
    buildToolUsageDetail,
    buildSkillUsageDetails: () => [],
    buildMessageRoleBreakdown,
    buildContextUsageCategory,
    estimatedMetricFromKnown,
    estimatedMetric: (text, confidence) =>
      estimatedMetricFromKnown(text.length, estimateTokens(text), confidence),
  };
}

function makeTool(name, extra = {}) {
  return {
    name,
    description: `${name} description`,
    inputSchema: { type: "object", properties: { value: { type: "string" } } },
    ...extra,
  };
}

function requestOptions(entries, tools = []) {
  const projection = buildProviderRequestMessages({ entries, useMidConversationSystem: false });
  return {
    messages: projection.messages,
    sourceEntries: projection.sourceEntries,
    originEntries: projection.originEntries,
    tools,
    model: { providerId: "p", modelId: "m" },
    traceContext: { traceId: "t", spanId: "s", attributes: {} },
    assistantMessageId: "a1",
    events: [],
  };
}

test("快照：提醒计入圆环 meta_user_context（改前漏算），粗类别枚举与形状不变", () => {
  const runtime = createRuntimeStub();
  const entries = [
    { message: { role: "system", content: "system prefix" } },
    systemReminderAttachmentEntry("context_prefix", "AGENTS.md instructions"),
    systemReminderAttachmentEntry("hook_context", "Working directory: /home/dev/project"),
    systemReminderAttachmentEntry("tool_search_announcement", "Deferred tools: mcp__docs__read"),
    { message: { role: "user", content: "hello" }, metadata: { source: "real_user" } },
  ];
  const snapshot = buildContextUsageSnapshot.call(runtime, requestOptions(entries));
  const breakdown = buildContextUsageBreakdownFromSnapshot(snapshot);
  const sources = breakdown.map((item) => item.source);
  // 圆环粗类别闭集不变；提醒归 meta_user_context（改前这些提醒被整体排除）。
  for (const source of sources) {
    assert.ok(
      ["system_prompt", "meta_user_context", "skills", "tool_prompt", "system_tool_schemas", "mcp_tool_schemas", "messages"].includes(source),
    );
  }
  assert.ok(sources.includes("meta_user_context"));
  assert.ok(sources.includes("messages"));
  // 细类别分解在场：reminders 有值。
  const reminders = snapshot.composition.categories.find((item) => item.id === "reminders");
  assert.ok(reminders.tokens > 0);
  // 投影守恒。
  const fineTotal = snapshot.composition.categories.reduce((sum, item) => sum + item.tokens, 0);
  assert.equal(snapshot.totalTokens, fineTotal);
});

test("快照：deferred 工具经 registry metadata 判定，只计 name+description", () => {
  const deferredTool = makeTool("mcp__docs__read", {
    inputSchema: { type: "object", properties: { long: { type: "string", description: "x".repeat(500) } } },
  });
  const runtime = createRuntimeStub({
    toolMetadata: [
      {
        name: "mcp__docs__read",
        metadata: { name: "mcp__docs__read", mcpPresentation: { serverName: "docs", toolName: "read" } },
      },
    ],
  });
  const snapshot = buildContextUsageSnapshot.call(
    runtime,
    requestOptions([], [deferredTool]),
  );
  const deferred = snapshot.composition.categories.find((item) => item.id === "deferred_tool_schemas");
  assert.equal(deferred.items.length, 1);
  const expected = JSON.stringify({ name: "mcp__docs__read", description: "mcp__docs__read description" });
  assert.equal(deferred.items[0].chars, expected.length);
  assert.equal(deferred.items[0].toolOrigin, "mcp");
  // 圆环里归 mcp_tool_schemas。
  const breakdown = buildContextUsageBreakdownFromSnapshot(snapshot);
  assert.ok(breakdown.some((item) => item.source === "mcp_tool_schemas"));
});

test("快照：compact summary 单列并投影进 messages；debug 日志带 compositionCategories", () => {
  const runtime = createRuntimeStub();
  const entries = [
    {
      message: { role: "user", content: "<summary>older work</summary>" },
      metadata: { source: "queued_system_notification", compactBoundary: { boundaryId: "b1" } },
    },
    { message: { role: "user", content: "next" }, metadata: { source: "real_user" } },
  ];
  const snapshot = buildContextUsageSnapshot.call(runtime, requestOptions(entries));
  const compact = snapshot.composition.categories.find((item) => item.id === "compact_summary");
  assert.ok(compact.tokens > 0);
  const compacted = compactContextUsageSnapshot(snapshot);
  assert.ok(Array.isArray(compacted.compositionCategories));
  assert.ok(compacted.compositionCategories.some((item) => item.id === "compact_summary"));
  // 条目名不进 debug 日志（体积红线）。
  assert.ok(!JSON.stringify(compacted.compositionCategories).includes("compact_summary\" ,\"items"));
  for (const item of compacted.compositionCategories) {
    assert.equal("items" in item, false);
  }
  // P5 判据字段仍在（形状零变化守护）。
  assert.ok("toolSchemaRatioPercent" in compacted || compacted.totalTokens === 0);
  assert.equal(compacted.tokenizer, TOKENIZER);
});