# Extension Host 移植实施 spec（上游 v4 B1，P1–P2 先行）

- 状态：实施中。裁决：「需要裁决的 以上游为准」——B1 按上游语义实施；范围按上游阶段拆批（本批 P1 进程+插槽+P2a 视图/入口骨架，P3 会话操作授权随 B3 session-control，P4 示例/通知随对应能力）。
- 上游参照：zai-org/ZCode v4.0.0（Apache-2.0，Copyright 2026 Z.AI Co., Ltd）
  `docs/plugins/extension-host.md`（1722 行 spec）、`packages/shared/src/extension-host/`、
  `packages/desktop/src/extension-host/`、`packages/services/src/extensions/`、
  `packages/ui/src/extension-slots/`、`packages/plugin-api/`。
- 台账：third-party/copied-components.json 增补 ZCode extension host 条目；许可快照复用 sha256 fa36dc31…40a49.txt。

## 1. 进程拓扑与连接（上游 §3）

```
Electron Main
 ├── Window Host            utilityProcess，每窗口一个 ──stdio──► CLI agent
 ├── cron scheduler         utilityProcess，全 App 一个（现有）
 └── 扩展进程               utilityProcess，全 App 一个（本批新增）
```

- L0 控制面：Main ⇄ 扩展进程、Main ⇄ Window Host 走 parentPort 普通消息（init/attach-window/probe/dispose、window-ready/reload/status/logs）。Main 不管业务。
- L1 业务面：Main 建一对 MessageChannelMain，两端分别发 Window Host 与扩展进程，之后直连，跑双向 @acode/rpc：`extension-host`（Host 调扩展：setDeclarations/executeCommand/onDynamicContributions/openView/viewRequest/closeView/onDynamicViewNotifications）、`extension-window`（扩展调 Host：call/subscribe 两个通用能力入口）。
- Main 同一时刻只给一个 Window Host 牵线；Host 重启/窗口重开走同一条。
- RPC 形状纪律：不含函数/AbortSignal/类实例；取消一律显式 cancel 方法。

## 2. 数据归属（唯一 owner）

| 数据 | owner | 其他方 |
|---|---|---|
| 插件清单/启用状态/userConfig | CLI（plugins/list） | Host 读出推扩展声明；设置经 settings.* 能力 |
| 静态声明（slots/commands/views/清单状态） | Host extensions 服务 | 带 rev 静态表推 Renderer；合法声明推扩展进程 |
| 扩展运行状态 + 插槽动态值 | 扩展进程贡献表（gen/rev） | 快照整份替换 + 增量合入，Renderer 不推算 |
| 扩展进程状态（starting/running/restarting/stopped） | Main 监管器 | parentPort 推 Host |
| 扩展日志环形缓冲（2000 条） | Main 监管器 | 批次推 + logs-request 快照 |
| App 环境（locale）/屏幕会话 | Renderer | 报告给 Host，扩展经 env/workbench 能力读 |
| context 组成 | CLI buildContextUsageSnapshot | Host contextPump（A2b）按需拉取 |

快照/增量共用 rev，每 gen 单调递增；接收方唯一合入规则 = applyContributionMessage（新 gen 替换、同 gen rev 更大才收、无底稿增量丢弃）。

## 3. 清单与插槽（上游 §5/§6/§16.2）

- plugin.json 顶层 `extension` 键（engines.acode/main/activationEvents/contributes.commands/views）+ 顶层 `slots` 条目。ACode 适配：`engines.zcode` → `engines.acode`；清单目录优先级 `.acode-plugin`、`.claude-plugin`、`.codex-plugin`。
- 两步校验：先 engines probe（invalid/incompatible），再严格对象（未知字段带字段路径）。EXTENSION_API_VERSION 本批 1.0.0（P1/P2a 面；grants/protocols 声明字段保留 schema 但不启用会话能力）。
- EXTENSION_SLOTS 唯一定义。本批 `composer.status`（command，session，1）与 `sidePane.launcher`（view，workspace，5）；`nav.primary`/`file.viewer`/`composer.mention` 随 P2b/P2c 批次。
- 动态值 text≤40/tooltip≤200/visible，作用域 app/ws:/session:，合并优先级 会话>工作区>App。

