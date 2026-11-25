# Spec：内置浏览器设计模式宿主链移植（C4）

> 状态：第一批上游移植 C4（`docs/upstream-v4-feature-parity-2026-11-23.md`）。
> 来源与许可：移植自 `zai-org/ZCode` v4.0.0（Apache-2.0，Copyright 2026 Z.AI Co., Ltd，
> commit `a4b44451`）。上游语义真源：`docs/browser-use/2026-11-03-browser-design-mode-spec.md`
> 与 `2026-11-03-browser-element-screenshot-and-live-reload-spec.md`（本 spec 只记 ACode 适配差异，
> 产品规则以上游两份为准，摘要见下）。台账登记 `third-party/copied-components.json`。

## 1. 范围

C1 design-plugin 产出的 HTML 设计稿在桌面内置浏览器里点选引用、改数值写回源码、切方案、翻页。
链路 = design-runtime 包（注入页面脚本 + 宿主侧解析/源码改写，2074 行）+ 五层宿主接线：

| 层 | 落点 | 职责 |
|---|---|---|
| shared | channels（DesignEvents/DesignUndoShortcut/EMBEDDED_BROWSER_DESIGN_BRIDGE）、platform（CaptureBrowserGuestPage 类型与可选能力）、test-ids、validationAppSettings + protocol（fileTreeHtmlClickOpensBrowser）、bots（formatBotInputClientId/isBotInputClientId）、v4 command/input-intent（inputOrigin） | 协议与常量 |
| services | file/file.ts + designSource.ts（新叶子：readDesignSourceFile/writeDesignSourceFile，路径+inode 双锁、严格 UTF-8、4MB/.html 限定、expectedContent 校验写）；acodeAgentService sendText 信封可信 inputOrigin 盖章；botsService 私聊 sendPrompt 携带 bot clientId | 源码读写唯一入口；输入来源可信事实 |
| desktop | main/desktopCaptureBrowserGuestPage.ts（取帧+裁剪+串行+超时有界释放）；preload/embeddedBrowserDesignBridge.ts（postMessage 校验转发 + isTrusted Cmd/Ctrl+Z）挂进既有 embeddedBrowserJavaScriptDialog.ts；preload/main IPC/renderer platform bridge 暴露 captureBrowserGuestPage | renderer 侧 capturePage 会原生崩溃，取帧只能在 main |
| cli | bootstrap input-intent（inputOrigin 贯穿 live/canonical/queue/hydration/持久化）；core conversation（DESIGN_MODE_AMBIENT_LINE，仅可信 desktop 且非 Bot 输入时声明）；turn 透传 intent.inputOrigin/clientId | design 技能据 ambient 行决定是否提示设计模式 |
| ui | browser-use 设计模式族（runtime/mode/sourceWriter/properties/Fields/Inspector/Toolbar）+ liveReload + elementScreenshot + pageExport；lib/webElementContext（screenshot/inline/ordinal/removed 事件）；mentions elements 类目；composer ElementMentionSyncPlugin + 隐藏截图附件；UnifiedBrowserView/EmbeddedBrowserPaneParts/BrowserViewportSurface/ResponsiveBrowserViewport 接线；设置行 + 文件树单击 HTML | 交互面 |

## 2. 产品规则（上游语义摘要，行为验收以此为准）

- 设计工具只在设计稿页面出现：`<html data-acode-design>`，或本机页面（file:// / localhost）带
  :root CSS 变量 / [data-variant] / section.slide。探测与点选仅当前工作区显式启用 Design 插件后开放；
  未启用点击「选择元素」→ 共享确认窗导航到插件详情页，不自动安装。
- 人类 tab「选择元素」= 设计点选（任何页面）；Agent tab 保持既有元素 chip 选择器。选中元素以
  inline token 进输入框正文（`[@名](acode-element://id)` + 元素块 `Reference:` 行），截图经
  main 取帧裁剪后作为隐藏图片附件随消息发出（element-N.png 与 `## Element N` 共用稳定编号）。
- 面板数值改动直接写回本机 .html/.htm 源文件：parse5 按标签路径+兄弟数+id/class 定位，只改该元素
  style/纯文字或 :root 变量；写入带 expectedContent 校验，Host 内按路径+inode 双锁串行；
  非 UTF-8 / 超 4MB / 定位失败 → 只读并说明原因。Cmd/Ctrl+Z（页面真实按键经 preload / 面板焦点）撤销重做。
- file:// 页面自动刷新：只认页面实际加载的资源（DOM+样式表+performance 清单，≤200），非递归监听
  ≤16 目录，防抖 300ms，滚动位置保持；本 tab 设计写回（最近 4 次内容比对）不触发刷新；隐藏 tab 可见时补刷。
- 导出 PNG/PDF：PNG 经 main 取帧（同截图通道），PDF 走 webview.printToPDF；经既有 saveFile 落盘。
- 文件树单击 HTML 进内置浏览器：默认关闭的本机界面偏好（固定读写 base host），条件与右键
  「在浏览器中打开」一致；右键「打开」与双击行为不变。
- CLI ambient 块仅在 Host 可信 inputOrigin=desktop 且信封 clientId 非 `bot:` 前缀时追加
  `- Design mode: available. …`（英文，prompt-language-policy R1）；手机远控 / Bot / 来源未知一律不声明。

## 3. ACode 适配（与上游不等价处，逐项登记）

