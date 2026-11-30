# MCP App 卡片 / 插件 UI 宿主面（首版）

上游 v4 `plugin-ui/`（72 文件）在本仓的首批落地面。本文只描述**已实现**的部分，以及明确不做的部分与理由。

## 1. 产品规则

- MCP server 的工具在 `tools/list` 的 `_meta.ui` 里声明 `ui://` 资源时，该工具的结果在聊天区画成**插件卡片**：卡片里跑插件自己的 HTML 页面，页面拿工具入参与结果自行渲染。
- 没有 `ui://` 资源的工具、旧快照（display 缺失或校验不过）、Web 端（没有沙箱平台端口）、草稿会话（没有 sessionId）一律回退普通 MCP 卡片——不伪造页面。
- 页面资源取不到（server 断开、资源不存在、mimeType 不在白名单）时卡片显示「此应用不可用」，不显示空白页。

## 2. 状态所有者

| 事实 | 所有者 | 说明 |
|---|---|---|
| 工具是否声明 `ui://` 资源 | CLI（`McpToolDescriptor.ui`） | adapter 在 `tools/list` 时用 `normalizeMcpToolUiMeta` 归一化 `_meta.ui` |
| 呈现投影（`display.ui`） | CLI（`createMcpToolDisplayUi`） | 资源 uri、呈现偏好、结构化结果 JSON 文本；结果侧与调用侧都投影 |
| `ui://` 资源 HTML | CLI（`v4/mcp/readResource`） | 会话级只读，server 必须是本会话已配置的 server；mimeType 白名单与 8 MiB 上限来自 shared |
| 沙箱页面（iframe/webview） | Renderer（`pluginUiCardPage` + 页面 owner 注册表） | 与 Gen UI 共用同一承载面；Main 的沙箱注册表是生命周期 owner |
| 卡片布局锚点 | 卡片组件（`McpAppCard`） | 只注册锚点，卡片卸载不销毁页面实例 |

事件顺序：工具行出现 → 读 `display.ui` → 取资源 HTML（v4）→ 登记沙箱 → 挂载承载面 → `ui/initialize` 握手 → 投喂 tool-input / tool-result。

## 3. 接口

- `@acode/shared/acode-protocol-v4`：`v4/mcp/readResource`（`v4McpReadResourceParamsSchema` / `v4McpReadResourceResultSchema`）；`toolCallDisplaySchema` / `toolResultDisplaySchema` 的 `mcp_tool` 成员新增 `ui`。
- `@acode/contracts`：`mcpToolDisplayUiPayloadSchema`（与 shared `mcpToolDisplayUiSchema` 逐字段同形）；`McpToolDescriptor.ui`。
- `@acode/services`：`acodeAgentService.readMcpAppResource({ sessionId, serverName, uri, …workspace })`。
- `@acode/ui`：`readPluginUiPresentation`、`useMcpAppCard`、`McpAppCard`、`pluginUiCardPage`（`acquireMcpAppCardPage`）。

## 4. ACode 适配差异（Modified by ACode）

1. **页面回调面未开**：上游有 `pluginUiBridgeService`（`mcp/uiCallTool`、`mcp/uiReadResource`、resources 订阅、sampling、updateModelContext、downloadFile、follow-up 消息）。本仓没有该服务，宿主面首版**不声明**这些能力（`hostCapabilities` 只有 `openLinks` / `logging`），页面按能力降级为只读展示；页面发起的 `tools/call` 会被 SDK 拒绝。
2. **承载面复用 Gen UI 的 sandbox 页**：`prepareSandbox` 走 `IGenUiService`（`contentKind: "gen-ui"`），不新增沙箱内容类型；页面 HTML 直接来自 MCP 资源，不走 Gen UI 文档目录。这是首版最小面：MCP App 专属的 `contentKind`、资源级 CSP/权限透传（`csp` / `permissions` / `heightHint` / `minFrameHeight`）留待插件 UI 桥。
3. **不做**：`PluginUiSidePane`（侧栏面板与 `ui.surfaces[]` 清单）、`PluginUiFollowUpDialogHost`（页面发起后续消息）、`PluginUiModelContextChip`（页面模型上下文）、`PluginUiLauncherItems`（启动页入口）、工具卡「固定/展开」与「最近三回合自动展开」策略、面板投喂（surface feed）。
4. `ui.visibility` 不含 `"model"` 的工具仍注册（复用 handler 与元数据），但不进 provider 工具表（`providerVisible: false`）——插件页面的 `tools/call` 后续批才有通路，现阶段这类工具对模型不可见。

## 5. 验收场景

1. `_meta.ui` 归一化：合法 `ui://` 得到 descriptor；非法 uri / 无 ui 返回 undefined；`visibility: ["app"]` → provider 不可见。
2. `display.ui` 投影：插件 server 用 pluginId，非插件 server 用 serverName；`structuredContent` / `_meta` / `content` 以 JSON 文本投影；超限字段整个省略并记 `truncatedBytes`；`isError` 只投影 true。
3. 呈现读取：display 缺失、kind 非 `mcp_tool`、ui 校验失败、`resourceUri` 非 `ui://` 都回退普通卡片。
4. 资源读取（v4 `mcp/readResource`）：uri 非 `ui://` 拒绝；server 不在本会话配置里拒绝；mimeType 不在白名单拒绝；资源读取失败回空表。

测试：`apps/acode-cli/tests/mcp-app-display.test.mjs` 5 例；`packages/ui/test/mcpAppCard.test.ts` 3 例。
