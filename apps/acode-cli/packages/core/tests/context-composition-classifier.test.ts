// Context 组成分类（apps/acode-cli/specs/context-composition-classifier.md §6）。
// 来源：测试场景移植自 zai-org/ZCode v4.0.0（Apache-2.0），vitest→node:test 改写；
// deferred 用例按 ACode 适配改为显式名集合（无 native deferLoading 契约字段）。
// Modified by ACode: test runner rewritten to node:test; deferred input is an explicit name set;
// ring source union comes from contracts; tool serialization asserted against the P5 single source.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ModelToolContract } from "@acode/contracts";
import {
  systemReminderAttachmentEntry,
  type RuntimeMessageEntry,
} from "../src/agent/message-history.js";
import { buildProviderRequestMessages } from "../src/runtime/helpers/provider-request-messages.js";
import {
  CONTEXT_COMPOSITION_CATEGORY_IDS,
  CONTEXT_COMPOSITION_MAX_ITEMS,
  CONTEXT_COMPOSITION_MAX_ITEM_NAME_CHARS,
  contextCompositionUsageSource,
  type ContextCompositionCategoryId,
} from "../src/runtime/context-composition/categories.js";
import {
  classifyContextComposition,
  projectContextCompositionToUsageSources,
  toContextCompositionCategories,
  type ContextCompositionBreakdown,
} from "../src/runtime/context-composition/classifier.js";
import { stringifyToolContractForEstimation } from "../src/runtime/methods/tools-schema-token-metric.js";

const SYSTEM_SECTION = {
  name: "Identity",
  source: "identity" as const,
  injectionTarget: "system" as const,
  chars: 120,
  tokens: 40,
};
const TOOL_SECTION = {
  name: "Tool guidance",
  source: "tools" as const,
  injectionTarget: "system" as const,
  chars: 60,
  tokens: 20,
};
// meta_user section 已变成历史里的公告；分类只按请求里的真实文本计，section 本身不能再计一次。
const META_SECTION = {
  name: "Request User Context",
  source: "request_user_context" as const,
  injectionTarget: "meta_user" as const,
  chars: 9_999,
  tokens: 9_999,
};

function tool(name: string, extra: Partial<ModelToolContract> = {}): ModelToolContract {
  return {
    name,
    description: `${name} description`,
    inputSchema: { type: "object", properties: { value: { type: "string" } } },
    ...extra,
  };
}

function category(breakdown: ContextCompositionBreakdown, id: ContextCompositionCategoryId) {
  return breakdown.categories.find((item) => item.id === id)!;
}

function classifyEntries(
  entries: RuntimeMessageEntry[],
  mcs: boolean,
  tools: ModelToolContract[] = [],
  deferredToolNames?: ReadonlySet<string>,
) {
  const projection = buildProviderRequestMessages({ entries, useMidConversationSystem: mcs });
  return classifyContextComposition({
    sections: [SYSTEM_SECTION, TOOL_SECTION, META_SECTION],
    messages: projection.messages,
    originEntries: projection.originEntries,
    sourceEntries: projection.sourceEntries,
    tools,
    deferredToolNames,
  });
}

const baseEntries = (): RuntimeMessageEntry[] => [
  { message: { role: "system", content: "system prefix" } },
  systemReminderAttachmentEntry("context_prefix", "AGENTS.md instructions"),
  systemReminderAttachmentEntry("skills_listing", "- skill-a: does a"),
  systemReminderAttachmentEntry("hook_context", "Working directory: /home/dev/project"),
  systemReminderAttachmentEntry("tool_search_announcement", "Deferred tools: mcp__docs__read"),
  { message: { role: "user", content: "hello" }, metadata: { source: "real_user" } },
  { message: { role: "assistant", content: "hi" } },
];