## 4. 扩展进程运行时（上游 §7/§12.2）

- 不读 plugin.json；只收 Host setDeclarations 的合法声明。贡献表唯一 owner。
- 激活事务：注册先缓存，成功一起生效；抛错或 10s 超时全弃，failed，本进程不再激活。
- ctx 冻结；停用后调用抛 disposed；未捕获错误记日志归因插件；process.exit 抛错。
- 激活时机：onAvailable（声明首现）/onCommand（首次执行）/onView（首次打开）。
- 能力部分由能力表通用包装（call/subscribe，重连重订阅）；views.open 本地包装先校验视图 id。
- 扩展视图：写法一 ViewDefinition（entry 每次打开读、路径不出插件根、onDidOpen 失败即打开失败）/写法二 McpServerLike 工厂；InMemoryTransport 连进程内 MCP Client；view.notify(uri) 只发订阅者；停用/断连关闭实例。

## 5. Main 监管器（上游 §12.1）

- 启动时机：首个 Window Host window-ready。gen 每次 +1，旧代际消息/连接/视图全废。
- 崩溃预算：5 分钟内 3 次，退避 1s/2s/4s；第 4 次停止（stopped，不自动重启）。计划重启与重新加载不计预算；重新加载清零预算。
- 存活探测：5s 一次，连续 3 次无回应判卡死，杀掉计预算。
- env 白名单（EXTENSION_HOST_ENV_ALLOWLIST 监管器一处）：PATH/HOME/USERPROFILE/TMPDIR/TEMP/TMP/LANG/LC_ALL/LC_CTYPE/SystemRoot/windir/APPDATA/LOCALAPPDATA/NODE_ENV + ACODE_PROCESS_LABEL=extension-host。代理/NoProxy/证书只认设置页（readNetworkSettings 启动前读，HTTP(S)_PROXY 双大小写、NO_PROXY、NODE_EXTRA_CA_CERTS；日志只记来源不记地址）。
- 退出：prepareAppQuit 并行收口，dispose 1s 预算，1.5s 强杀。
- 日志：每行进 `~/.acode/v2/logs/<日期>.log`（[extension-host] 前缀）+ 监管器环形缓冲（2000 条，message≤4KB，seq 连续），批推 Host；logs-request 回快照。
- 构建：照 cron scheduler 加 tsup 目标 + tsconfig.extension-host.json + dev ready 标记 + desktopRuntimeEnv 模块路径。

## 6. Host extensions 服务（本批面）

- 读 IPluginManagementService.listPlugins({configScope:"user"}) 过滤 enabled、非 workspace 启用、包已物化；读各插件 plugin.json 经 shared resolvePluginManifest 校验 → 静态表（rev）+ 扩展声明。
- 变更信号来自插件管理服务成功返回（安装/卸载/启停/配置），重读重推；已激活声明变 → 扩展进程请求计划重启。
- IExtensionsService（ServiceChannels.Extensions）：readStaticTable/onDynamicStaticTable/onDynamicContributions/executeCommand/openView/viewRequest/closeView/onDynamicViewNotifications/getHostStatus/reload/getLogs。
- 能力网关 capabilityGateway：按能力表 dispatch call/subscribe；本批能力 env.get/env.onDidChange/views.open/settings.get/settings.onDidChange（context/models/workbench/sessions 随后批）。

## 7. UI 插槽（本批面）

