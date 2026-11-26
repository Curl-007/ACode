# MCP Apps 沙箱移植（上游 v4 B5-b）

上游：zai-org/ZCode v4.0.0（`main` a4b44451），`docs/plugins/extension-host.md` §8、
`packages/desktop/src/{main,host,preload,renderer}/pluginSandbox`、
`packages/services/src/gen-ui`、`packages/ui/src/gen-ui`。
裁决：以上游为准（2026-11-25）。D 组红线不变：无遥测、无官方平台。

## 1. 为什么需要沙箱

模型生成的 UI（MCP App 资源）是**不可信 HTML**。它必须与主 Renderer 隔离，且默认没有
任何网络与原生能力。B5-a 只落了协议包（`@acode/shared/mcp-apps`），本批落进程与页面。

## 2. 状态所有者（唯一）

| 事实 | owner | 说明 |
|---|---|---|
| 沙箱内容、生命周期、容量、TTL、用户手势窗口 | **Main**（`pluginSandbox/registry`） | 只有 Main 能建 privileged scheme 与 partition |
| 沙箱登记请求的在途关联（requestId → promise） | Host（`host/pluginSandbox`） | 只持 pending 传输，不存沙箱或会话事实 |
| 宿主窗口 webContents 归属 | Main | 窗口关闭/崩溃时 `disposeOwner` 一次释放 |
| widget 页面状态（localStorage/IndexedDB） | Chromium partition（`persist:`） | 按可信 App 身份派生，跨卡片跨重启稳定 |
| gen-ui 产物与修订号 | services `gen-ui` | 本批落服务层，UI 面板随后 |

**不允许**：Renderer 自己决定 origin/partition/CSP；Host 缓存沙箱记录；页面自报来源。

## 3. 身份与派生规则

- 可信身份来自 Agent 的 `instance.appIdentity`（含来源、工作区、环境、已知账号）。
  页面自报的任何来源字段一律忽略。
- `sandboxId`：`sb-` + 去连字符 UUID。**必须匹配 `/^[A-Za-z0-9-]+$/`**——带下划线会让
  CSP `frame-ancestors` 被 Chromium 整条忽略，iframe 直接空白（上游实测）。
- `shellUrl`：`acode-sandbox://shell-<appIdentity>/instance/<sandboxId>/`
- 插件 origin：`acode-sandbox://plugin-<sandboxId>`
- `partition`：MCP App / 扩展视图 = `persist:plugin-sandbox-v2-<sha256(appIdentity)>`；
  gen-ui = `gen-ui-<appIdentity>`（gen-ui 不需要跨重启持久化）。

## 4. 幂等与容量

- 幂等键 = `[ownerWebContentsId, workspaceIdentity||workspacePath, sessionId, contentKind,
  pluginId, scopeId, serverName, instance.token]`。同键重复登记返回**同一** sandboxId/initId。
  修复依据（上游）：不同插件可声明同名 surface，缺 plugin/workspace 会覆盖另一个插件的 HTML。
- 容量上限 64；满了且**全部**有活 guest 时抛 `PluginSandboxQuotaError`（code `sandbox_quota`），
  **不淘汰活实例**。
- TTL 6 小时；`pinned > 0`（guest 已挂载）不参与 TTL 与容量淘汰。
- `dispose(sandboxId, initId)`：initId 与当前登记不一致时不释放（旧 controller 的迟到 dispose）。

## 5. 用户手势

guest 有输入事件时 `markUserGesture`；`consumeUserGesture` 一次性消费，5 秒窗口
（与 HTML transient activation 一致）。用于需要用户激活的浏览器 API 闸门。

## 6. CSP（不可放宽的缺省）

缺省 `default-src 'none'`。四类域（resource/connect/frame/baseUri）**只放行资源
`_meta.ui.csp` 声明的 origin**，规范 MUST NOT 放行未声明域。

放行项与理由：

- `script-src`：`'self' 'unsafe-inline' blob: data:` —— MCP Apps HTML 普遍内联脚本，
  隔离边界是独立 partition + 独立 origin + iframe sandbox，不是禁止内联；单文件打包器把
  worker/chunk 内联成 data: URL。
- `'unsafe-eval'` / `'wasm-unsafe-eval'`：**不缺省**，需要时由资源声明
  `cspRelaxations.unsafeEval` / `wasmUnsafeEval`。
- `font-src 'self' data:`：规范缺省没有 font-src，按 default-src 'none' 连内嵌字体都拦。
- `worker-src 'self' blob:`、`object-src 'none'`、`form-action 'none'`、
  `frame-ancestors <shellOrigin>`。

Shell 文档只加载打包资源，不联网：`default-src 'none'; script-src 'self'; frame-src acode-sandbox:`。

## 7. 权限闸门

资源声明的权限（`camera`/`microphone`/`geolocation`/`clipboard` 等）是**唯一**依据，
同时决定 Permissions-Policy、iframe allow 与权限闸门。未声明的一律 `()`。
`display-capture`/`payment`/`usb`/`clipboard-read` 恒 `()`。

## 8. 内容归属校验（fail closed）

- `contentKind: "extension"`（扩展视图）：必须 `pluginId`，且**不得**有 `sessionId`/
  `serverName`/`permissions`。
- `contentKind: "gen-ui"`：必须有 `sessionId`，且**不得**有 `pluginId`/`serverName`/`permissions`。
- 其他（MCP App）：必须有 `sessionId` + `pluginId` + `serverName`。

违反一律抛错，不降级成"能跑就行"。

