# MCP 工具进度（notifications/progress → 工具行进度条）

> 状态：**已落地（2026-11-26）**
> 上游参照：zai-org/ZCode v4.0.0（`a4b44451`，Apache-2.0）
> `apps/zcode-cli/packages/adapters/src/mcp/index.ts` 的 `onprogress` 透传 +
> `core/src/mcp/index.ts` 的 `createMcpProgressEvent` + `ui/src/ToolCallProgressIndicator.tsx`
> 关联：`docs/upstream-v4-feature-parity-2026-11-23.md` §9.1 第 4 项

## 1. 产品规则

- MCP server 通过 `notifications/progress` 上报进度时，工具摘要行显示**细进度条**：
  有 `total` 画确定态（百分比宽度），没有就画不确定态扫光；`message` 跟在后面。
- 只在工具**运行中**（`status === "in_progress"`）显示；终态由投影清除，不留残影。
- 进度事件同时**重置调用超时**（`resetTimeoutOnProgress: true`）：长任务只要持续上报就不会被
  `timeoutMs` 打断。这是 MCP 规范行为，与进度展示是同一处接线。
- server 不上报进度时，行为与之前完全一致（无进度条，不占位）。
- 进度是**纯展示**：不改工具状态、不改结果、不影响权限判定。

## 2. 数据归属与接口

| 层 | 位置 | 改动 |
|---|---|---|
| MCP SDK 透传 | `adapters/src/mcp/index.ts` 的 `callToolOnClientInner` | 新增可选 `onProgress` 参数，转发给 SDK 的 `onprogress` |
| 端口契约 | `contracts/src/interfaces/mcp-tools.port.ts` 的 `McpCallToolOptions` | 新增 `onProgress?: (progress: { progress: number; total?: number; message?: string }) => void` |
| 事件载荷 | `contracts/src/events/session-event-tool.ts` 的 `ToolCallProgressPayload` | 新增 `progress` / `total` / `message` 三个可选字段 |
| 事件铸造 | `core/src/mcp/index.ts` | 有 `context.emitEvent` 时把进度包成 `ToolCallProgress` 事件 |
| 投影 | `bootstrap/src/acode-protocol-v4/product-projection-bash-progress.ts` | 新增 MCP 分支：把 `progress`/`total`/`message` 折成 `row.progress` |
| 协议 | `shared/src/acode-protocol-v4/toolDisplay.ts` 的 `toolProgressSchema` | 新增 `fraction` / `total` / `message`；`bytes` 由必填改可选 |
| UI | `ui/src/ToolCallBlocks/renderers/mcp.tsx` + `ToolCallProgressIndicator.tsx` | 运行中读 `row.progress` 渲染进度条 |

事件顺序：

```
MCP server ──notifications/progress──► SDK onprogress
  └─► adapters onProgress（透传 progress/total/message）
        └─► core: createMcpProgressEvent → SessionEvent(ToolCallProgress)
              └─► bootstrap: projectToolActivity → row.progress = { fraction, total?, message? }
                    └─► UI: 摘要行细进度条（运行中）
```

`fraction` 由 `total > 0` 时算 `progress / total` 得到，夹到 `[0, 1]`；`total` 缺失或 ≤ 0 时
不填 `fraction`（UI 画不确定态）。`bytes` 改可选是因为 MCP 进度没有字节数——Bash 输出进度仍带。

## 3. 与上游的差异

- 上游 `createMcpProgressEvent` 住在 `core/src/mcp/index.ts`；本仓同样放在该文件内（私有函数，
  不新增导出面）。
- 上游 `toolProgressSchema` 的 `bytes` 已是可选；本仓原本必填，本批一并放开（MCP 进度没有字节数）。
- 上游 UI 的进度条组件独立成 `ToolCallProgressIndicator.tsx`；本仓同样独立成文件，
  只在 `mcp.tsx` 挂载（Bash 走既有的 `outputPreview` 预览路径，不共用）。
- 本仓没有上游的 `resetTimeoutOnProgress` 之外的 MCP 超时语义改动。

## 4. 验收场景

1. server 上报 `{progress: 3, total: 10, message: "indexing"}` → 摘要行 30% 确定态进度条 + 「indexing」。
2. server 上报 `{progress: 5}`（无 total）→ 不确定态扫光，无百分比。
3. server 不上报 → 与改动前一致，无进度条。
4. 工具进入终态（completed / failed / stopped）→ 进度条消失。
5. 进度持续上报时，超过 `timeoutMs` 不被打断。
6. `total: 0` 或负数 → 不填 `fraction`，走不确定态（不产生除零或负数宽度）。

自动化覆盖：`packages/ui/test/toolCallProgress.test.ts`（协议 schema + UI 源码接线）、
`apps/acode-cli/tests/mcp-tool-progress.test.mjs`（事件铸造与投影折叠，纯函数）。
