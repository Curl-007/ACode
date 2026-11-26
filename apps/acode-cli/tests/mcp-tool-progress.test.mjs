// MCP 进度事件铸造与投影折叠（spec: apps/acode-cli/specs/mcp-tool-progress.md）。
// 两个纯函数直测：不连 MCP server、不碰 session store。
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isMcpProgressTarget,
  projectMcpToolProgress,
} from "../packages/bootstrap/dist/acode-protocol-v4/product-projection-bash-progress.js";
import { SessionEventType } from "../packages/contracts/dist/events/session-event-type.js";

const NOW = 1_700_000_000_000;

function mcpRow(overrides = {}) {
  return {
    kind: "toolCall",
    rowId: 1,
    toolCallId: "call-1",
    toolName: "mcp__srv__index",
    status: "running",
    inputText: "",
    display: { kind: "mcp_tool", toolName: "index" },
    ...overrides,
  };
}

function progressEvent(payload) {
  return {
    type: SessionEventType.ToolCallProgress,
    timestamp: new Date(NOW),
    payload: { toolCallId: "call-1", toolName: "mcp__srv__index", ...payload },
  };
}

test("带 total 时折成 fraction，并保留 total 与 message", () => {
  const deltas = projectMcpToolProgress(progressEvent({ progress: 3, total: 10, message: "indexing" }), mcpRow());
  assert.equal(deltas.length, 1);
  const row = deltas[0].row;
  assert.equal(row.progress.fraction, 0.3);
  assert.equal(row.progress.total, 10);
  assert.equal(row.progress.message, "indexing");
  assert.equal(row.progress.updatedAt, NOW);
});

test("缺 total 时不填 fraction（UI 画不确定态，不是 0%）", () => {
  const deltas = projectMcpToolProgress(progressEvent({ progress: 5 }), mcpRow());
  assert.equal(deltas.length, 1);
  assert.equal("fraction" in deltas[0].row.progress, false);
  assert.equal("total" in deltas[0].row.progress, false);
});

test("total 为 0 或负数时不填 fraction，不产生除零", () => {
  for (const total of [0, -3]) {
    const deltas = projectMcpToolProgress(progressEvent({ progress: 5, total }), mcpRow());
    assert.equal(deltas.length, 1);
    assert.equal("fraction" in deltas[0].row.progress, false, `total=${total}`);
  }
});

test("progress 超过 total 时 fraction 夹到 1", () => {
  const deltas = projectMcpToolProgress(progressEvent({ progress: 99, total: 10 }), mcpRow());
  assert.equal(deltas[0].row.progress.fraction, 1);
});

test("只接运行中的 MCP 行：终态、后台、非 MCP 行一律不接", () => {
  const event = progressEvent({ progress: 1, total: 2 });
  assert.deepEqual(projectMcpToolProgress(event, mcpRow({ status: "success" })), []);
  assert.deepEqual(projectMcpToolProgress(event, mcpRow({ backgrounded: true })), []);
  assert.deepEqual(projectMcpToolProgress(event, mcpRow({ display: { kind: "cua" } })), []);
  assert.deepEqual(projectMcpToolProgress(event, undefined), []);
  // 非进度事件不接。
  assert.deepEqual(
    projectMcpToolProgress({ ...event, type: SessionEventType.ToolCallStarted }, mcpRow()),
    [],
  );
});

test("payload 没有 progress 字段时（纯 Bash 形状）不接", () => {
  const deltas = projectMcpToolProgress(
    progressEvent({ outputPreview: { lines: ["x"] } }),
    mcpRow(),
  );
  assert.deepEqual(deltas, []);
});

test("isMcpProgressTarget 只认运行中、非后台的 mcp_tool 行", () => {
  assert.equal(isMcpProgressTarget(mcpRow()), true);
  assert.equal(isMcpProgressTarget(mcpRow({ status: "error" })), false);
  assert.equal(isMcpProgressTarget(mcpRow({ backgrounded: true })), false);
  assert.equal(isMcpProgressTarget(mcpRow({ display: undefined })), false);
  assert.equal(isMcpProgressTarget(undefined), false);
});