- `composer.status`：ConversationComposer 内、V4ComposerModelControls 之前；只在设置 text 时显示；点击执行扩展命令；工具栏收起档位加在 "0" 之前。
- `sidePane.launcher`：启动页「扩展」分区，复用 SidePaneLauncherRow；含问题行（invalid/incompatible/failed/不可用条目）与「扩展已停止+重新加载」行。
- Renderer 合成：静态表 ⊕ 运行状态 ⊕ 动态值 → 插槽；只合入不维护第二份状态。
- `extension-logs`：开发者工具面板内的扩展日志分区（`ExtensionLogsSection`，固定高度）；来源/级别过滤、自动滚动、复制、清空视图。
- `file.viewer`：文件打开前的路由（`useFileViewerRouter`）；view target 打开扩展视图标签并带 file input，surface target 随 B5。
- 插件详情页「权限」分区（`ExtensionPermissionsSection`）：档位状态、授权/撤销、系统通知开关、最近操作。
- Web/手机远控不显示插槽。

## 8. ACode 适配差异（Modified by ACode）

- 品牌 engines.acode / ACODE_PROCESS_LABEL / .acode-plugin 目录 / ~/.acode 路径。
- 本批无 P3：能力表不含 sessions.*、grants 授权流、notifications、plugin-api 类型包（随 B3）。
- A2b context.get/onDidChange 依赖 CLI contextComposition v4 面（上游 schema 同名移植，见 context-composition-port-assessment.md），列 B1 第二批。
- models.onDidGenerate 依赖 Host 遥测聚合（只读 CLI 事实，不新增埋点）；models.list 读 Model Selection View。
- E2E：桌面 E2E 用隔离 HOME + plugins.dirs fixture（死循环/清单非法/版本不兼容/env 探测插件），放 packages/desktop/test/e2e/plugins/；无既有 E2E 命令面时如实登记未执行。

## 9. 验收场景

1. 清单两步校验：invalid 带路径、incompatible 带要求版本、重复 id/未知字段/激活事件引用未声明（shared 单测）。
2. 静态表 resolve：无 extension 键/不可读/不可用条目只影响条目；findStaticView（shared 单测）。
3. 贡献表合入：新 gen 替换、同 gen rev 单调、无底稿增量丢弃、patch 合并/清除（shared 单测）。
4. 激活事务：成功注册一起生效、抛错/超时全弃 failed、ctx 冻结与 disposed（扩展进程单测）。
5. 监管器：预算退避表、卡死判定、reload 清零、gen 递增（Main 单测）。
6. 视图：entry 路径逃逸拒绝、onDidOpen 抛错打开失败、notify 按订阅路由（扩展进程单测）。
7. Host 服务：声明过滤（workspace 启用/missing 包排除）、变更重推（services 单测）。

## 10. 批次拆解

- B1-a（本批，已实施）：shared 协议模块 + Main 监管器 + 扩展进程 runtime/registry + Host extensions 服务骨架 + 构建链 + 单测。
  落地清单：packages/shared/src/extension-host（16 文件，含 workbench schema）、packages/desktop/src/extension-host
  （10 文件，激活事务拆 activation.ts）、packages/desktop/src/main/extensionHost{Supervisor,Env,LogBuffer}.ts、
  packages/services/src/extensions（11 文件，含 views/contract.ts 与 extensionsService.ts 拆叶）、
  tsup extension-host 目标 + tsconfig + typecheck-gate 注册、desktop host/main L0 接线与退出屏障。
  测试：shared/test/extensionHost.test.ts（6）、desktop/tests/extension-host.test.mjs（6）、
  services/test/extensionWindowHost.test.ts（5）全过；descriptor 面快照与 overnight 导入桩同步登记。
  浏览器安全：Host 侧实现（含 node: 导入）不进 services 根 barrel 与 extensions/index barrel，
  renderer 只经 descriptor/类型面；A1 的 managed-worktree-tasks 同规则在本批一并修剪。