## 9. 与 ACode 现有面的关系

- `packages/desktop/src/main` 已有 `platformIpcRegistry` 与 BrowserWindow 管理；沙箱沿用同一
  窗口归属模型，不新建第二套窗口表。
- 扩展视图当前用 sandbox iframe + postMessage（B1-b 临时形态）；本批换成 Main 登记沙箱后
  由 `PreparedExtensionView.sandbox` 携带句柄，B1-b 的 iframe 桥保留为 web 端回退。
- gen-ui 服务落 `packages/services/src/gen-ui`（文件/状态存储走 adapters，UI 面板随后批）。

## 10. 落地状态（2026-11-26）

| 面 | 状态 | 落点 |
|---|---|---|
| main 沙箱核心（registry/CSP/permissions/permissionGate） | ✅ 已落+测试 | `packages/desktop/src/main/pluginSandbox/{contract,csp,registry,permissions,permissionGate}.ts` |
| protocol / guest 策略 / session 硬化 | ✅ 已落+测试 | `{protocolUrl,protocol,guestPolicy,session,capture}.ts` |
| main 装配与启动链接线 | ✅ 已落 | `host.ts`、`main/index.ts`（privileged scheme + ready 后安装） |
| host 侧登记桥 | ✅ 已落+测试 | `packages/desktop/src/host/pluginSandbox/` |
| renderer relay shell + guest preload | ✅ 已落+测试 | `renderer/src/plugin-sandbox/`、`preload/pluginSandbox.ts` |
| gen-ui 协议与服务 | ✅ 已落+测试 | `packages/shared/src/gen-ui`、`packages/services/src/gen-ui` |
| 可逆后台执行租约（`PluginSandboxExecutionActive`） | ✅ 已落+测试（2026-11-26） | `main/pluginSandbox/host.ts`、`browserView/browserScreenshotActivityController.ts`（reason 拓宽）、`preload/pluginSandboxHostBridge.ts` |
| plugin-ui 宿主原语（样式变量/hostContext/能力/页面 owner） | ✅ 已落+测试（2026-11-26） | `packages/ui/src/plugin-ui/` |
| gen-ui 沙箱页面（page/retainedPage/theme/tweaks） | ✅ 已落+测试（2026-11-26） | `packages/ui/src/gen-ui/`、`packages/ui/src/hooks/useGenUi.ts` |
| gen-ui 服务装配（accessor + node 注册 + 沙箱登记中继） | ✅ 已落+测试（2026-11-26） | `services/node.ts`、`desktop/src/main/pluginSandbox/{hostRegisterRelay,windowRegisterRelay}.ts` |
| gen-ui 运行时资源（visualize/vendor/calendar）与卡片 UI 面板 | ⛔ 不移植 | 上游 `visualize-plugin` 自带 d3 / floating-ui / lucide 打包资产（约 916K），属插件资产而非核心；ACode 的对话内可视化走既有 `::visualize` → artifactRow 链路，已有自己的渲染栈。卡片面板同属该插件 UI，不重复建设。 |
| renderer 侧 `IPlatformService.pluginSandbox` 桥 | ✅ 已落（2026-11-26） | `desktop/src/renderer/src/desktopPlatform.ts` 映射 preload 命名空间。卡片 UI 不复刻上游 `GenUiCard`：对话内可视化由 `ui/src/v4/VisualizationArtifactRow.tsx` 承担（2026-11-26 起含上游 expand 放大视图），依据见 `packages/ui/specs/gen-ui-visualize-card.md`「放大视图」节 |

**可逆后台执行租约（2026-11-26 落地）**：复用 ACode 已有的
`DesktopBrowserScreenshotActivityController`，把 `acquire` 的 `reason` 从字面量
`"browser-screenshot"` 拓宽为 `"browser-screenshot" | "plugin-execution"`；控制器内部语义
（capturer count、泵节奏、失效信号）完全不变，只按 reason 区分调用方。
main 侧 `PluginSandboxExecutionActive` 按 sender 归属 + initId + 非 gen-ui 三项校验后
持有/释放租约；guest `did-stop-loading` 承接早到的活动请求（页面仍在 loading 时拿不到稳定
surface）；guest 销毁与 `onDispose` 都释放租约。preload 桥暴露 `setExecutionActive`，
renderer 侧 `IPlatformService.pluginSandbox.setExecutionActive` 随即从可选字段变为可用。
验收：`packages/desktop/tests/plugin-sandbox-execution-lease.test.mjs`（4 例）。

**ACode 差异（明确记录）**：Electron 41 仍用同步 `clipboard.writeImage`；gen-ui 文档在
运行时资源缺席时诚实返回 500，不返回半成品。

## 11. 验收场景

1. 登记 → 幂等：同键两次返回同一 sandboxId；不同插件同名 surface 不互相覆盖。
2. 容量满且全活 → `sandbox_quota`；有未 pin 的过期项时先清理再登记。
3. `dispose` 带过期 initId 不释放；`disposeOwner` 释放该窗口全部登记。
4. 用户手势 5 秒内一次性消费，二次消费 false。
5. CSP：未声明域不进四类域；`unsafeEval` 缺省不放行、声明后放行；非法 sandboxId 抛错。
6. 权限：未声明特性恒 `()`；声明后 shell 用 `*`、插件文档用 `(self)`。
7. 内容归属：三种 contentKind 的非法组合全部抛错。
8. Host 桥：关闭时在途登记 Promise 全部拒绝，不留悬挂。
