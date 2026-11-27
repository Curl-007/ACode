# 会话工具卡（ListSessions / ReadSession / SendToSession / WaitSessions）

> 状态：**已落地（2026-11-27）**
> 上游参照：zai-org/ZCode v4.0.0（`a4b44451`，Apache-2.0）
> `ui/src/ToolCallBlocks/session/`（`session.tsx` 292 行 + `ToolDetailSection.tsx` 63 行 + contract）
> 关联：`docs/upstream-v4-feature-parity-2026-11-23.md` §9.1「session fleet 工具卡」

## 1. 产品规则

- 四个会话工具的调用卡从「裸 JSON 兜底」改为结构化摘要 + 可折叠详情：
  `ListSessions`、`ReadSession`、`SendToSession`、`WaitSessions`。
- 摘要行：工具类别名 + 主文案 + 状态词。主文案按工具取（见 §3）。
- 详情区按工具展开为若干分区（`ToolDetailSection`）：目标会话、消息原文、会话列表、
  消息历史、等待操作、结果、错误、搜索覆盖、更多结果。
- 每个分区右上角有复制按钮（复制该分区纯文本），复制失败给 `role="status"` 提示。
- **tool call 是唯一数据源**：不调服务、不缓存跨会话标题、不复制业务状态。
- 工具失败优先：`status === "failed"` 或 `errorText` 存在时，状态词显示失败、详情只给错误分区。

## 2. 数据归属与接口

| 数据 | 来源 |
|---|---|
| 工具名 | `toolCall.toolName ?? toolCall.kind` |
| 输入 | `toolCall.input`（字符串时先 `JSON.parse`） |
| 输出 | `toolCall.output`；缺失时回退 `record(toolCall.raw).rawOutput` |
| 大字段裁剪 | `ToolSnapshotFieldNotice` + `context.onLoadFullToolCallFields` |
| 布局与折叠 | `ToolLayout`（折叠态由它持有） |

`ToolDetailSection` 只持有剪贴板反馈状态。

## 3. 各工具的主文案与状态词

| 工具 | 主文案 | 状态词 |
|---|---|---|
| `ListSessions` | `found {count}`；失败时回退 `input.title` | 运行中 / 失败 / 已拒绝 / 已停止 |
| `SendToSession` | 目标会话标题或短 id | 按 `admission`/`delivery` 组合：`rejected` / `queued` / `accepted` |
| `WaitSessions` | 等待的会话数 `count {count}` | `waitEnded` / `timedOut` / `cancelled` / `unknown` |
| `ReadSession` | 目标会话标题或短 id | 结果文本时 `textResult`，否则无 |

`SendToSession` 的 completed **不**代表目标会话处理了消息：admission 与 delivery 是业务回执，
必须分别表达（spec 上游 CONTRACT.md 同款约束）。

## 4. 与上游的差异（重要）

### 4.1 同名工具在两套实现下输出字段不同

ACode 的 CLI 有两族会话工具，共用 `ListSessions` / `SendToSession` 两个名字：

| 族 | 注册条件 | 输出字段 |
|---|---|---|
| **fleet**（`core/src/tool/handlers/*`） | 无绑定时的默认实现（7 个工具） | snake_case：`sessions[].session_id`、`sessions[].title`、`sessions[].status`、`outcome`、`delivery`、`message` |
| **session-control**（`core/src/tool/session-control/index.ts`） | 可信启动绑定 `sessionControlKind` 存在时整族替换 | camelCase：`sessions[].session.{sessionId,title}`、`admission`、`delivery`、`reason`、`nextCursor` |

`ReadSession` / `WaitSessions` 只有 session-control 一族。

因此卡片**同时读两种形状**（`sessionView.ts` 的 `readSessionId` / `readSessionSummaryRows` /
`readSessionAdmission` 均是双键回退），否则任一族下都会退化成空白卡。

### 4.2 其他差异

1. 文案不带 ICU 复数：ACode 的 `intl.formatMessage` 只做 `{key}` 替换（无 `IntlMessageFormat`），
   上游 `{count, plural, one {# session} other {# sessions}}` 全部改写成 `{count} 个会话` 形式。
2. 工具名判定用 `isSessionToolName` 精确匹配 4 个名字，在 `resolveRenderer` 中**排在 MCP 分流之后、
   family 分流之前**：4 个名字不在 `tool-identity` 已知表里（identity 回 unknown → 裸 JSON 兜底卡），
   而排在 MCP 之后是为了不抢用户自建 MCP 服务器里同名的工具。
3. `ToolDetailSection` 沿用上游结构（`data-fallback-section` / `data-fallback-scroll`），
   复用 ACode 既有 `chat.message.copy` / `chat.message.copy.copied` / `chat.toolCall.fallback.copyFailed` 文案键。
4. 上游 `searchScope` 分区保留，但 ACode 两族都不产出该字段 → 该分区不会出现（不是死代码，
   是上游形状的防御）。

## 5. 覆盖范围

本批只认领上游的 4 个工具名。fleet 族的其余三个（`StartSession` / `HandOffToSession` /
`SetSessionPermissionMode`，以及 `ArchiveSession` / `DeleteSessions`）**仍走兜底卡**——
上游没有对应卡片，本批不自行设计。

## 6. 验收场景

1. `ListSessions`（session-control 形状）→ 状态词「找到 N 个会话」，详情列会话标题 + 状态。
2. `ListSessions`（fleet 形状）→ 同样出卡，不因 `session_id`（而非 `session.sessionId`）退化成空。
3. `ListSessions` 空结果 → 详情「搜索范围内没有会话」，不显示空白列表。
4. `SendToSession` accepted + queued → 状态词「已排队」，详情含目标会话与消息原文。
5. `SendToSession` rejected → 状态词「已拒绝」，详情给出原因。
6. `WaitSessions` 超时 → 状态词「等待超时」，详情逐条列出操作状态与拒绝原因。
7. `ReadSession` summary → 详情给出该会话状态；messages → 按角色列出消息文本。
8. 工具失败 → 只显示错误分区与失败状态词。
9. 输出被快照预算裁剪（`snapshotRefs` 含 `output`）→ 显示「加载完整字段」入口。
10. 复制按钮：成功切勾、失败给提示。