- B1-b（本批，已实施）：UI 插槽渲染 + 视图 MCP 面 + env/settings 能力 + context-inspector 示例。
  落地清单：packages/ui/src/extension-slots（12 文件：store/selectors/hooks/Provider/
  ComposerStatusSlot/ExtensionLauncherSection/NavPrimarySlot/ExtensionViewPane/reporter），
  壳层接线（App Provider + V4ComposerToolbar 插槽 + 启动页分区 + WorkspaceSidebar 导航插槽 +
  AnimatedSidePanePanel 扩展视图 tab + useAppPanels 打开函数 + workspaceSidePane tab 类型），
  services/client accessor 扩展双门面字段，i18n 12 键 × en-US/zh-CN。
  示例：examples/plugins/context-inspector（env/settings/composer.status/视图四能力演示；
  build.mjs esbuild 打包，dist 不入 git）；真激活端到端验证通过（activate→命令→views.open）。
  适配差异：扩展视图用 sandbox iframe + postMessage 桥（B5 换 Main 登记沙箱 <webview>）；
  启动页行复用 ACode 侧栏按钮样式；workbench 报告单窗格；god-component ratchet 未上调。
  测试：ui/test/extensionSlots.test.ts（5 例）全过，ui 全量 1258 过。
- B1-b 剩余批（2026-11-30 落地）：扩展日志面板、扩展权限节、文件查看器路由。
  - 日志面板：`extension-slots/domain/logSelectors.ts`（合入/过滤/格式化纯函数）、`app/extensionLogsStore.ts`
    （先订阅再取快照、seq 断档补齐、清空记 seq、引用计数退订）、`adapters/useExtensionLogs.ts`、
    `components/ExtensionLogsPane.tsx` 与 `components/ExtensionLogsSection.tsx`。数据 owner 仍是 Main 监管器的缓冲，
    Renderer 只持最近投影。ACode 差异：上游是独立侧栏标签，这里挂开发者工具面板的固定高度分区（不新增标签类型）；
    没有扩展门面（Web、手机远控）时不渲染。
  - 权限节：`components/ExtensionPermissionsSection.tsx`，挂插件商店详情页（`PluginStoreDetailView`，pluginId 为商店条目 id）。
    未声明扩展档位、也没有授权记录的插件返回 null；授权/撤销/系统通知开关/最近操作复用既有 `useExtensionGrants` 门面。
  - 文件查看器：`adapters/useFileViewerRouter.ts` + `domain/slotSelectors.ts` 的 `selectFileViewer`/`buildFileViewerTab`，
    接在 `useAppPanels.handleOpenCodeViewer` 之前：只接本机当前工作区的 file source；view target 打开
    `extension-view:<viewId>:file:<relPath>` 标签，input `{kind:"file",path,workspace}` 经 `ExtensionViewPane.prepareView`
    交给视图实例；surface target 随 B5 插件 UI 宿主。越界、跨工作区、远程文件一律回落原 code-viewer。
  - 仍未移植：`useComposerMentionGroups`（@ 提及）。前置缺失：`IExtensionsService` 没有候选项查询方法
    （`executeCommand` 返回 void），协议面 `shared/src/extension-host/mention.ts` 已存在，需要 P2c 服务与命令返回值。
  - 验收：ui/test/extensionLogs.test.ts 6 例（追加上限/来源过滤/级别阈值/插件列表/时间与复制格式）；
    ui/test/extensionSlots.test.ts 新增 1 例（file.viewer 扩展名匹配与标签 input）。