1. **品牌归一**：`data-zcode-design`→`data-acode-design`（与 C1 SKILL.md 标记一致）、
   `__zcodeDesign*`→`__acodeDesign*`、`zcode:embedded-browser-design*`→`acode:…`、
   `zcode-element://`→`acode-element://`、`@zcode/design-runtime`→`@acode/design-runtime`、
   `useZCodeIntl`→`useACodeIntl`。design-runtime 整包已完成归一（LF）。
2. **无 zcode-html:// 预览协议**：ACode 内置浏览器直接加载 file://（无 browser-local-preview 子系统，
   上游 287 行 + 目录授权/签名面）。不移植该子系统；shared 不引入 BROWSER_LOCAL_PREVIEW_SCHEME/
   browserPreviewSourceUrl，ui 消费点直接使用原 URL（fileUrlToLocalPath 只认 file://）。
   语义等价：上游预览协议只是 file:// 的授权包装，写回/刷新/外部打开的目标路径一致。
3. **无 plugin-ui（B1）**：`useContextImageAttachments` 从上游 plugin-ui/adapters 抽出通用部分
   （约 100 行，泛型 + ContextImageAttachmentsPort，本就无 plugin-ui 运行时依赖）落
   `ui/src/v4/composer/useContextImageAttachments.ts`；不搬 usePluginUiContextImages 尾部的
   plugin-ui 类型绑定。composer 附件 API：本地 addPreparedAttachments/addAttachmentFiles 改为
   返回接受的附件 id 列表（上游同款），既有调用方忽略返回值不受影响。
4. **confirm 弹窗 AbortSignal**：本地 confirmDialogStore 无 signal 形参；按上游语义补
   signal?: AbortSignal（aborted 即 dismiss；abort 只关闭自己的请求）。不搬上游 prepare/
   startPreparation 面（无消费方）。
5. **插件状态 store**：本地 pluginManagementStore 是全局单 store（无上游 scoped store 工厂）；
   useBrowserDesignMode 直接用 usePluginManagementStore + workspacePath/workspaceIdentity
   守卫（与 BrowserSettingsSection 同款用法），不引入 scoped 工厂重构。
6. **inputOrigin 链**：上游 telemetryInputOrigin/rows/snapshot 的 inputOrigin 投影属遥测与
   多端展示锁语义（D1 边界），不移植。只搬设计模式必需的最小链：v4 sendText payload +
   commandEnvelope + conversationInputIntent 的 optional inputOrigin 字段、bootstrap
   input-intent 三函数与 hydration/持久化透传、core conversation 判定、Host sendText 信封
   盖章（resolveTrustedCommandClientMode 单源派生，绝不读 payload）、bots 私聊 clientId
   （formatBotInputClientId；shared/bots.ts 增两个纯函数）。queue 编辑锁的 inputOrigin
   展示、event-normalizer/product-projection 的 inputOrigin 投影不搬（无消费方）。
7. **400 行治理**：design-runtime pageRuntime.ts（640 行，`.toString()` 注入必须单函数自包含）
   登记架构例外 + 包级 .oxlintrc.json max-lines off（同 C1 vendor 理由：逐字移植资产，
   拆分偏离上游阻碍同步；无到期日，随上游版本整体替换）。ui 新文件全部 <400 物理行：
   useBrowserDesignMode（上游 742）拆 chips 对账 / 面板动作 / 写回联动 / 插件门禁四个子 hook；
   Inspector（430）拆 ElementProperties 叶子；liveReload（462）拆纯函数叶子；
   webElementContext（434）拆 markdown 构建/回读叶子；test-ids 拆 browser-design 叶子。ConversationComposer/
   UnifiedBrowserView/LexicalChatInput 等既有超限文件沿用既有豁免；LexicalChatInput 在
   godComponentLineRatchet 登记表内，extraPlugins 接缝 +5 行按守护规则显式上调并注明理由。
8. **测试**：上游 design 链无单测（仅 desktop E2E，本仓无统一 E2E 命令）。按 AGENTS.md 补
   node:test 单测：design-runtime（hostScripts 解析上限/sourceEdit 定位与改写/颜色纯函数）、
   services designSource（UTF-8 拒读/expectedContent/双锁并发）、ui 纯函数（liveReload 路径与
   指纹、pageExport 文件名、properties 颜色、webElementContext markdown/ordinal、
   shouldAutoShowDesignTools）、cli ambient 行（desktop/mobile/bot 三态）、desktop 裁剪换算。
9. **stream-animate 不移植**：独立 vite 性能基准 app（server/client + run:sample），无 ui 消费方；
   `data-acode-stream-animate` CSS 标记 ACode 已存在。C4 清单中的 stream-animate 项就此关闭。

## 4. 不做

- 不搬 browser-local-preview 授权协议子系统（见 §3.2）。
- 不搬 inputOrigin 的遥测/投影/编辑锁展示面（见 §3.6）。
- 不搬上游 webElementPickerScript 对 design-runtime 的重构（本地 664 行自包含版与上游 377 行
  重构版行为等价；重构属内部整洁性，另行批次）。
- 不动 Agent Browser Use tab 的既有元素选择器与自由尺寸能力。
- 不做拖拽、图层、多人协作；localhost 开发服务不写回（上游同）。

## 5. 验收

- 上述单测全绿；`pnpm typecheck` / `pnpm lint` / `pnpm architecture:check --changed` 通过。
- 既有回归不红：no-telemetry、godComponentLineRatchet（显式上调项除外）、官方插件 parity。
- 台账登记 design-runtime 与浏览器设计模式链（modifiedFiles 增量），Apache 归属行保留。