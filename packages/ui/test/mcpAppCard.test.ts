// MCP App 卡片呈现的 UI 侧单测（上游 v4 plugin-ui，spec: docs/upstream-v4-feature-parity-2026-11-23.md §9.1）。
//
// 钉的是「什么时候画插件卡片」的判据：display.ui 合法且带 ui:// 资源才画；旧快照、缺字段、
// 非法 JSON 一律回退普通 MCP 卡片，不伪造页面。
import assert from "node:assert/strict";
import test from "node:test";
import {
  parseJsonText,
  readPluginUiPresentation,
} from "../src/plugin-ui/domain/readPluginUiPresentation.js";

const RESOURCE_URI = "ui://demo/card.html";

const rawWithUi = (ui: unknown, extra: Record<string, unknown> = {}) => ({
  display: { kind: "mcp_tool", serverName: "plugin:demo:card", toolName: "render_card", ui, ...extra },
});

test("display.ui 合法时读出呈现，并带上 serverName", () => {
  const presentation = readPluginUiPresentation(
    rawWithUi({ pluginId: "demo@market", resourceUri: RESOURCE_URI, prefersBorder: true }),
  );
  assert.equal(presentation?.serverName, "plugin:demo:card");
  assert.equal(presentation?.pluginId, "demo@market");
  assert.equal(presentation?.resourceUri, RESOURCE_URI);
  assert.equal(presentation?.prefersBorder, true);
});

test("缺 display / 非 mcp_tool / 非法 ui 都按无呈现处理", () => {
  assert.equal(readPluginUiPresentation(null), null);
  assert.equal(readPluginUiPresentation({}), null);
  assert.equal(readPluginUiPresentation({ display: { kind: "file_diff" } }), null);
  assert.equal(
    readPluginUiPresentation({ display: { kind: "mcp_tool", serverName: "x" } }),
    null,
  );
  // resourceUri 不是 ui:// 时 shared schema 拒绝，整块按无 UI 处理。
  assert.equal(
    readPluginUiPresentation(rawWithUi({ pluginId: "demo", resourceUri: "https://x" })),
    null,
  );
});

test("parseJsonText：合法 JSON 解析，非法或缺席返回 undefined", () => {
  assert.deepEqual(parseJsonText('{"a":1}'), { a: 1 });
  assert.deepEqual(parseJsonText("[1,2]"), [1, 2]);
  assert.equal(parseJsonText("{bad"), undefined);
  assert.equal(parseJsonText(""), undefined);
  assert.equal(parseJsonText(undefined), undefined);
});
