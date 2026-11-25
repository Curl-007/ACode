// B1-d 剩余批协议单测（上游 v4，spec: apps/acode-cli/specs/extension-host-port.md §10 B1-d）。
// 覆盖：mention 查询入参/结果状态机、plugin-host-queries 线格式边界、workbench.startDraft 预填约束。
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MENTION_ITEMS_ERROR_CODES,
  mentionItemsResultSchema,
  provideMentionItemsInputSchema,
} from "../src/extension-host/index.js";
import {
  ACODE_PLUGIN_MENTION_LIMITS,
  ACODE_PLUGIN_READ_USER_OPTIONS_ERROR_CODES,
  acodePluginMentionItemsSchema,
  acodePluginQueryErrorDataSchema,
  acodePluginsMentionItemsParamsSchema,
  acodePluginsReadUserOptionsResultSchema,
} from "../src/plugin-host-queries/index.js";
import { workbenchStartDraftInputSchema } from "../src/extension-host/index.js";

const workspace = { workspacePath: "/w", workspaceIdentity: "id:1" } as never;

test("mention 查询入参：query 可空串、seq 非负、scope 走 resolvedScope", () => {
  const input = provideMentionItemsInputSchema.parse({
    entry: "acme/thing",
    query: "",
    scope: { kind: "session", workspace, sessionId: "s1" },
    seq: 0,
  });
  assert.equal(input.query, "");
  assert.equal(input.seq, 0);
  assert.throws(() =>
    provideMentionItemsInputSchema.parse({
      entry: "acme/thing",
      query: "",
      scope: { kind: "session", workspace, sessionId: "s1" },
      seq: -1,
    }),
  );
  // query 上限来自 plugin-host-queries 的 limits，两处不能漂移。
  assert.throws(() =>
    provideMentionItemsInputSchema.parse({
      entry: "acme/thing",
      query: "x".repeat(ACODE_PLUGIN_MENTION_LIMITS.queryMaxChars + 1),
      scope: { kind: "app" },
      seq: 1,
    }),
  );
});

test("mention 结果三态：ok 带候选项、unsupported 无负载、error 只带码", () => {
  const ok = mentionItemsResultSchema.parse({
    seq: 3,
    status: "ok",
    items: [{ id: "a", label: "A", insertText: "@A" }],
  });
  assert.equal(ok.status, "ok");
  assert.equal(mentionItemsResultSchema.parse({ seq: 4, status: "unsupported" }).status, "unsupported");
  const error = mentionItemsResultSchema.parse({
    seq: 5,
    status: "error",
    code: MENTION_ITEMS_ERROR_CODES.hostUnavailable,
  });
  assert.equal(error.status, "error");
  // error 必须带码，Renderer 只按码分支。
  assert.throws(() => mentionItemsResultSchema.parse({ seq: 6, status: "error" }));
  // ok 不能混入 error 字段。
  assert.throws(() =>
    mentionItemsResultSchema.parse({ seq: 7, status: "ok", items: [], code: "x" }),
  );
});

test("候选项 schema：insertText 必填且非空，最多 50 项", () => {
  assert.throws(() => acodePluginMentionItemsSchema.parse([{ id: "a", label: "A" }]));
  assert.throws(() =>
    acodePluginMentionItemsSchema.parse(
      Array.from({ length: ACODE_PLUGIN_MENTION_LIMITS.maxItems + 1 }, (_, i) => ({
        id: `i${i}`,
        label: `L${i}`,
        insertText: "@",
      })),
    ),
  );
});

test("plugins/mentionItems 参数：sessionId/pluginId/tool 必填，query 可空", () => {
  const params = acodePluginsMentionItemsParamsSchema.parse({
    sessionId: "s1",
    pluginId: "acme",
    tool: "search",
    query: "",
  });
  assert.equal(params.query, "");
  assert.throws(() =>
    acodePluginsMentionItemsParamsSchema.parse({ sessionId: " ", pluginId: "acme", tool: "s", query: "" }),
  );
});

test("readUserOptions 结果只收标量值；错误 data 只有 code", () => {
  const result = acodePluginsReadUserOptionsResultSchema.parse({
    values: { a: "x", b: 1, c: true },
  });
  assert.deepEqual(result.values, { a: "x", b: 1, c: true });
  assert.throws(() =>
    acodePluginsReadUserOptionsResultSchema.parse({ values: { a: { nested: true } } }),
  );
  assert.equal(
    acodePluginQueryErrorDataSchema.parse({
      code: ACODE_PLUGIN_READ_USER_OPTIONS_ERROR_CODES.pluginNotFound,
    }).code,
    "plugin_not_found",
  );
});

test("workbench.startDraft：空白文字被拒，workspace 可省略", () => {
  assert.deepEqual(workbenchStartDraftInputSchema.parse({ text: "hi" }), { text: "hi" });
  assert.throws(() => workbenchStartDraftInputSchema.parse({ text: "   " }));
  assert.throws(() =>
    workbenchStartDraftInputSchema.parse({ text: "x".repeat(4001) }),
  );
  const withWorkspace = workbenchStartDraftInputSchema.parse({ text: "hi", workspace });
  assert.ok(withWorkspace.workspace);
});