- B1-c（本批，已实施，随 A2b）：contextPump + generationPump + models 能力 + A2b 查询/预演/修订号整链。
  产品规则：context 组成的唯一 owner 是 CLI（最近请求分解 + 修订号 tracker）；草稿返回预演
  （不落库、不写历史、不消费一次性提醒、不跑 hooks）；查询 existing-only（会话不在内存回 null）。
  ACode 适配：预演公告链按 ACode turn-loop 实际产出重写（buildRuntimeContextAnnouncements/
  buildRequestAnnouncements/baselineCurrentEnvironment/collectSkillsListing 在 ACode 不存在，
  预览只模拟 turn-loop 真实序列：context 前缀副本 + runtime_mode/output_style 提醒 +
  tool search 公告 + provider 投影）；automation 派生轮 CronCreate/Update/Delete 不在预演隐藏
  （预演按普通轮，工具面 = getTools(model)）；app_tool_schemas 恒 0（B5 前）。
  generationPump 的指标来自 CLI 请求完成事件（无 modelRequestMetrics 遥测通知——no-telemetry，
  改为 runtime 请求完成监听，指标只含 tokens/时长，不含正文）。
  models.list 的 owner 是 ModelSelection 服务视图（与输入框模型选择器同一份）。
  验收：CLI tracker 同轮合并 + 修订号单调；查询请求/预演两相；Host client existing-only；
  contextPump 草稿换模型补通知；generationPump 无订阅不拉流。
- B1-d（2026-11-25 落地，分两段）：
  - **已落**：shared 协议面（grants/sessions/interactions/notifications）、静态表 grants/protocols、
    清单 grants/protocols 声明、EXTENSION_API_VERSION 1.1.0；服务端 grantsStore（grants.json ⊕
    静态表现算，声明变少自动收窄、变多回到待授权）、auditLog（本机 jsonl，30 天）、
    sessionsBackend（客户端身份 `extension:<pluginId>`，来源 `{kind:"extension"}`，每次写一行审计）、
    网关准入按 not-declared → incompatible → not-granted 三段复查、会话读/写 12 个能力。
  - **明确 unavailable（不伪造）**：`sessions.readRows`、三个订阅类能力（列表泵/会话镜像）、
    `sessions.resolveInteraction`/`sessions.setPermissionMode`（要 CLI pendingInteractions 回写
    通道）、`settings.update`/`grants.request`/`notifications.show`（要 Renderer 侧对话框与系统
    通知中继）。这些都返回 `unavailable`，不会返回空数据或假成功。
  - **后续批**：plugin-api 类型包、grants 授权 UI、上述中继与连接镜像。
- B1-d 剩余批（2026-11-26 落地）：
  - **协议面**：`mention.ts`（composer.mention 查询入参与三态结果）、`sessionActions.ts`
    （由能力表推导的会话动作入参/返回）、`plugin-host-queries`（plugins/readUserOptions 与
    plugins/mentionItems 线格式，含限额与稳定错误码）、`workbench.startDraft` 的 schema 与
    三个 `workbench.*` 能力（visibleSessions/onDidChange/startDraft，backend=renderer）。
  - **plugin-api 类型包**：`@acode/plugin-api` 四个入口（contract/manifest/sessions/protocol-v4）
    全部 type-only，零运行时代码；版本钉在 `EXTENSION_API_VERSION`（1.1.0），由测试钉住。
    ACode 差异：v4 行协议没有 unreadable 降级行，故不转出 `WireConversationRow`/
    `UnreadableConversationRow`。
  - **workbench 三能力接线**：`workbench.visibleSessions`/`onDidChange` 读 Renderer 报告的
    workbenchState（首帧整份列表，草稿换模型不算列表变化）；`workbench.startDraft` 经
    `draftRelay` + `IExtensionViewsService.onDynamicDraftRequests/ackDraftRequest` 请 Renderer
    开预填草稿（不自动发送），无监听者直接 `host-unavailable`，最后一个监听者退订让在途请求失败。
    Renderer 侧 `ExtensionViewsProvider` 收到请求后走 `onCreateTask({ initialPrompt })`，
    只读工作区回 `ok=false`。
  - 验收：`packages/shared/test/extensionHostMention.test.ts`（6 例，含 schema 边界）、
    `packages/plugin-api/test/version.test.ts`（2 例）、
    `packages/services/test/extensionDraftRelay.test.ts`（5 例）、
    `packages/services/test/extensionWorkbenchCapabilities.test.ts`（5 例）。
  - **仍未落**：无（交互回写已于 2026-11-26 落地，见下）。

