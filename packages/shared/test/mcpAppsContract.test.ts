// B5 MCP Apps 协议包测试（上游 v4，spec: apps/acode-cli/specs/extension-host-port.md §10）。
// 覆盖：工具 `_meta` 归一化（资源 URI 优先级、CSP origin 白名单、面板 id）、
// 资源 `_meta` 归一化（权限四键、CSP 放宽）、App 工具描述符归一化与模型侧命名。
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildMcpAppsClientCapabilities,
  buildMcpAppsIframeAllow,
  MCP_APPS_EXTENSION_ID,
  MCP_APPS_RESOURCE_MIME_TYPE,
  normalizeMcpAppResourceMeta,
  normalizeMcpAppsAppTools,
  normalizeMcpToolUiMeta,
  normalizeCspOrigin,
  buildMcpAppsAppToolModelName,
} from "../src/mcp-apps/index.js";

test("客户端能力：声明 ui 扩展与资源 mime", () => {
  assert.deepEqual(buildMcpAppsClientCapabilities(), {
    extensions: { [MCP_APPS_EXTENSION_ID]: { mimeTypes: [MCP_APPS_RESOURCE_MIME_TYPE] } },
  });
});

test("工具 _meta：resourceUri 三处来源优先级与非法即整体丢弃", () => {
  assert.equal(normalizeMcpToolUiMeta({}), null);
  assert.equal(normalizeMcpToolUiMeta({ ui: { resourceUri: "https://x" } }), null);
  assert.deepEqual(normalizeMcpToolUiMeta({ ui: { resourceUri: "ui://a/b" } }), {
    resourceUri: "ui://a/b",
    visibility: ["model", "app"],
  });
  // 弃用扁平键与 openai 别名兜底。
  assert.equal(
    normalizeMcpToolUiMeta({ "ui/resourceUri": "ui://legacy" })?.resourceUri,
    "ui://legacy",
  );
  assert.equal(
    normalizeMcpToolUiMeta({ "openai/outputTemplate": "ui://openai" })?.resourceUri,
    "ui://openai",
  );
  // 可见性只认 model/app；空数组回落默认。
  assert.deepEqual(normalizeMcpToolUiMeta({ ui: { resourceUri: "ui://a", visibility: [] } })?.visibility, [
    "model",
    "app",
  ]);
  assert.deepEqual(
    normalizeMcpToolUiMeta({ ui: { resourceUri: "ui://a", visibility: ["app", "bogus"] } })?.visibility,
    ["app"],
  );
});

test("CSP origin：只放行 https/wss 与回环 http/ws，带凭据或路径一律拒绝", () => {
  assert.equal(normalizeCspOrigin("https://api.example.com/"), "https://api.example.com");
  assert.equal(normalizeCspOrigin("http://127.0.0.1:8787/"), "http://127.0.0.1:8787");
  assert.equal(normalizeCspOrigin("http://localhost/"), null);
  assert.equal(normalizeCspOrigin("https://user:pw@api.example.com/"), null);
  assert.equal(normalizeCspOrigin("https://api.example.com/path"), null);
  assert.equal(normalizeCspOrigin("https://api.example.com/?q=1"), null);
});

test("资源 _meta：权限四键按固定顺序、CSP 放宽只认布尔 true", () => {
  const meta = normalizeMcpAppResourceMeta({
    ui: {
      permissions: { clipboardWrite: {}, camera: {}, bogus: {} },
      prefersBorder: true,
    },
    "acode/csp": { unsafeEval: true, wasmUnsafeEval: false },
  });
  assert.deepEqual(meta, {
    prefersBorder: true,
    cspRelaxations: { unsafeEval: true },
    permissions: ["camera", "clipboardWrite"],
  });
  assert.equal(normalizeMcpAppResourceMeta({}), null);
  // 面板 id 非法即丢弃，不报错。
  assert.equal(
    normalizeMcpToolUiMeta({ ui: { resourceUri: "ui://a", surface: "bad id!" } })?.surface,
    undefined,
  );
});

test("iframe allow：按规范顺序拼接，未声明返回空串", () => {
  assert.equal(buildMcpAppsIframeAllow(undefined), "");
  assert.equal(buildMcpAppsIframeAllow(["clipboardWrite", "camera"]), "camera; clipboard-write");
});

test("App 工具：非法与重复项跳过，超限只取前 50；模型名加前缀并清洗", () => {
  const { tools, skipped } = normalizeMcpAppsAppTools([
    { name: "ok", inputSchema: { type: "object" } },
    { name: "ok", inputSchema: { type: "object" } },
    { name: "bad", inputSchema: { type: "array" } },
    {},
  ]);
  assert.deepEqual(tools.map((tool) => tool.name), ["ok"]);
  assert.deepEqual(skipped.map((item) => item.reason).sort(), ["duplicate", "invalid", "schema type must be object"].sort());
  assert.equal(buildMcpAppsAppToolModelName("my server", "do.it"), "app__my_server__do_it");
});