describe("context composition classifier", () => {
  for (const mcs of [true, false]) {
    it(`puts every reminder source into reminders, MCS=${mcs}`, () => {
      const breakdown = classifyEntries(baseEntries(), mcs);

      assert.deepEqual(
        { tokens: category(breakdown, "system_prompt").tokens, chars: category(breakdown, "system_prompt").chars },
        { tokens: 40, chars: 120 },
      );
      assert.deepEqual(
        { tokens: category(breakdown, "tool_prompt").tokens, chars: category(breakdown, "tool_prompt").chars },
        { tokens: 20, chars: 60 },
      );
      const reminders = category(breakdown, "reminders");
      assert.ok(reminders.tokens > 0);
      assert.deepEqual(reminders.items.map((item) => item.name).sort(), [
        "hook_context",
        "tool_search_announcement",
      ]);
      // 指令与技能按请求里的真实公告文本计，不按 builder section 估算。
      assert.ok(category(breakdown, "meta_user_context").tokens > 0);
      assert.ok(category(breakdown, "meta_user_context").tokens < META_SECTION.tokens);
      assert.ok(category(breakdown, "skills").tokens > 0);
      const messages = category(breakdown, "messages");
      assert.deepEqual(
        messages.items.map((item) => [item.name, item.count]),
        [
          ["user", 1],
          ["assistant", 1],
        ],
      );
    });
  }

  it("puts the compact summary into compact_summary and new-turn notifications into messages", () => {
    const breakdown = classifyEntries(
      [
        {
          message: { role: "user", content: "<summary>older work</summary>" },
          metadata: { source: "queued_system_notification", compactBoundary: { boundaryId: "b1" } },
        },
        {
          message: { role: "user", content: "<task-notification>done</task-notification>" },
          metadata: { source: "queued_system_notification", inputPresentation: "task_notification" },
        },
      ],
      false,
    );

    assert.ok(category(breakdown, "compact_summary").tokens > 0);
    assert.ok(category(breakdown, "messages").tokens > 0);
    assert.equal(category(breakdown, "reminders").tokens, 0);
  });

  it("separates app__, mcp__, deferred and built-in tools", () => {
    const schemaHeavy = {
      inputSchema: {
        type: "object",
        properties: { long: { type: "string", description: "x".repeat(500) } },
      },
    };
    const breakdown = classifyEntries(
      [],
      false,
      [
        tool("Read"),
        tool("mcp__docs__search"),
        tool("app__page__click"),
        tool("mcp__docs__read", schemaHeavy),
        tool("NotebookEdit", schemaHeavy),
      ],
      new Set(["mcp__docs__read", "NotebookEdit"]),
    );

    assert.deepEqual(
      category(breakdown, "system_tool_schemas").items.map((item) => item.name),
      ["Read"],
    );
    assert.deepEqual(
      category(breakdown, "mcp_tool_schemas").items.map((item) => item.name),
      ["mcp__docs__search"],
    );
    assert.deepEqual(
      category(breakdown, "app_tool_schemas").items.map((item) => item.name),
      ["app__page__click"],
    );
    const deferred = category(breakdown, "deferred_tool_schemas");
    assert.deepEqual(
      deferred.items.map((item) => [item.name, item.toolOrigin]),
      [
        ["mcp__docs__read", "mcp"],
        ["NotebookEdit", "system"],
      ],
    );
    // 只计名字与描述：不受 schema 大小影响。
    const nameAndDescription = JSON.stringify({
      name: "NotebookEdit",
      description: "NotebookEdit description",
    });
    assert.equal(deferred.items[1]!.chars, nameAndDescription.length);
  });

  it("serializes non-deferred tools with the P5 single-source serializer", () => {
    const read = tool("Read", { readOnly: true, sideEffectScope: "none" });
    const breakdown = classifyEntries([], false, [read]);
    const item = category(breakdown, "system_tool_schemas").items[0]!;
    assert.equal(item.chars, stringifyToolContractForEstimation(read).length);
  });

  it("uses metadata items for skills and instructions without counting them twice", () => {
    const projection = buildProviderRequestMessages({
      entries: [
        systemReminderAttachmentEntry("context_prefix", "instructions"),
        systemReminderAttachmentEntry("skills_listing", "- a\n- b"),
      ],
      useMidConversationSystem: false,
    });
    const breakdown = classifyContextComposition({
      sections: [],
      messages: projection.messages,
      originEntries: projection.originEntries,
      sourceEntries: projection.sourceEntries,
      tools: [],
      skillItems: [
        { name: "a", chars: 10, tokens: 5 },
        { name: "b", chars: 10, tokens: 7 },
      ],
      instructionItems: [{ name: "/home/dev/project/AGENTS.md", chars: 100, tokens: 30 }],
    });
    const skills = category(breakdown, "skills");
    assert.deepEqual(skills.items.map((item) => item.name), ["a", "b"]);
    // 类别大小取公告真实文本（按消息口径），条目只作明细，不再累加一次。
    const listing = projection.messages.find((message) =>
      typeof message.content === "string" && message.content.includes("- a"),
    )!;
    assert.equal(
      skills.chars,
      JSON.stringify({ role: listing.role, content: listing.content }).length,
    );
    assert.deepEqual(category(breakdown, "meta_user_context").items, [
      { name: "/home/dev/project/AGENTS.md", chars: 100, tokens: 30 },
    ]);
  });

  it("projects every fine category to one of the seven ring sources", () => {
    const expected: Record<ContextCompositionCategoryId, string> = {
      system_prompt: "system_prompt",
      meta_user_context: "meta_user_context",
      skills: "skills",
      tool_prompt: "tool_prompt",
      system_tool_schemas: "system_tool_schemas",
      mcp_tool_schemas: "mcp_tool_schemas",
      app_tool_schemas: "system_tool_schemas",
      deferred_tool_schemas: "system_tool_schemas",
      reminders: "meta_user_context",
      compact_summary: "messages",
      messages: "messages",
    };
    const ringSources = new Set([
      "system_prompt",
      "meta_user_context",
      "skills",
      "tool_prompt",
      "system_tool_schemas",
      "mcp_tool_schemas",
      "messages",
    ]);
    for (const id of CONTEXT_COMPOSITION_CATEGORY_IDS) {
      assert.equal(contextCompositionUsageSource(id), expected[id]);
      assert.ok(ringSources.has(contextCompositionUsageSource(id)));
    }
    assert.equal(contextCompositionUsageSource("deferred_tool_schemas", "mcp"), "mcp_tool_schemas");

    const breakdown = classifyEntries(
      [
        ...baseEntries(),
        {
          message: { role: "user", content: "<summary>older</summary>" },
          metadata: { source: "queued_system_notification", compactBoundary: { boundaryId: "b2" } },
        },
      ],
      true,
      [
        tool("Read"),
        tool("mcp__docs__search"),
        tool("app__page__click"),
        tool("mcp__docs__read"),
        tool("NotebookEdit"),
      ],
      new Set(["mcp__docs__read", "NotebookEdit"]),
    );
    const projected = projectContextCompositionToUsageSources(breakdown);
    assert.deepEqual(
      projected.map((item) => item.source),
      [
        "system_prompt",
        "meta_user_context",
        "skills",
        "tool_prompt",
        "system_tool_schemas",
        "mcp_tool_schemas",
        "messages",
      ],
    );
    // 投影守恒：粗类别 token 之和等于细类别之和。
    const fineTotal = breakdown.categories.reduce((sum, item) => sum + item.tokens, 0);
    assert.equal(projected.reduce((sum, item) => sum + item.tokens, 0), fineTotal);
    const sumOf = (...ids: ContextCompositionCategoryId[]) =>
      ids.reduce((sum, id) => sum + category(breakdown, id).tokens, 0);
    const deferred = category(breakdown, "deferred_tool_schemas").items;
    const deferredOf = (origin: string) =>
      deferred.filter((item) => item.toolOrigin === origin).reduce((s, i) => s + i.tokens, 0);
    assert.equal(
      projected.find((item) => item.source === "meta_user_context")!.tokens,
      sumOf("meta_user_context", "reminders"),
    );
    assert.equal(
      projected.find((item) => item.source === "messages")!.tokens,
      sumOf("messages", "compact_summary"),
    );
    assert.equal(
      projected.find((item) => item.source === "system_tool_schemas")!.tokens,
      sumOf("system_tool_schemas", "app_tool_schemas") + deferredOf("system"),
    );
    assert.equal(
      projected.find((item) => item.source === "mcp_tool_schemas")!.tokens,
      sumOf("mcp_tool_schemas") + deferredOf("mcp"),
    );
  });

  it("drops zero categories, keeps the top 50 items and truncates names to 200 chars", () => {
    const longName = `Tool_${"n".repeat(400)}`;
    const tools = Array.from({ length: CONTEXT_COMPOSITION_MAX_ITEMS + 10 }, (_, index) =>
      tool(index === 0 ? longName : `Tool${index}`, {
        description: "d".repeat(index * 10),
      }),
    );
    const categories = toContextCompositionCategories(classifyEntries([], false, tools));

    assert.deepEqual(
      categories.map((item) => item.id),
      ["system_prompt", "tool_prompt", "system_tool_schemas"],
    );
    const toolsCategory = categories.find((item) => item.id === "system_tool_schemas")!;
    assert.equal(toolsCategory.items!.length, CONTEXT_COMPOSITION_MAX_ITEMS);
    const tokens = toolsCategory.items!.map((item) => item.tokens);
    assert.deepEqual(tokens, [...tokens].sort((left, right) => right - left));
    // 最大的 50 个工具都在，最小的 10 个被丢掉。
    assert.equal(toolsCategory.items!.at(0)!.name, `Tool${CONTEXT_COMPOSITION_MAX_ITEMS + 9}`);
    assert.equal(toolsCategory.items!.some((item) => item.name === "Tool1"), false);

    const withLongName = toContextCompositionCategories({
      categories: [
        {
          id: "system_tool_schemas",
          chars: 10,
          tokens: 5,
          items: [{ name: longName, chars: 10, tokens: 5 }],
        },
      ],
    });
    assert.equal(withLongName[0]!.items![0]!.name.length, CONTEXT_COMPOSITION_MAX_ITEM_NAME_CHARS);
    assert.ok(longName.startsWith(withLongName[0]!.items![0]!.name));
  });

  it("falls back to sourceEntries and message shape when originEntries is absent", () => {
    const projection = buildProviderRequestMessages({
      entries: baseEntries(),
      useMidConversationSystem: false,
    });
    const withOrigins = classifyContextComposition({
      sections: [SYSTEM_SECTION, TOOL_SECTION, META_SECTION],
      messages: projection.messages,
      originEntries: projection.originEntries,
      sourceEntries: projection.sourceEntries,
      tools: [],
    });
    const withoutOrigins = classifyContextComposition({
      sections: [SYSTEM_SECTION, TOOL_SECTION, META_SECTION],
      messages: projection.messages,
      sourceEntries: projection.sourceEntries,
      tools: [],
    });
    // 无合并场景下代表条目与全部来源等价（守恒兜底）。
    assert.equal(
      withOrigins.categories.reduce((sum, item) => sum + item.tokens, 0),
      withoutOrigins.categories.reduce((sum, item) => sum + item.tokens, 0),
    );
  });
});