// MCP 工具进度：协议 schema + UI 接线 + 适配器透传
// （spec: apps/acode-cli/specs/mcp-tool-progress.md）。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { toolProgressSchema } from "@acode/shared/acode-protocol-v4";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

test("toolProgressSchema：MCP 三字段齐全，bytes 不再必填", () => {
  // MCP 进度没有字节数；bytes 若必填，整块 progress 会被 schema 剥掉。
  const parsed = toolProgressSchema.safeParse({
    fraction: 0.3,
    total: 10,
    message: "indexing",
    updatedAt: 1_700_000_000_000,
  });
  assert.equal(parsed.success, true);
  // Bash 输出进度的旧形状继续可用。
  assert.equal(
    toolProgressSchema.safeParse({ bytes: 1024, previewLine: "ok", updatedAt: 1 }).success,
    true,
  );
  // fraction 上界被约束。
  assert.equal(
    toolProgressSchema.safeParse({ fraction: 1.5, updatedAt: 1 }).success,
    false,
  );
  // message 上限 200。
  assert.equal(
    toolProgressSchema.safeParse({ message: "x".repeat(201), updatedAt: 1 }).success,
    false,
  );
});

test("进度条组件：determinate 用 fraction，缺 fraction 走 indeterminate 扫光", () => {
  const source = read("../src/ToolCallBlocks/ToolCallProgressIndicator.tsx");
  assert.match(source, /data-testid=\{TID_TOOL_CALL_PROGRESS\}/u);
  assert.match(source, /fraction !== undefined \? \{ "data-fraction": fraction\.toFixed\(3\) \}/u);
  assert.match(source, /tool-call-progress-indeterminate/u);
  // message 只在有时渲染。
  assert.match(source, /\{progress\.message \?/u);
});

test("扫光动画有 prefers-reduced-motion 与应用内 reduce 双闸", () => {
  const styles = read("../src/styles.css");
  assert.match(styles, /@keyframes tool-call-progress-indeterminate/u);
  assert.match(
    styles,
    /@media \(prefers-reduced-motion: reduce\) \{\s*\.tool-call-progress-indeterminate \{\s*animation: none;/u,
  );
  assert.match(
    styles,
    /\[data-acode-reduce-motion="reduce"\] \.tool-call-progress-indeterminate \{\s*animation: none;/u,
  );
});

test("MCP 渲染器：运行中读进度，终态不显示", () => {
  const source = read("../src/ToolCallBlocks/renderers/mcp.tsx");
  assert.match(source, /toolCall\.status === "in_progress" \? readToolCallProgress\(toolCall\.raw\)/u);
  assert.match(source, /<ToolCallProgressIndicator progress=\{progress\} \/>/u);
});

test("适配器把 row.progress 透传进 raw（renderer 的读取面）", () => {
  const adapter = read("../src/v4/toolCallRowAdapter.ts");
  assert.match(adapter, /\.\.\.\(row\.progress \? \{ progress: row\.progress \} : \{\}\)/u);
});
