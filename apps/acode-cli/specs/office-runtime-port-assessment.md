# Spec：office-runtime 共享查看器（C2）移植侦察与裁决登记

> 状态：**侦察完成，未实施**（2026-11-25 复核：B5-a 只落了协议包，阻断条件未解除）。
> 第一批上游移植 C2（`docs/upstream-v4-feature-parity-2026-11-23.md`）
> 原估 3–5 天「纯内部重构」，实测被 B5（MCP Apps 沙箱）+ B1（plugin-ui 面板路由）阻断。
> 对照基线：上游 `zai-org/ZCode` v4.0.0（`a4b44451`）↔ ACode `feature/upstream-v4-batch1`。

## 1. 结论

C2 不是独立重构，是 **B5 Gen UI / MCP Apps 沙箱的产品面**。上游 office-runtime（11.5k 行）
的查看面板经 `@modelcontextprotocol/ext-apps` 的 `App` + `PostMessageTransport` 运行在
desktop pluginSandbox 里，面板路由经 `packages/ui/src/plugin-ui`（B1 Extension Host 的
file.viewer 插槽）。ACode 两者全缺。

## 2. 阻断依赖（实测）

| 依赖 | 上游落点 | 规模 | ACode 现状 |
|---|---|---|---|
| MCP Apps 线格式 | `shared/src/mcp-apps`（contract/schemas/module） | ~1k 行 | 无 |
| app-provided tools | `core/src/mcp/app-tools.ts`（app__ 工具条目） | ~300 行 | 无（A6a 分类器已留 app_tool_schemas 恒 0 位） |
| mcp-ui 协议层 | `bootstrap/src/zcode-protocol/mcp-ui`（19 文件：实例/采样/资源/通知/调用竞速） | ~2.4k 行 | 无 |
| Host 沙箱调度 | `desktop/src/host/pluginSandbox` + `renderer/src/plugin-sandbox`（alias/genUi runtime） | ~1.1k 行 | 无 |
| 面板路由 | `ui/src/plugin-ui`（officeViewerOpen + pluginUiPageRegistry + useAppPanels 合并） | ~7.5k 行（B1 整体） | 无 |
| gen-ui 服务 | `services/src/gen-ui` + `ui/src/gen-ui` | ~0.4k + 13 文件 | 无 |
| office-runtime 本体 | `apps/zcode-cli/packages/office-runtime`（src/ui/scripts） | ~11.5k 行 | 无 |
| 四插件 dist 注册 | official-plugin-definitions OFFICIAL_OFFICE_VIEWER_RUNTIME_PATHS（dist/server.mjs + panel.html） | — | ACode 四插件是纯内容型（0.1.x，无 dist） |

另需 LibreOffice 调用链（`scripts/zcode_libreoffice.py` + profile，上游
OFFICIAL_OFFICE_INVOCATION_PATHS）——ACode documents-plugin 当前无此脚本。

## 2.1 2026-11-25 复核（B5-a 之后）

B5-a 已落地 `@acode/shared/mcp-apps` 协议包（常量、`_meta` 归一化、display.ui schema、
sampling 限额、资源 mime 白名单、沙箱登记载荷、App 工具描述符）。这只解除上表第一行的
「MCP Apps 线格式」缺口，其余五道阻断仍在：

| 阻断 | 现状 |
| --- | --- |
| app-provided tools（core） | 未移植 |
| mcp-ui 协议层（bootstrap，19 文件 2.4k） | 未移植 |
| Host 沙箱调度（main/host/renderer） | 未移植（B5-b） |
| 面板路由（ui/src/plugin-ui 7.5k） | 未移植 |
| gen-ui 服务与 UI | 未移植 |
| office-runtime 本体 + LibreOffice 调用链 | 未移植 |

结论不变：C2 仍随 B5-b + plugin-ui 整体立项，本批不做。

## 3. 裁决请求

C2 随 **B5（MCP Apps 沙箱）+ B1（plugin-ui 面板路由）** 整体立项，不单独移植。
B5/B1 是产品级架构增量（上游 v4 最大特性域），需产品裁决排期。
本批（第一批）不做 C2；ACode 四插件维持纯内容型技能。

## 4. 不做

- 不搬 office-runtime / mcp-apps / mcp-ui / pluginSandbox / gen-ui（随 B5+B1）。
- 不动 ACode 现有 documents/pdf/presentations/spreadsheets 纯内容型插件。