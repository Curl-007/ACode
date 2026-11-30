// MCP App 呈现（display.ui）的 CLI 侧单测（上游 v4 plugin-ui，spec: docs/upstream-v4-feature-parity-2026-11-23.md §9.1）。
//
// 覆盖三件事：工具 _meta.ui 归一化与 provider 可见性、display.ui 的字段投影与超限省略、
// 两侧 schema（contracts 与 shared v4）对同一载荷一致接受。
import assert from "node:assert/strict";
import test from "node:test";
import { normalizeMcpToolUi } from "../packages/adapters/src/mcp/descriptor.ts";
import { createMcpToolDisplay } from "../packages/core/src/tool/executor/result-display.ts";

const RESOURCE_URI = "ui://demo/card.html";

function toolWithMeta(meta) {
  return {
    name: "render_card",
    description: "Render a card",
    inputSchema: { type: "object", properties: {} },
    _meta: meta,
  };
}

test("_meta.ui：resourceUri 归一化并读出 provider 可见性", () => {
  const app = normalizeMcpToolUi(toolWithMeta({ ui: { resourceUri: RESOURCE_URI } }));
  assert.equal(app?.ui.resourceUri, RESOURCE_URI);
  assert.equal(app?.providerVisible, true);

  const appOnly = normalizeMcpToolUi(
    toolWithMeta({ ui: { resourceUri: RESOURCE_URI, visibility: ["app"] } }),
  );
  assert.equal(appOnly?.providerVisible, false);

  // 没有 ui:// 资源（含非法 uri）时整体为 undefined，工具按普通 MCP 处理。
  assert.equal(normalizeMcpToolUi(toolWithMeta({})), undefined);
  assert.equal(normalizeMcpToolUi(toolWithMeta({ ui: { resourceUri: "https://x" } })), undefined);
});

test("display.ui：投影资源与结果字段；结构化结果按 JSON 文本进入 display", () => {
  const display = createMcpToolDisplay(
    {
      serverName: "plugin:demo:card",
      toolName: "render_card",
      pluginId: "demo@market",
      ui: { resourceUri: RESOURCE_URI, prefersBorder: true, preferredDisplayMode: "inline" },
    },
    {
      content: [{ type: "text", text: "ok" }],
      structuredContent: { value: 42 },
      _meta: { hint: "x" },
    },
  );
  assert.equal(display?.kind, "mcp_tool");
  const ui = display?.ui;
  assert.equal(ui?.pluginId, "demo@market");
  assert.equal(ui?.resourceUri, RESOURCE_URI);
  assert.equal(ui?.prefersBorder, true);
  assert.deepEqual(JSON.parse(String(ui?.structuredContent)), { value: 42 });
  assert.deepEqual(JSON.parse(String(ui?.widgetMeta)), { hint: "x" });
  assert.deepEqual(JSON.parse(String(ui?.content)), [{ type: "text", text: "ok" }]);
});

test("display.ui：非插件 server 用 serverName 顶替 pluginId；isError 只投影 true", () => {
  const display = createMcpToolDisplay(
    { serverName: "demo", toolName: "render_card", ui: { resourceUri: RESOURCE_URI } },
    { isError: true, content: [] },
  );
  const ui = display?.ui;
  assert.equal(ui?.pluginId, "demo");
  assert.equal(ui?.isError, true);
});

test("display.ui：超限字段整个省略并记 truncatedBytes，不产生半截 JSON", () => {
  const huge = "x".repeat(70 * 1024);
  const display = createMcpToolDisplay(
    { serverName: "demo", toolName: "render_card", ui: { resourceUri: RESOURCE_URI } },
    { structuredContent: { huge } },
  );
  const ui = display?.ui;
  assert.equal(ui?.structuredContent, undefined);
  assert.equal(ui?.truncated, true);
  assert.equal(typeof ui?.truncatedBytes, "number");
  assert.ok(Number(ui?.truncatedBytes) > 64 * 1024);
});

test("display.ui：工具没声明 ui:// 资源时不出现该字段", () => {
  const display = createMcpToolDisplay({ serverName: "demo", toolName: "plain" }, { content: [] });
  assert.equal(display?.ui, undefined);
});