## B1-d 交互回写与插件项目（2026-11-26 落地）

- **插件项目**（`pluginProjects.ts`，§17.4）：`ensure(pluginId)` 按 `<dataPath>/workspace` 在项目库里找
  本机未删除的项目（主目录优先），没有就 `saveProject` 新建；同一插件并发只建一次。`projectIds(pluginId)`
  只读不建。项目库是唯一事实源，本模块不碰数据库。没有 `dataPath` 时 `ensure` 报 `unavailable`、
  `projectIds` 为空集合（不为检查新建项目）。
- **交互控制**（`sessionControls.ts`，§17.12）：`resolveInteraction` 先经 `reads.readInteractions` 取
  当前快照，交互不在里面返回 `{status:"stale"}` 且**不发命令**；`permission` 的 `optionId` 必须是该交互
  `options` 或 `fullAccessOption` 里的 id，否则 `invalid-input`；选 `fullAccess` 另要 `sessions.fullAccess`。
  `setPermissionMode` 当前模式已是目标值返回 `{status:"unchanged"}`，否则发 CAS `switchCollaborationMode`。
  两条命令都走扩展读连接作用域（`extension-host:<gen>:<pluginId>`，`web-remote-replayable`），
  `clientId = extension:<pluginId>`，CLI 是唯一事实源、先到先得。
- **完全访问三态**：静态表声明了 `sessions.fullAccess` → 看授权记录给 `granted`/`not-granted`；没声明
  → `not-declared`。
- **范围**：`controlScope` 与 `assertScope` 同一条规则（会话必须在调用方插件的项目里），订阅、回答、
  切换三种操作共用。
- **createSession**：不带 `project` 时放进插件项目；带 `mode` 时只能建在插件项目里，`yolo` 另要
  `sessions.fullAccess`。
- **ACode 适配**：`sendHostCasCommandV4` 增加可选 `clientId`，让扩展发起的 CAS 命令带自己的身份；
  缺省仍是 Host 自己。
- 验收：`packages/services/test/extensionSessionControls.test.ts`（11 例）。
- B1-d 会话列表泵（2026-11-26 落地）：
  - `sessionListPump.ts`：有列表订阅者时才订阅 Window Host 控制器的任务投影，最后一个退订即退订。
    首帧整份 `snapshot`（`rev` 不变），之后每次投影回调把行映射成列表行 v1 并按行比较，
    只推真实变化的 `delta`（`rev` 加一，`upserted`/`removed`）；流式期间只有活动时间在变，
    映射后的行不变，不推增量。按 `updatedAt` 降序取前 `SESSION_LIST_MAX_ROWS` 行，
    超出时 snapshot 带 `truncated: true`。
  - 状态映射：`running` → `running`，`waiting` → `needs_attention`，其余 → `idle`。
    ACode 差异：控制器任务行地址不带 `sourceServerId`（本地单源），行引用统一填本机 source id
    （`projectStorageHostId ?? "local"`）。
  - 来源由 desktop Host 注入（`windowHostControllerRuntime.readTaskRows/subscribeTaskRows`，
    与侧栏、手机同一份投影），经 `extensionWindowBridge.taskRows` 进 services；没注入时
    列表订阅显式 `unavailable`。
  - 验收：`packages/services/test/extensionSessionListPump.test.ts`（5 例）。
- B1-d 会话读连接（2026-11-26 落地，`sessionReads*.ts` 四份）：
  - 插件是与手机同级的客户端，读走自己的连接作用域（`extension-host:<gen>`，
    `web-remote-replayable`），连接跟扩展进程代际走；detach 时 scope.dispose() 全部退订。
  - **镜像按会话共享**（全局 ≤ `MAX_SESSION_MIRRORS` 32，每插件不同会话 ≤
    `MAX_SESSION_SUBSCRIPTIONS_PER_PLUGIN` 8，超限 `limit-exceeded`）：snapshot → `reset`
    整窗；deltas → `applyConversationDeltas` 后的整行 `rows`；`row.removed` → 整窗 `reset`；
    序号断档或组装故障 → `forceSnapshot` 重同步。单事件超 `SESSION_EVENT_MAX_BYTES` 改推
    `stale`，镜像超 `SESSION_MIRROR_MAX_BYTES` 从最旧行裁剪（仍可经 readRows 读到）。
  - 会话状态只推 `logEpoch/revision/phase` 变化；交互只推模式与可回答交互（`permission`/
    `userInput`）变化，流式期间修订号变化不重复推。`readRows` 走 `conversationRowsRangeV4`
    游标分页，失败只给 `unavailable`（不带路径）。
  - 目标解析经 facade `readSession(view:"summary")`（与模型工具同一份授权），只接受本机
    `sourceServerId` 的会话，否则 `forbidden`；交互类另要 `controlScope`（插件项目范围）。
  - ACode 差异：v4 没有 per-session lifecycle topic，故没有上游的 `detached` 相位——会话停止
    时订阅以 `unavailable` 收敛，runtime restart 时该工作区镜像重订（首事件是 `reset`）。
  - 验收：`packages/services/test/extensionSessionReads.test.ts`（6 例）、
    `extensionSessionReadsLimits.test.ts`（4 例）。

## 10. B5 MCP Apps 沙箱（分阶段）

- **B5-a（已落）**：`@acode/shared/mcp-apps` 协议包（contract/appTools/toolMeta/schemas/sampling/
  resourceMime/hostContract/instance/registerPayload），扩展键统一为 `acode/*`、hostName 为
  `acode`；desktop 扩展进程的内联常量 `mcpAppsLite.ts` 删除并改引本包。测试
  `packages/shared/test/mcpAppsContract.test.ts` 6 例覆盖 `_meta` 归一化、CSP origin 白名单、
  权限四键、iframe allow、App 工具描述符与模型侧命名。
- **B5-b（已落，2026-11-26）**：main 侧沙箱（pluginSandbox registry/protocol/guestPolicy/
  permissionGate/csp）、host 侧 pluginSandbox 端口、renderer 沙箱页与 widget 状态通道、
  gen-ui 服务与 UI 组件（plugin-ui 宿主原语 + gen-ui 沙箱页面 + useGenUi + 服务装配 +
  可逆后台执行租约）。落点与验收见 `apps/acode-cli/specs/mcp-apps-sandbox-port.md`。
- **B5 不移植面**（2026-11-26 裁定）：gen-ui 运行时资产（上游 visualize-plugin 自带约 916K
  打包物）与上游 `GenUiCard`/`TweakPanel`/`GenUiMessageResponse` 卡片——ACode 的对话内卡片
  是 `packages/ui/src/v4/VisualizationArtifactRow.tsx`（上游 expand 放大面已按等价语义并入），
  理由见 `packages/ui/specs/gen-ui-visualize-card.md`「放大视图」节。

## B1-d settings.update（2026-11-26 落地）

- 只写调用方自己的插件：插件 id 由网关注入，入参里没有（§18.1 H1）。
- 键必须在本插件的 `userConfig` 里，否则 `invalid-input`（报错只列键名，不带值）；
  值类型按选项类型校验（number → 数字、boolean → 布尔、其余 → 字符串）。
- 写入经 `configurePlugin` 的 user scope，与设置页保存同一条路径；成功信号触发
  `settings.onDidChange`。写失败报 `internal`，消息只带插件 id。
- 验收：`packages/services/test/extensionSettingsUpdate.test.ts`（5 例）。
