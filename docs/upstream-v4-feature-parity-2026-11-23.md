# 上游 ZCode v4.0.0 特性对照清单（2026-11-23）

> **状态**：第一批移植已收口（feature/upstream-v4-batch1，2026-11-25）。逐项处置见文末「第一批移植结果」；本文对照表保留调查时原貌。任何后续项实施前按 AGENTS.md spec-first 约定另立 spec。
> **对照基线**：上游 `zai-org/ZCode` v3.14.3（fork 基线，2026-09-24）→ v4.0.0（main `a4b44451`，2026-11-23）；ACode 本仓 HEAD `8a621735`（v1.1.0 后）。
> **上游快照**：`ACode/.claude/upstream-mirror/zcode-main`（v4.0.0）与 `zcode-v3.14.3`（基线），均为浅克隆，仅供对照，不入库。
> **方法**：git diff --diff-filter=A 聚类新增文件到特性域 + 逐域在 ACode 检出中按名字归一（zcode→acode）核对存在性 + 读上游 contract/头注释确认定位。行数为实测 `wc -l` 口径（TS/TSX/MJS，不含测试）。

## 0. 总量与结论摘要

- 上游两个月发 13 版（v3.14.3 → v3.15.x → v3.16.x → v3.17.x → v3.18.x → v4.0.0）。
- 上游新增源码文件（去测试/契约示例）：services/desktop/shared 侧 539 个，ACode 已有仅 3 个；CLI core/bootstrap/adapters 侧 268 个，ACode 已有 11 个（tool-search 族等 ACode 自研先行）。**绝大多数新特性 ACode 没有**。
- 双方都改过的存量文件中，实质冲突约 620 个（另 ~920 个只是 ACode 品牌重命名）——直接 merge 不可行，结论见上一轮调查。
- **上游仍带整套 ARMS 遥测且新增了更多**（19 个 desktop/main 遥测文件）、marketing-touch / cloud-content-dialog 运营组件、官方账号/付费面（highspeed、manual-claim-plan）。移植任何一项都必须过本仓 no-telemetry / no-official-platform 回归测试。
- 许可：上游 Apache-2.0（Copyright 2026 Z.AI Co., Ltd），复制须署名 + 登记 `third-party/copied-components.json` + 过 licenses-notices 闸门；先例见 U14 CUA 移植。

## 1. 对照表（按移植价值排序）

价值/成本均为相对评估（人日按单人 + AI 会话协作、含 spec 与测试）。

### A 组：ACode 明确缺失、独立性好、建议优先立项

| #   | 特性                                                      | 上游落点与规模                                                                                                                                                                   | ACode 现状                                                                                   | 移植评估                                                                                                                                                                   |
| --- | --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A1  | **受管 worktree 任务**（managed-worktree-tasks）          | `services/src/managed-worktree-tasks`（9 文件 1.1k 行）+ `ui/src/managed-worktrees`（17 文件 0.9k 行）+ `docs/git/worktree.md`（808 行 spec）                                    | 只有 CLI 侧 `enter-session-worktree`/`reap-session-worktrees` 工具，无 Host 服务与 UI 管理面 | **价值高/成本中（3–5 天）**。与 ACode 已有 session worktree 工具互补；上游 spec 完整，服务+UI 两层清晰。依赖 git 服务既有面                                                |
| A2  | **上下文组成分析**（context-composition）                 | core `runtime/context-composition`（6 文件）+ `services/zcode-agent/contextCompositionClient` + UI usage 面板；spec `apps/zcode-cli/docs/design/v2/model/context-composition.md` | 无（UI 只有 usage 总量，无按来源分类的 context breakdown）                                   | **价值高/成本中（3–4 天）**。对长程任务调试极有用；纯投影链路，不碰权限/执行面。跨 core→services→ui 三层但每层薄                                                           |
| A3  | **对话引用上下文**（conversation-quote-context）          | core `runtime/conversation-quote-context`（4 文件）+ helpers/conversation-quotes + UI 引用交互                                                                                   | 无                                                                                           | **价值中高/成本小（2–3 天）**。选中历史消息引用进 composer；独立特性，协议加一个 payload 字段族                                                                            |
| A4  | **记忆整理 dream**（project-memory-dream/recall 增强）    | core `runtime/helpers/project-memory-dream.ts` + `project-memory-recall.ts`（后台记忆整理：锁、时机评估、dream prompt）                                                          | ACode 有 memory 域（K1 语义召回已做）但无 dream 后台整理                                     | **价值中/成本小（2–3 天）**。挂在已有 memory 生命周期上；需核对与 K1 实现的语义重叠，先做机制对照再决定移植或自研                                                          |
| A5  | **手机输入预测**（input-prediction-sidecar）              | core `runtime/methods/input-prediction-sidecar.ts` + v4 只读查询 `v4/conversation/inputPrediction` + `docs/web-remote-control/mobile-input-prediction.md`（135 行 spec）         | 无                                                                                           | **价值中/成本小（2–3 天）**。手机远控 ghost hint；纯只读查询 + 注入模型执行面，不碰命令 admission。依赖 ACode 手机链路（replayable）已就绪                                 |
| A6  | **guarded 命令解析器**（cmd-readonly / guarded wrappers） | core `tool/cmd-readonly`（4 文件）+ `tool/handlers/guarded/*`（8 文件：env/time/sudo 等 wrapper 穿透、option table、windows-delete）                                             | ACode 有 bash-readonly-policy 族（40+ 文件）但无 cmd/guarded 这层 wrapper 穿透               | **价值中/成本中（3–5 天）**。**先做机制对照**：ACode 的 argv 策略族可能已覆盖部分场景；只移补缺口（wrapper 穿透、Windows delete 守卫），不整包搬。安全面改动需负向测试钉死 |

### B 组：大特性，价值高但工程量大，需单独立项排期

| #   | 特性                                                                                     | 上游落点与规模                                                                                                                                                                                                                                                       | ACode 现状                                                                                | 移植评估                                                                                                                                                                                                                                     |
| --- | ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B1  | **Extension Host 扩展进程**（P1–P4 已实现）                                              | `services/src/extensions`（31 文件 5.2k 行）+ `desktop/src/extension-host`（12 文件）+ `ui/src/extension-slots`（32 文件 3.8k 行）+ `ui/src/plugin-ui`（73 文件 7.5k 行）+ `packages/plugin-api`（npm 类型包）+ `docs/plugins/extension-host.md`（**1722 行 spec**） | 无（ACode 插件只能会话内 MCP 形态）                                                       | **价值最高/成本最高（2–4 周）**。VS Code 式插槽/能力/扩展视图/插件操作会话，是上游 v4 最大架构增量。牵涉 desktop 进程模型、权限授权（P3 写审计）、UI 壳层插槽。建议拆 P1（进程+插槽）→P2（视图+导航）→P3（会话操作+授权）三批，每批独立 spec |
| B2  | **项目侧栏 / 项目模型**（project-sidebar + project-storage + project + remote-projects） | `ui/src/project-sidebar`（96 文件 16.6k 行）+ `services/project-storage`（18 文件 2.1k）+ `services/project`（10 文件 1.2k）+ `services/remote-projects`（8 文件 0.8k）                                                                                              | 无项目层（ACode 以 workspace 为顶级组织单元）                                             | **价值高/成本高（1.5–3 周）**。多 workspace 归组为项目、跨远程源聚合。动 ACode 的 workspaceIdentity/任务列表组织模型，与 windowHostController 投影交织，需先做产品裁决（ACode 是否要项目层）                                                 |
| B3  | **session-control 独立包**（会话操作 CLI/App 双 facade）                                 | `packages/session-control`（17 文件 2.6k 行，managed 模块）+ bootstrap `cli-session-control` + desktop `app-control`（11 文件 2.2k）+ `app-control-navigation`（13 文件）                                                                                            | ACode 有同名协议叶（goal 控制回执）但**语义不同**；无独立 session-control 包与 App 控制面 | **价值中高/成本高（1–2 周）**。上游把会话操作抽成带授权 fence 的独立域（模型不可提供身份/requestId）。与 B1 的 P3 强耦合（插件操作会话走此面），建议随 B1 一起裁决                                                                           |
| B4  | **bots 群聊/话题体系**（group/topic）                                                    | `services/bots` 新增 21 文件（groupSessions/groupReply/topicHistory/topicResource 等）+ core `channel-reply` 工具 + `services/zcode-agent` topic 桥                                                                                                                  | ACode bots 有 6 个 provider（含飞书）但**无群聊/话题会话模型**                            | **价值中/成本中高（1–2 周）**。群内多会话、话题历史附件、@提及解析。依赖 bots 既有面 + 飞书群 API；ACode 用户场景待确认                                                                                                                      |
| B5  | **Gen UI / MCP Apps 沙箱**（gen-ui + pluginSandbox + visualize-plugin）                  | `services/gen-ui`（10 文件 0.4k）+ `desktop/host/pluginSandbox` + `shared/mcp-apps` + `visualize-plugin`（26 文件 skill）+ core helpers/gen-ui-output                                                                                                                | ACode 有 VisualizationArtifactRow/PreviewPane 但无 MCP Apps 沙箱与 widget 状态协议        | **价值中/成本中高（1–2 周）**。模型生成 UI 在沙箱渲染 + 双向状态。ACode 已有 genui-card e2e，先对照现有 visualization 面再定增量                                                                                                             |

### C 组：内容/插件类，按需搬运（多为 skill 资产，工程量小）

| #   | 特性                                              | 上游落点与规模                                                                                                                                                             | ACode 现状                                                | 移植评估                                                                                           |
| --- | ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| C1  | **design-plugin**（HTML 设计稿/原型/deck 工作流） | `apps/zcode-cli/packages/design-plugin`（466 文件但仅 5k 行代码，主体是 design-skeletons 资产）                                                                            | 无                                                        | **成本小（1–2 天）**。skill+资产搬运，登记台账即可；与 ACode 已有 slides/design 技能面重叠需先对照 |
| C2  | **office-runtime 共享查看器**                     | `apps/zcode-cli/packages/office-runtime`（92 文件 11.5k 行，documents/spreadsheets/presentations/pdf 四插件的共享底座）                                                    | ACode 四插件各自带查看器（fork 基线形态），无共享 runtime | **成本中（3–5 天）**。重构型收益：四插件查看器收敛单一实现。纯内部重构，可独立做                   |
| C3  | **ai-elements 组件增量**                          | `ui/components/ai-elements` 62 个 vs ACode 48 个：新增 audio-player/speech-input/transcription/voice-selector（语音族）、jsx-preview/web-preview、inline-citation 等 14 个 | 已有 48 个                                                | **成本小（每个 0.5–1 天）**。按 UI 需求逐个搬；语音族依赖麦克风权限面，需平台适配                  |
| C4  | **stream-animate / design-runtime**               | 两个独立包（1.8k / 2.1k 行），流式动画与设计运行时                                                                                                                         | 无                                                        | **成本低但价值待评估**。先弄清消费方（design-plugin / gen-ui 依赖），随宿主特性一起搬，不单独搬    |

### D 组：不建议移植（与 ACode 产品边界冲突）

| #   | 特性                                                                                  | 上游落点                                                         | 不移植理由                                                                                                      |
| --- | ------------------------------------------------------------------------------------- | ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| D1  | ARMS 遥测增强（19 个新文件）                                                          | desktop/main appTelemetryRuntime 等                              | 本仓核心卖点是无遥测，no-telemetry 回归钉死                                                                     |
| D2  | highspeed（GLM 高速档付费面）                                                         | `ui/highspeed`（17 文件 2.1k 行）+ 协议 modelExecution           | 厂商付费运营面，ACode 厂商服务默认关闭；且与 official-glm-model-id 纠缠                                         |
| D3  | zcode-site-plugin（ZCode Sites 发布站）                                               | 53 文件 7.7k 行                                                  | 依赖 Z.ai 官方托管服务，ACode 无对应后端                                                                        |
| D4  | web-share / share-manage / cloud-content-dialog / marketing-touch / manual-claim-plan | web/share-manage、ui 运营组件                                    | 官方账号/分享云/运营弹窗，全部踩 no-official-platform 边界                                                      |
| D5  | Relay V2 配对 + 手机事件推送                                                          | `docs/web-remote-control/relay-v2-pairing.md`、mobile-event-push | 依赖仓外 Go server（zcode-server）与官方推送服务（agent-im/Nacos）；ACode 无此外部件。若未来自建 relay 可再评估 |
| D6  | Android 客户端壳                                                                      | `packages/android`（9 个 Kotlin 文件 + gradle）                  | 壳工程依赖官方 App 登录/推送体系；ACode 手机走浏览器 replayable 已覆盖                                          |
| D7  | telemetry CLI 包                                                                      | `apps/zcode-cli/packages/telemetry`                              | 同 D1，ACode 已整包删除                                                                                         |
| D8  | 语音输入（composer 语音输入 + ASR）                                                   | `ui/src/voice-input`（11 文件 1.1k）+ zcode-server ASR 接口       | 识别由 zcode-server 的 ASR 完成且只对已登录用户开放（`docs/chat/composer-voice-input.md`）：官方服务与账号面红线；ACode 无该后端，UI 模块无独立消费价值 |

### E 组：ACode 已领先或等价，无需动作

- **tool-search / deferred 工具族**：ACode 已有（11 个同名文件核对命中），且 ACode 的 dynamic-workflow/cli-workflow 拆包比上游更进一步。
- **agent-teams / bigmodel-skills 系列**：ACode 独有，上游没有。
- **协议收敛**：ACode legacy 已退役（M1–M4a），上游 legacy 面还在——此项 ACode 领先，不要被上游 diff 反向拖回。
- **治理体系**：双方都有 architecture ratchet（上游也有 acceptedUpstreamCommits 机制），但模块划分已分叉，各自维护。

## 2. 存量域演进（非新特性，但上游改了很多——按需 cherry-pick）

| 域               | 上游变化量                                                        | 值得关注的点                                                                                                                                                                                                                                                              |
| ---------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| cli/core runtime | +35k 行                                                           | `context-refresh.ts`（新 697 行）、message-history 重写（+564/−85）、subagent 大改（+546/−363）、session-fork-commit 新模块（~1k 行）、mcp 大改（+479/−113）。**fork/rewind 与 subagent 是 ACode 核心卖点，上游演进值得逐块对照**，但都落在双改实质冲突区，只能机制级吸收 |
| cli/core agent   | turn.ts +435/−97、session-history-hydrator +476/−169              | 长程 loop 与历史水合的上游修复，按 bug 清单 cherry-pick                                                                                                                                                                                                                   |
| shared v4 协议   | 58 文件 +2.3k 行                                                  | 新命令/事件词（inputPrediction、highspeed、gen-ui、group 等）随宿主特性走，不单独搬                                                                                                                                                                                       |
| desktop          | +38k 行                                                           | 除 extension-host 外：database-startup 域、hostNetworkCapture 增强、botGroupTaskScope。database-startup 与遥测纠缠，谨慎                                                                                                                                                  |
| e2e 基建         | desktop/test/e2e 大量新夹具 + `packages/e2e-report` + vitest 引入 | ACode 用 node --test，上游转向 vitest + conversation-session e2e 夹具库。**测试基建路线分叉**，夹具思想可借鉴，框架不跟                                                                                                                                                   |

## 3. 建议立项顺序（供裁决）

1. **第一批（小快灵，共约 2 周）**：A2 context-composition → A3 conversation-quote → A5 input-prediction → A1 managed-worktree。每项独立 spec + 台账登记 + 回归测试。
2. **第二批（机制对照后决定，约 1 周）**：A4 memory-dream、A6 guarded 解析器——先写对照报告确认 ACode 已有实现覆盖度，只补缺口。
3. **第三批（大特性裁决）**：B1 Extension Host 是否要、要到什么深度（P1 插槽 vs 全量 P3）；B2 项目层是产品决策。裁决前不动工。
4. **随时可做**：C1 design-plugin、C3 组件增量（按需）。
5. **持续**：第 2 节存量域的 bug 级 cherry-pick，随发现随登记。

## 4. 移植通用闸门（每项都过）

1. spec-first：先立 `packages/*/specs/` 或 `apps/acode-cli/specs/` 对应 spec。
2. 品牌归一：zcode→acode 全量重命名（含 env 前缀、socket 名、协议词），不得残留。
3. 遥测剥离：删除移植代码中的 telemetry/ARMS 挂点，过 no-telemetry 回归。
4. 官方面剥离：账号/付费/云服务挂点默认关闭或删除，过 no-official-platform 回归。
5. 台账登记：`third-party/copied-components.json` 字段齐备（referenceRevision=v4.0.0 `a4b44451`），过 licenses-notices 闸门。
6. 架构门禁：新文件落 managed 模块或登记例外；400 行上限；`pnpm architecture:check --changed` 绿。
7. 验证：`pnpm typecheck` + `pnpm lint` + 对应包测试 + 全量 `pnpm test`，如实报告。

## 5. 第一批移植结果（2026-11-25，feature/upstream-v4-batch1）

| 项 | 处置 | 落点 |
|---|---|---|
| A5 输入预测 | ✅ 已移植+测试 | 20ec34ef |
| A3 对话引用 | ✅ 已移植+测试 | 12f3710f |
| A2a context 分类器 | ✅ 已移植+测试 | 1bb52e81 |
| A4 记忆 Dream 整理 | ✅ 已移植+测试 | b58036ad |
| A6a cmd.exe 只读判定 | ✅ 已移植+测试（安全缺口修复） | 8cc0f2bf |
| C1 design 内置插件 | ✅ 整包移植+测试 | 22b8f894 |
| C3 ai-elements 增量 | ✅ 16 组件移植（audio-player/jsx-preview/inline-citation 依赖缺席不搬） | e7f89181 |
| C4 design-runtime + 浏览器设计模式 | ✅ 整包+五层宿主链移植+测试；stream-animate 判定独立基准 app 不搬 | 45203977（spec: packages/ui/specs/browser-design-mode-port.md） |
| A1 managed-worktree | ✅ 服务+CLI+UI 链已移植+测试（2026-11-25 裁决路线 1；composer 开关/fork 目的地/创建视图/结算交接/worktreeCreated 标记/i18n 已落；CreatingRows 侧栏行+useTaskWorktreePlacement 随 B2-c） | apps/acode-cli/specs/managed-worktree-port.md |
| A2b context 查询/预演面 | ✅ 已移植+测试（2026-11-25 随 B1-c；查询/预演/修订号/Host client/contextPump 全链；预演按 ACode 公告链重写，modelRequestMetrics 遥测剥离） | apps/acode-cli/specs/extension-host-port.md §10 B1-c |
| A6b guarded 协作模式 | ✅ 已移植+测试（2026-11-25 用户裁决「以上游为准」；320 用例） | apps/acode-cli/specs/guarded-collaboration-mode-port.md |
| C2 office-runtime | ✅ 裁定不移植（2026-11-26 复核：ACode 已有等价 previewPane 内联链——docx/xlsx/legacy doc/pptx/pdf 2209 行覆盖同格式，且 .doc 领先；上游 10.2k 行是沙箱面板架构差异，非能力缺口） | apps/acode-cli/specs/office-runtime-port-assessment.md |
| B1 Extension Host | ✅ B1-a/b/c/d 已落地+测试（2026-11-25 裁决以上游为准）：shared 协议面+扩展进程+Main 监管器+Window Host 服务，B1-b UI 插槽与示例插件，B1-c pumps+A2b 查询/预演/修订号；**B1-d** grants 档位链/协议版本/授权状态/审计、sessionsBackend 与 12 个会话能力、网关三段准入复查；**B1-d 剩余批（2026-11-26）**：`@acode/plugin-api` 类型包、mention/sessionActions/plugin-host-queries 协议、**B1-d 会话列表泵（2026-11-26）**：`sessionListPump` 接控制器任务投影（snapshot/delta/rev/截断，desktop Host 注入来源）；**B1-d 会话读连接（2026-11-26）**：`sessionReads` 按会话共享镜像（reset/rows/stale、字节预算、断档重同步）、`readRows` 游标分页、每插件 8 / 全局 32 上限；**B1-d grants 授权 UI 与中继（2026-11-26）**：授权对话框/启用确认/最近操作 hook 面与 `grants.request`/`notifications.show` 中继。**B1-d settings.update（2026-11-26）**：按 userConfig 校验键与值类型后写 user 层。**B1-d 交互回写与插件项目（2026-11-26）**：pluginProjects（按 dataPath/workspace 找或建项目）+ sessionControls（回答审批/提问、切换权限模式，走界面同一套 V4 命令，stale 不发命令）+ 完全访问三态 + controlScope 范围检查 + createSession 插件项目默认。B1-d 面已收口（全部子项落地，不移植面已裁定） | apps/acode-cli/specs/extension-host-port.md |
| B3 session-control | ✅ B3-a/b/c 已落地+测试：独立包 + CLI owner + Host 服务（发现/执行/观察/反 RPC）+ CLI App 工具族（appControlEnabled 门控）+ 桌面导航三层桥 | apps/acode-cli/specs/session-control-port.md |
| B4 bots 群聊 | ✅ B4-a 已落地+测试（2026-11-25 裁决以上游为准）：channel-mention 协议 + 群键/话题回复降级/队列卡片/管理员提醒/结果投递/提及解析；**B4-b 部分（2026-11-26）**：频道回复（可信目标解析/幂等指纹/名字解析复验）+ 群会话与话题输入 schema；**B4 话题链（2026-11-26）**：话题历史读取（边界/检查点/缺口/控制卡剔除）、话题历史附件（资源索引）、任务实时流扇出、话题续接协调、历史资源授权与下载；**B4 CLI 工具面（2026-11-26）**：`TopicResourcePort` + `ReadTopicResource`/`ReplyToChannel`（端口门注册、绑定实际执行输入、快照索引校验、落盘前字节/mime 复验）。**B4 群编排接线（2026-11-26）**：持久化补 group/projectId/hostId/additionalDirectories、群/话题/私聊键分离、群激活（群主/幂等/授权代际）、话题派生只继承配置快照、/enable /disable /history /leave 命令、群投递节流与降级；v4 intent wire 已带 botGroupSource（依赖环经 bot-group-source.ts 叶子模块拆解）（全部子项落地）| apps/acode-cli/specs/bots-group-topic-port.md |
| B5 MCP Apps | ✅ B5-a 已落：协议包 + desktop 内联常量收口。**B5-b 主体已落（2026-11-26）**：main 沙箱全链（registry/CSP/权限闸门/protocol/guest/session）、host 登记桥、renderer relay shell + guest preload、gen-ui 协议与服务；**B5-b 宿主桥（2026-11-26）**：preload `acodePluginSandbox` 命名空间（retained move、截图、释放、gesture、端口 transfer；可逆后台执行租约未移植，ACode 控制器只支持 browser-screenshot）与 `IPlatformService.pluginSandbox` 映射（旧 preload 缺席即整体 undefined）。**可逆后台执行租约（2026-11-26）**：`PluginSandboxExecutionActive` main 侧处理器 + preload 桥（复用 DesktopBrowserScreenshotActivityController，reason 拓宽为 plugin-execution）。**B5-b gen-ui UI 层（2026-11-26）**：plugin-ui 宿主原语（样式变量/hostContext/能力声明/页面 owner/会话动作）+ gen-ui 沙箱页面（page/retainedPage/theme/tweaks）+ useGenUi hook + gen-ui 服务装配（accessor 字段、node 注册、沙箱登记中继 main/host 双侧）+ 登记请求/回执 schema。ACode 差异：上游 ::gen-ui 正文引用投影不移植（ACode 走 ::visualize → artifactRow）。**⛔ 不移植（2026-11-26 裁定）**：gen-ui 运行时资产（visualize/vendor/calendar 约 916K 插件打包物）与上游 `GenUiCard`/`TweakPanel`/`GenUiMessageResponse`——ACode 的对话内卡片是 `v4/VisualizationArtifactRow.tsx`，上游卡片的 expand 放大面已按等价语义并入（同一片段只跑一份、sandbox 能力面不放宽）；copyImage/tweaks 无对应通道，理由见 `packages/ui/specs/gen-ui-visualize-card.md`「放大视图」节 | `apps/acode-cli/specs/mcp-apps-sandbox-port.md` |
| B2 项目侧栏 | ✅ **B2-a 已落（2026-11-26，裁决「B2 项目侧栏 以上游为准」）**：项目层作为侧栏一等实体——基础层（项目顺序/归档分组/分组投影/时间线/视图偏好/树读取）+ 目录 owner（`ProjectDirectoryProvider` 三读面）+ `useProjectTree`（单飞刷新/请求序号/快照稳定化/活动合并/首发门禁/归档清理/Controller 目录与来源修订号）+ 侧栏偏好 + 项目行与任务行 + 项目编辑器与文件夹信任 + 侧栏「项目」分区接线；不移植 `useProjectUnreadSignals`/`useTaskGroups`/`useSourceServerDisplayNames`/`useProjectDisplayOrderSync`/composer 项目菜单（理由见 spec §7.1）。**B2-b**：已连接远端 tab 幂等投影为项目层 Host + 入口（`useRemoteProjectEntrySync`，会话事实仍由 tabStore 唯一持有）；**B2-c**：项目批量管理改为分区菜单打开的对话框（软删/恢复/清理数据）；**B2-d**：分组视图由既有 `WorkspaceGroupedTasksSection` 承担；**B2-e**：设置页项目页签因 `SettingsPage.tsx` 已到 god-component 行数上限，改为分区菜单入口，未新增设置分区。未移植：上游设备分区（远程设备卡/进度条/诊断）与 `ProjectManagement` 设置页版 | `apps/acode-cli/specs/project-sidebar-port.md` |
| B2–B3 其余 | ✅ **B2-c 已落（2026-11-26）**：会话 worktree 位置投影（`ACodeTaskMeta.worktreeRoot/cwd` + `useTaskWorktreePlacement`）与侧栏创建中行 `ManagedWorktreeCreatingRows`（按 workspacePath 过滤 Host 创建记录、点击切 workspace 并展示记录）。项目侧栏本体（B2）已由用户裁决「以上游为准」并落地（见上一行） | `apps/acode-cli/specs/managed-worktree-port.md` |
| D1–D7 | ⛔ 不移植（遥测/官方服务红线，no-telemetry 回归钉死） | 本表 D 组 |

门禁（2026-11-26 复跑实测）：lint 0 errors / architecture new 0 / knip:gate 绿 /
typecheck 通过；全量 `pnpm test` exit 0，22 个测试包全部 `fail 0`
（23 段汇总，design-plugin 的 Playwright 审查用例单包约 8 分钟）。单包规模（2026-11-26）：
shared 529、services 751、desktop 518、ui 1269、core 639、contracts（无 test 脚本）、
acode-cli 1258。之前记录的 services gitPostureGatewayWiring 1 例在全量中已不再出现。
本批另修复了分支内遗留的门禁红灯（knip 治理工件未登记、typecheck 清单断言落后、
design 插件缺 tier 且描述漂移，见 5167b3c0），以及本批自查引入的 design 插件两份宿主
清单不一致（见 2519b1d5）。

**2026-11-26 B2 项目侧栏门禁**：lint 0 errors / architecture new 0 / knip:gate 绿 /
typecheck 通过 / ledger inputs 全绿（2904 项）/ 全量 `pnpm test` exit 0，23 段汇总
`pass 7856, fail 0`。B2 新增测试 20 例：`projectSidebarFoundation`（10）、
`projectSidebarOwner`（7）、`projectSidebarLocaleKeys`（3）。

**2026-11-26 第二批门禁**：lint 0 errors / architecture new 0 / knip:gate 绿 / typecheck 通过 /
ledger inputs 全绿（2904 项，新增 3 项输入哈希已按 CRLF→LF 归一重算，与 CI 口径一致）；
全量 `pnpm test` 全部 `fail 0`（acode-cli 3363、services 778、ui 1278、desktop 528、shared 529）。
第二批新增测试 30 例：`extensionSessionControls`（11）、`botGroupOrchestration`（11）、
`genUiHostPrimitives`（9）、`plugin-sandbox-execution-lease`（4）、`plugin-sandbox-register-relay`（6）
—— 注：后两项 10 例计入 desktop，故 desktop 由 518 增至 528。

**2026-11-26 第三批门禁（可视化卡片放大 / 保存副本 / 模块级审计）**：lint 0 errors（238
warnings，未新增）/ architecture new 0 / knip:gate 绿 / typecheck 通过 / ledger inputs 全绿
（2904 项；新增 `ZCode file menu save copy` 台账条目后 `copied-components.json` 的 inputs 哈希
已按 CRLF→LF 归一重算，与 CI 口径一致）；全量 `pnpm test` exit 0，23 段汇总
`pass 7866, fail 0`。单包：acode-cli 3326、services 771、core 638、shared 529、ui 1308、
desktop 528、server 122、web 41。新增测试 8 例：`genUiVisualizeCard` +2（放大视图结构守护、
`chat.visualize.*` 两语言键齐备）、`workspaceFileSaveCopy` 6（分块拼装/超限零读/缺 size 降级/
尺寸与 mtime 变化/目录拒绝）。首轮全量曾在 `ambient-budget-scheduler` 场景7 以 `waitFor`
10 秒超时失败一次；该文件单独重跑 32/32 通过，空载复跑全量 7866/0——判定为并发负载下的
计时抖动，非代码回归（同一轮里并行跑了 knip 全仓扫描）。

**2026-11-26 第四批门禁（选区批注 UI）**：lint 0 errors（238 warnings，未新增）/
architecture new 0 / typecheck 通过 / knip:gate 绿 / ledger inputs 全绿（2904 项；新增
`ZCode conversation selection comment UI` 台账条目后 `copied-components.json` 哈希已按
CRLF→LF 归一重算）；全量 `pnpm test` exit 0，23 段汇总 `pass 7879, fail 0`。单包：ui 1321
（+13）、acode-cli 3326、services 771、core 638、desktop 528、shared 529。新增测试 13 例：
`conversationSelectionAnnotations`（8）、`selectionCommentAnchors`（5）。锚点的描述/还原依赖
真实 DOM Range，仓库无 jsdom 先例，真机交互未在本批自动化（如实记录）。

**2026-11-26 第五批门禁（设置搜索）**：lint 0 errors / architecture new 0 / typecheck 通过 /
knip:gate 绿 / ledger inputs 全绿（2904 项）；全量 `pnpm test` exit 0，23 段汇总
`pass 7884, fail 0`（ui 1326、acode-cli 3326、services 771、core 638、desktop 528、shared 529）。
新增测试 5 例：`settingsSearch`（索引完整性/拼音匹配/子序列/接线守护/文案）。

**2026-11-26 第六批门禁（附件图片圈画）**：lint 0 errors（238 warnings，未新增）/
architecture new 0 / typecheck 通过 / knip:gate 绿 / ledger inputs 全绿（2904 项）；全量
`pnpm test` exit 0，23 段汇总 `pass 7889, fail 0`（ui 1331、acode-cli 3326、services 771、
core 638、desktop 528、shared 529）。新增测试 5 例：`imagePreviewEditor`（几何/接线守护/文案）。
位图导出（canvas + SVG 序列化）依赖真实浏览器，未做单测，手工验收未在本批执行（如实记录）。

## 6. 上游独有 UI 模块逐项审计（2026-11-26 模块级扫描）

对照方式：上游 `packages/ui/src` 顶层条目逐一比对（上游有、ACode 无同名者），再按依赖与消费面
分类。只列 1–5 节未出现的模块；每项处置都附核证据（前置缺失 / ACode 等价面 / 红线）。

| 上游模块 | 规模 | 用途 | ACode 现状与证据 | 处置 |
|---|---|---|---|---|
| `selection-comment/` | 11 文件 1.2k（`textAnchor.ts` 503） | 选区批注浮层、正文编号标记 | **✅ 已移植（2026-11-26）**：`ui/src/selection-comment/`（锚点/编号/编辑器/标记/动作，KaTeX 分支不搬）+ `lib/conversationSelectionAnnotations.ts`（作用域写操作）+ `v4/selectionAnchoredPosition.ts`（共用定位）+ 能力位 `conversationQuoteComment`（v4 hello）+ tooltip 第三动作 + 发送载荷带 comment + 已发送标记；13 例新测试；spec `conversation-selection-comment.md` | ✅ 已落 |
| `file-menu/` | 14 文件 917 | 文件系统关联应用列表 + 保存副本 | 关联应用族等价面已有：`lib/openWithEditors.ts`、`WorkspaceEditorButtonGroup`、`OpenSplitButton`、platform `ApplicationIcon`/`OpenInEditor*`。「保存副本」**已移植（2026-11-26）**：文件树行上下文菜单 `WorkspaceFileTreeSaveCopyItem`（读前读后 stat 核对、50 MiB 上限、远端经 Host 读字节），spec 见 `packages/ui/specs/workspace-file-save-copy.md`，6 例单测 | ✅ 等价 + 保存副本已落 |
| `settings-search/` | 9 文件 652（含 `pinyin-pro` 依赖） | 设置项模糊搜索 + 行定位高亮 | **✅ 已移植（2026-11-26）**：`ui/src/settings-search/`（索引/匹配/对话框/定位目标）+ `settings/SettingsSidebarNav.tsx`（原左侧导航整体拆出，SettingsPage 1347→1322，棘轮上限内接入）+ `SettingsRow.searchId` 行级定位（首批 25 行：general 16 / appearance 4 / browser 1）；`pinyin-pro` 已是既有依赖；5 例新测试；spec `settings-search-port.md` | ✅ 已落（行级覆盖可继续扩） |
| `image-preview-editor/` | 11 文件 1.4k | 附件图片圈画后写回 composer | **✅ 已移植（2026-11-26）**：`ui/src/image-preview-editor/`（几何/标注/工具栏/手势/状态/渲染壳，按 400 行门禁拆 7 文件）+ 预览对话框图片分支 + composer 接收方注册（仍只经 `addAttachmentFiles` 入队）；下载/复制/系统应用三项动作不搬（ACode 预览只做查看与圈画）；5 例新测试；spec `image-preview-editor-port.md` | ✅ 已落 |
| `voice-input/` | 11 文件 1.1k | composer 语音输入状态机与按钮 | 无语音识别平台端口（全仓 `speechRecognition` 零命中；只有展示组件 `ai-elements/speech-input.tsx`，无后端） | ⛔ 前置缺失（需先建语音平台端口） |
| `preinstalled-tools/` | 6 文件 475 | 桌面帮助菜单的预装工具管理对话框 | 无 utilityProcess 预装工具快照端口（全仓 `preinstalled*` 零命中） | ⛔ 前置缺失 |
| `workspace-config-catalog/` | 8 文件 244 | 配置目录目录表（项目 roots → 配置目标） | 依赖 `sourceSettingsServiceStore`（设备设置源），全仓 `sourceSettings` 零命中 | ⛔ 前置缺失（与 data-sync 同依赖） |
| `data-sync/` | 22 文件 4.2k | 设置 → 数据与统计 → 跨设备同步 | 同上，依赖 source-settings attachment；ACode 无设备设置同步面 | ⛔ 前置缺失 |
| `global-notice/` | 2 文件 245 | 全局通知槽位 | 唯一注册类型是 `highspeed-share` 推广卡（`HighspeedShareNoticeCard`），其余类型一律忽略 | ⛔ D2 红线（官方付费运营面） |
| `TodoPanel` / `SidebarShortcutHint` | 2 文件 | 待办面板 / 快捷键提示 | 上游全仓 0 处挂载（只命中自身），死代码 | ⛔ 不搬（无消费面） |
| `MessageChangeSummaryPanel` | 1 文件 | 变更摘要卡 | 上游只有 manual-review fixture 引用，产品未挂载 | ⛔ 不搬（无消费面） |
| `TaskSearchDialog` | 1 文件 | 全局任务搜索对话框 | 上游无挂载点（只在 services 注释里被提到）；ACode 等价面 `ui/src/command-center/CommandCenterDialog.tsx` + task-index 查询 | 等价 |
| `project-workflow/` | 8 文件 716 | 工作流 run 另存为可复用工作流 | ACode 等价面 `ui/src/settings/saved-workflows/*` + v4 `savedWorkflowStart` 协议 | 等价 |
| `workspace-plugin-preview/` | 目录 | 工作区插件预览 | ACode 已有 `ui/src/WorkspacePluginPreview.tsx` | 等价 |
| `data-sync` 之外的 `remote/`、`remote-connection-flow/` | 目录 | 远端项目连接流程 | 归 B2-b 处置（ACode 远端是「已连接 tab」，连接状态由既有 workspace 行承载） | 见 B2 spec §7.0 |
| `web-remote-control/*`、`ConversationShare*`、`request-security*`、`rewards/`、`marketing-touch*`、`highspeed/` | 目录 | 官方账号/分享/推送/付费运营面 | — | ⛔ D 组 |

结论：模块级扫描的后处置——「保存副本」、选区批注 UI、设置搜索、附件图片圈画均已移植
（§6 `file-menu` / `selection-comment` / `settings-search` / `image-preview-editor` 行）；
语音输入归 D 组（官方 ASR + 登录）；其余为前置缺失（设备设置源/预装工具）、已有等价面、
上游死代码或 D 组红线。

## 7. 净缺口（2026-11-26 收口）

模块级审计的 9 个上游独有 UI 模块全部处置完毕，不再有「前置已具备但未移植」的缺口：

- **已移植**：`selection-comment`（选区批注 UI）、`file-menu` 的「保存副本」、
  `settings-search`（设置搜索）、`image-preview-editor`（附件图片圈画）。
- **归 D 组**：`voice-input`（官方 ASR + 登录态，见 D8）。
- **前置缺失且无消费面**：`data-sync` / `workspace-config-catalog`（依赖 ACode 不存在的设备
  source-settings attachment）、`preinstalled-tools`（无 utilityProcess 预装工具快照）、
  `global-notice`（仅服务于 highspeed 推广卡，D2 红线）。
- **上游死代码 / 已有等价面**：`TodoPanel` / `SidebarShortcutHint` / `MessageChangeSummaryPanel`
  （上游 0–1 处引用）、`TaskSearchDialog`（等价于 ACode 命令中心）、`project-workflow`
  （等价于 ACode saved-workflows）、`workspace-plugin-preview`（ACode 已有同组件）。

**已闭环**：文件「保存副本」、选区批注 UI、设置搜索、附件图片圈画均已于 2026-11-26 落地，
见 §6 的 `file-menu` / `selection-comment` / `settings-search` / `image-preview-editor` 行。

## 8. 设置面差距收口（2026-11-26）

按「上游设置 vs 本仓设置」逐分区核对后的处置。分四类：

### 8.1 已补齐（本批）

| 项 | 内容 | spec / 测试 |
|---|---|---|
| 设置搜索索引覆盖 | 21 → 57 条。补齐本仓实有但未登记的行：supportBundle / agent 行为 6 项 / 用量状态栏 / 工具分组 3 项 / 任务自动归档 2 项 / 数据目录 / 引导 / 外观 6 项（textSize、light/darkTheme、showLineNumbers、wrapLongLines、fontSize）/ 浏览器 5 项 / 记忆 / 电脑控制 2 项 / 新建任务默认值 6 项；并修正 `settings.interfaceMode` 的分区（appearance → general，实际渲染在常规分区） | `apps/acode-cli/specs/settings-search-port.md`；`settingsSearch.test.ts` 新增双向守护（索引条目必须在源码里挂到 SettingsRow 的 searchId） |
| 外观「字体平滑」 | 上游 `settings.fontSmoothing`：仅 macOS 桌面显示，写根 class `font-smoothing-enabled`，CSS 消费 `-webkit-font-smoothing: antialiased`，默认开启，localStorage 持久 + 跨窗广播 | `packages/ui/specs/appearance-preference-axes.md` 邻接；`lib/fontSmoothing.ts` + `store/fontSmoothingState.ts` |
| 设置页「个性化」分区 | 编辑 `~/.acode/AGENTS.md`（CLI 用户级默认指令，注入所有会话）。服务面新增 `ISettingService.getUserInstructions/saveUserInstructions`；100KB 上限与 CLI 读取截断同源；0600 私有原子写；模块级草稿 store（保存中卸载不丢）；仅桌面本地可编辑 | `packages/ui/specs/settings-personalization.md`；`services/test/userInstructions.test.ts` + `ui/test/personalizationSection.test.ts` |

### 8.2 明确不补（红线 / 前置缺失）

| 上游分区 | 结论 |
|---|---|
| `remoteDevices`（设备管理）、`dataSync`（跨设备同步） | 依赖 `sourceSettingsServiceStore`（设备设置源 attachment），本仓不存在；与 §6 `data-sync` / `workspace-config-catalog` 同一前置缺失 |
| `archives`、`shares` | D 组红线（官方账号 / 分享面） |
| `projects` 设置页版 | 项目层已按 B2 裁决落在侧栏；设置页版因 `SettingsPage.tsx` 行数上限未加分区 |
| `agentBehavior` 分区壳 | 本仓把同批开关并入「常规」（toolSearch / 交互行为 / 提问自动继续 / 流式推理与待办 / 模型 I/O 保留 / 原生搜索增强），仅分区组织方式不同，不补壳 |
| `replyLanguage`、`totalTokensReminder`、`agentAlwaysBackground`、`mobilePush` | 后端零命中：`apps/acode-cli/packages` 与 `packages/shared` 均无对应字段或消费点（`replyLanguage` 需要 runtime 的语言提醒注入链，本仓没有）。补 UI 会变成空开关，不补 |

### 8.3 本仓独有（上游没有，保留）

`taskDefaults`（新建任务默认值）、`dynamicWorkflow`、`toolSearch`（工具按需检索分区）、
`officialServices`（Z.AI 服务开关）、`migration`（数据迁移）、外观三轴
（`density` / `textSize` / `reduceMotion`）、工具分组 3 项、Bot 权限本机确认。

### 8.4 门禁实测

`node scripts/typecheck-gate.mjs --only packages` exit 0；`pnpm lint` 238 warnings / 0 errors；
`pnpm architecture:check --changed` violations 356 / new 0 / regrown 0；新增测试
`userInstructions.test.ts` 4/4、`personalizationSection.test.ts` 4/4、`settingsSearch.test.ts` 6/6。

## 9. 非设置面前端差距（2026-11-26 全量目录比对）

设置页之外的前端差距。方法：`packages/ui/src` 全量文件集 `comm`（上游 2127 / 本仓 1853 / 交集 1447），
逐项用「导出名全仓 grep（排除自身目录与 `contract.example.ts`）」判定是否真挂载，再分四类。
本节只列**有用户可见差异**的项；纯脚手架、纯品牌改名、上游死代码不单列。

### 9.1 可直接补（前置齐备，成本从低到高）

| 项 | 上游落点 | 本仓现状 | 影响 |
|---|---|---|---|
| **欢迎页/登录页无窗口控件** | `DesktopOverlayWindowControls.tsx`（10 行），挂 `WelcomeScreen.tsx:58,156` | `WelcomeScreen.tsx` 只有 drag 层（`:20`），无任何窗控；`Root.tsx:1003` 的 welcome 分支只渲染 `RootShell` + `WelcomeScreen`。已核实：`desktopWindowChrome.ts:152,164` Windows/Linux 均 `frame: false`；本仓**没有** `DesktopOverlayWindowControls.tsx`，只有 `DesktopWindowControls.tsx`，其 4 个挂载点（SettingsPage / WorkspaceHeaderActionSection / OccupationOnboarding / AnimatedSidePanePanel）全在 welcome 之后 | 该屏**没有可见的最小化/最大化/关闭按钮**（鼠标无法操作；`Alt+F4` 未被拦截、任务栏仍可用，故不是完全无法关闭）。`DesktopWindowControls` 已有，只需包一层挂上去 |
| **原生媒体控件不跟随应用主题** | `nativeMediaControls.css`（11 行，`video[controls]`/`audio[controls]` 的 `color-scheme`），`styles.css:9` import | 全仓 `video[controls]`/`audio[controls]` 的 `color-scheme` 规则 **0 条**；`<video controls>` 存在于 `ChatMediaAttachmentPreviewDialog.tsx:150`、`previewPaneMediaContent.tsx:43,55`。本仓 `useTheme.ts:46` 的 `root.style.colorScheme` 只在 `data-acode-browser-theme-surface` 存在时生效，该属性**仅 `packages/web/index.html:35` 设置**，桌面 renderer 的 `index.html` 无此属性也无 `color-scheme` meta | 桌面端原生控件条跟随 **OS** 明暗而非应用主题：深色应用 + 浅色系统 = 白色控件条 |
| **中文紧贴 URL 不被识别为链接** | `lib/markdownCjkBareUrl.ts`（196 行），`message.tsx:1980` 调用 | 无此归一化 | 中文正文里 `详见https://example.com/a` 整段不成为链接（GFM 的 CJK 边界问题） |
| **MCP 工具进度条** | `ToolCallProgressIndicator.tsx` + `toolProgressSchema` 含 `fraction`/`total`/`message` | `toolProgressSchema`（`toolDisplay.ts:213`）只有 `bytes`/`previewLine`/`updatedAt`，且 `bytes` 是**必填**（上游为可选）；`ToolCallBlocks/` 内无任何 `progress` 读取 | MCP 长调用只有「运行中」，没有百分比/进度文案。补齐需协议与 UI 两侧同改 |
| **任务行悬停详情卡** | `task-row-hover/`（6 文件 440 行，卡片本体 360 行：目录、最近活动、HEAD、变更数），挂上游 `grouped/task-row.tsx:496` 与 `TaskListItem.tsx:886` | 无。前置齐备（已逐个核实存在）：`lib/taskChangeSummary.ts`、`WorkspaceHeaderSections/WorkspaceLastActivity.tsx`、`WorkspaceHeaderSections/WorkspaceContextPath.tsx`、`components/ui/hover-card.tsx` | 侧栏无法在悬停时看任务的目录/分支/改动量 |
| **动态工作流模式图标** | `components/icons/dynamicWorkflowModeIcons.ts`（34 行，3 个模式图标），挂上游 `settings/DynamicWorkflowModeSetting.tsx:13-15` | `settings/DynamicWorkflowSection.tsx:2` 只用 `CircleIcon` 一个图标（`:111`），三档渲染同一图标 | 三档模式在设置页长得一样 |
| **设置页「归档管理」分区** | `project-sidebar/ArchiveManagement.tsx`（189 行）+ `ArchiveGroupCard` + `useArchiveManagement` | `project-sidebar/archive-view.ts`（56 行）**生产代码零消费者**，只被 `packages/ui/test/projectSidebarFoundation.test.ts:10` 引用（已核实：`packages/ui/src`、`desktop/src`、`services/src` 均无 import）；侧栏 `WorkspaceArchivedTasksFlatSection` 是平铺列表，不是分组管理页 | 归档任务无法按项目/主机分组检索、排序、批量清理；已移植的分组逻辑目前只被测试用到 |
| **MCP App 卡片 / 插件 UI 侧栏 tab** | `plugin-ui/`（72 文件）：`PluginUiCard`、`PluginUiSidePane`、`PluginUiFollowUpDialogHost`、`PluginUiModelContextChip`、`PluginUiLauncherItems` | 首版已落**工具卡**：CLI 侧 `_meta.ui` 归一化 + `display.ui` 投影 + `v4/mcp/readResource`，UI 侧 `readPluginUiPresentation`/`useMcpAppCard`/`McpAppCard`（沙箱页面复用 Gen UI 承载面）。仍缺侧栏面板（`ui.surfaces[]`）、后续消息对话框、模型上下文 chip、启动页入口 | 插件能在工具结果里跑自己的页面；页面回调（tools/call、resources、sampling、updateModelContext）因缺 `pluginUiBridgeService` 未开，侧栏/面板面未做 |
| **扩展日志面板 / 扩展 @ 提及 / 扩展权限节** | `extension-slots/`：`ExtensionLogsPane`、`useExtensionMentionGroups`、`ExtensionPermissionsSection`、`useFileViewerRouter` | 本仓有 `ExtensionViewPane`、`NavPrimarySlot`、`ComposerStatusSlot`，以及本批补齐的 `ExtensionLogsPane`（开发者工具分区）、`ExtensionPermissionsSection`（插件详情页）、`useFileViewerRouter`（文件打开路由，含 file input 与标签）；仍缺 `useComposerMentionGroups` | @ 提及仍未接：`IExtensionsService` 没有候选项查询方法（`executeCommand` 返回 void），需 P2c 服务与命令返回值；日志/权限/文件查看器已可用 |
| **session fleet 工具卡** | `ToolCallBlocks/session/`（`session.tsx` + `ToolDetailSection`） | CLI 侧 7 个工具契约齐备（`contracts/src/tools/session-fleet.ts`），UI 无卡片 → 落 `FallbackToolCallBlock` | `ListSessions`/`SendToSession`/`HandOffToSession` 等只能看到裸 JSON |
| **Worktree 管理弹窗** | `project-sidebar/ManagedWorktreesDialog.tsx`（601 行：列表/移除/prune） | 只有创建面（`managed-worktrees/` 的创建行与分支选择），无列表与清理入口；`git.managedWorktree.dialog.prune` 文案键存在但**零消费者**。Agent 侧有 `ReapSessionWorktrees` 工具（`contracts/src/tools/session-worktree.ts:25`），但那是模型可调的、按天数的批量清理，不是用户可见的列表 | 用户无法在界面里看到有哪些 worktree、逐个移除或 prune |
| **完成卡「保存 / 再次运行」** | `project-workflow/`（716 行）+ `WorkflowSavePopover`(260)/`WorkflowSaveFields`(251)/`workflowRunSave`(109) + 后端 `workflows/save` RPC（`shared/src/zcode-protocol/index.ts:4522`） | 都没有。注意区分：本仓有 `SaveWorkflow` **工具卡**（`renderers/save-workflow.tsx` + `SaveWorkflowPermissionBlock.tsx`，消费 `chat.toolCall.workflow.save.*`），那是模型调 SaveWorkflow 工具时的展示；上游完成卡那套用的是另一组键 `chat.toolCall.workflow.saveRun.*`（上游 33 个，本仓 **0** 个）。`workflows/save` 命令本仓不存在（精确 grep 无命中） | 跑完的工作流不能一键存成可复用定义（需模型再调一次 SaveWorkflow 工具），也不能按原实参重跑 |
| **确认窗可调 run 设置** | `WorkflowAskSettingsLines`/`Parts`/`workflowAskSettings`（约 550 行）+ `permissionWorkflowSettings.ts` + CLI `adjustable_settings` | CLI 契约无 `adjustable_settings`/`model_bindings` 字段；UI 无对应块 | 确认窗里不能改子代理模型/并发数，只能整窗拒绝后让模型重来 |
| **工作流时间线 hole/fill 可视化** | `timeline-holes.ts`(344) + `timeline-frames.ts`(240) + `WorkflowTimelineFills`(300) + `use-fill-growth`(78) + `WorkflowStreamChevrons`(110) + `WorkflowHoleParts`(101) + `app-shell/WorkflowRunFillFrames`(152) + `WorkflowRunHoleParts`(148) | 只有 `WorkflowRunHoleRow.tsx`（140 行只读行，挂在 `WorkflowRunSidePane.tsx:401`）；`TimelineStation`（`timeline-model.ts:86-106`）无 `hole`/`fill` 字段，`timeline-model.ts` 与 `WorkflowTimeline.tsx` 内 `hole`/`fill` 关键字**零命中**，无流轨 chevron，无补全生长动画。协议侧 `pendingHoles` 是有的（`shared/src/acode-protocol-v4/workflow-runs-holes.ts`） | 挖洞-填充在时间线上看不见：洞停在哪个站、补全后占了哪片区域都没有视觉 |
| **side-pane 完整视图** | `side-pane-full-view/`（1166 行）：面板占满对话区、对话变第一个 tab、浮动输入窗 | `app-shell/AnimatedSidePanePanel.tsx:721` 有注释掉的「Expand Panel」按钮，注释原文即「相关逻辑已删除」 | 面板无法临时全屏；宽表格/长 diff 只能在窄面板里看 |
| **多语言 ja-JP / ko-KR / ru-RU** | 上游 `Locale = "zh-CN" \| "en-US" \| "ja-JP" \| "ru-RU" \| "ko-KR"`，5 份词典 | 本仓 `Locale = "zh-CN" \| "en-US"`，2 份 | 只有中英两语 |

**已补（2026-11-26）**，表中对应行保留作为历史对照：

| 项 | 提交 | spec / 测试 |
|---|---|---|
| 欢迎页/登录页窗口控件 + 原生媒体控件跟随主题 | `ca832f6b` | `packages/ui/specs/desktop-chrome-and-media.md` / `desktopChromeAndMedia.test.ts` 5 例 |
| 中文紧贴 URL 按 CJK 边界截断 | `0c5319e2` | `packages/ui/specs/markdown-cjk-bare-url.md` / `markdownCjkBareUrl.test.ts` 8 例 |
| MCP 工具进度条（协议 + CLI + UI 五层） | `f44cc74f` | `apps/acode-cli/specs/mcp-tool-progress.md` / 12 例 |
| 设置页「归档管理」分区 | `730d473a` | `packages/ui/specs/settings-archives.md` / `settingsArchives.test.ts` 8 例 |
| Worktree 管理弹窗 | `c3421c2d` | `packages/ui/specs/managed-worktrees-dialog.md` / `managedWorktreesDialog.test.ts` 9 例 |
| 任务行悬停详情卡 | `82ebdaa6` | `packages/ui/specs/task-row-hover-details.md` / `taskRowHoverDetails.test.ts` 10 例 |
| 动态工作流模式图标 | `36f290dd` | `packages/ui/specs/dynamic-workflow-mode-icons.md` / `dynamicWorkflowModeIcons.test.ts` 6 例 |
| session fleet 工具卡 | `57636701` | `packages/ui/specs/session-tool-cards.md` / `sessionToolCards.test.ts` 12 例 |
| 完成卡「保存 / 再次运行」（后端 `workflows/forRun` + `workflows/save`，UI 在 run 详情侧板） | `b2a20c0a`（后端）+ `0ec0dda8`（UI） | `apps/acode-cli/specs/saved-workflows-run-surface.md` / `saved-workflows-run.test.mjs` 10 例；`packages/ui/specs/workflow-run-save.md` / `workflowRunSave.test.ts` 7 例。聊天区完成卡未接（工具卡上下文不带远端身份），见 UI spec §4.5 |
| 侧边面板全屏（首版：占满窗口 + 每 workspace 记忆） | 本批 | `packages/ui/specs/side-pane-full-view.md` / `sidePaneFullView.test.ts` 5 例。对话 tab 与浮动输入窗未做（需改壳层布局），见 spec §4 |
| 工作流洞与补全可视化（脊线洞站 + 补全徽标） | `fec3a725`（溯源）+ 本批（UI） | `apps/acode-cli/specs/workflow-holes.md`「补全溯源」/ `workflow-holes.test.mjs` 新增 V 组 5 例；`packages/ui/specs/workflow-timeline-holes.md` / `workflowTimelineHoles.test.ts` 8 例。视觉收敛为洞站 + 徽标（无区域头/生长动画/虚线轨道），见 UI spec §4 |
| 确认窗可调 run 设置（子代理模型 / 并发上界） | `60775537`（CLI）+ 本批（UI） | `apps/acode-cli/specs/workflow-confirmation-settings.md` / `workflow-confirmation-settings.test.mjs` 17 例；`packages/ui/specs/workflow-confirmation-settings.md` / `workflowAskSettings.test.ts` 7 例。上界用本机天花板（上游是默认并发），无 `model_bindings`，见 UI spec §4 |
| 多语言 ja-JP / ko-KR / ru-RU | 本批 | `packages/ui/specs/multi-language.md` / `localeDictionaries.test.ts` 4 例。上游同名词典按键移植（占位符集一致才采用），约 1.2k 个 ACode 自有键暂用英文原文，见 spec §3 |
| MCP App 工具卡（display.ui + v4/mcp/readResource + 沙箱卡片） | 本批 | `packages/ui/specs/mcp-app-card.md` / `mcp-app-display.test.mjs` 5 例 + `mcpAppCard.test.ts` 3 例。页面回调面未开（缺 pluginUiBridgeService），侧栏面板/后续消息/上下文 chip 未做，见 spec §4 |
| 扩展日志面板 / 扩展权限节 / 文件查看器路由 | 本批 | `apps/acode-cli/specs/extension-host-port.md`「B1-b 剩余批」/ `extensionLogs.test.ts` 6 例 + `extensionSlots.test.ts` 新增 1 例。日志挂开发者工具面板（上游是独立标签）；权限节挂插件详情页；file.viewer 只接 view target，surface 随 B5；@ 提及因缺服务方法未移植 |

### 9.2 上游死代码（不补）

`components/ai-elements/{audio-player,inline-citation,jsx-preview}`、`components/ui/{carousel,radio-group,smooth-metric-value}`、
`manual-claim-plan/*`、`MessageChangeSummaryPanel`、`TodoPanel`、`SidebarShortcutHint`、
`ModelTrajectoryAssistantDetailCard`、`TaskSearchDialog`、`quickpick/QuickPickCommandDialog`、
`feedback/` 的 6 个未挂载文件（`FeedbackProcessView`/`TicketDetail`/`feedbackProgress`/`feedbackTimeline`/`FeedbackSupplementComposer`/`feedbackScreenshotDraft`）、
`lib/` 里 21 个全仓零引用文件（`patchDiffOptions`/`planModeTool`/`taskRestoreRuntime`/`contextCompactionRuntime` 等）。
判定依据：导出名在全仓 `packages/` 内零引用（自身目录与 `contract.example.ts` 除外）。

另有 `WindowsCaptionMenuButton.tsx`（312 行）：上游 `docs/windows-caption-help-menu.md` 明确记载
2026-09 起「不再挂载」，全仓零引用；本仓同样没有 → 等价，不补。

### 9.3 红线 / 前置缺失（不补）

| 上游模块 | 规模 | 结论 |
|---|---|---|
| `components/marketing-touch/`(1457) + `cloud-content-dialog/`(1154) + `global-notice/`(245) + `sidebar-activity/`(23) | 2879 | D2/D4：领 token banner、运营弹窗、云内容；本仓零营销面 |
| `highspeed/`(2965) + `v4/highspeed/` + `CodingPlanBillingDiscount.tsx`(331) | 3655 | D2：官方付费档位与折扣面 |
| `rewards/`(383) + `web/share/` + `web/share-manage/` + `ConversationShare*`（root 3 + `conversation-share-interaction/` 13 文件） | 约 1.9k（share 部分） | D4：官方账号 / 分享云 |
| `web-remote-control/`（本仓 `WebRemoteControlDialog` 是 Bot Channel 配置，语义不同）+ `remote-connection-flow/`(2850) + `remote/`(453) | 约 4.4k | D5：依赖仓外 relay；本仓手机远控走 replayable 浏览器链路 |
| `data-sync/`(4151) + `workspace-config-catalog/`(233) + `settings-scope/`(775) + `web/.../sourceSettingsServicePortBridge` | 约 5.2k | 前置缺失：`sourceSettingsServiceStore`（设备设置源 attachment）本仓不存在 |
| `voice-input/` | 1082 | D8：官方 ASR + 登录态 |
| `preinstalled-tools/` | 464 | 前置缺失：无 utilityProcess 预装工具快照端口 |
| `v4/telemetry/*`（7 文件）+ `lib/` 遥测族（19 文件）+ `onboarding/useOnboardingTelemetry` + `ToolCallBlocks/ToolPresentation` | 约 6.4k | D1：本仓零遥测代码（`grep -i telemetry packages/ui/src` 零命中） |
| `request-security-edition/`(68) + `request-security.ts`(6) + `web/auth/` | 约 1k | 官方登录/请求签名面 |
| `project-sidebar/{RemoteProjectPicker,RemoteProjectList,RemoteProjectMenu,RemoteConversationDisconnected,HomeOnlyWorkspaceRows,OfflineRemoteProjectRows}` | 约 600 | 本仓远端 workspace 是「已连接 tab」形态，连接状态由 workspace 行承载（B2 裁决）；远程断连无独立横幅是已知差异 |

### 9.4 本仓领先（上游没有，保留）

团队面板（`Team*` 11 文件 + `TeamSidePane*` 5 文件）、统一编排侧板（`OrchestrationSidePane` + `orchestrationPanelModel`）、
composer 用量状态栏（`v4/composer/usage-bar/` 16 文件）、对话状态面板（`v4/conversation-status-panel/` 12 文件）、
提示词润色（`usePromptPolish`/`PromptPolishButton`）、可视化沙箱（`lib/visualization*` + `VisualizationArtifactRow`）、
页内查找（`find-in-page/`）、文件类型图标（`components/FileTypeIcon` + `fileTypeIconMap`）、
工作区文件「保存副本」、选区批注、附件图片圈画、设置搜索、个性化分区、外观三轴。

### 9.5 结论

- **真正会让用户「觉得跟上游差很多」的**（原文清单，已完成项划掉）：
  ~~欢迎页无可见窗控按钮~~、~~桌面端原生媒体控件不跟随应用主题~~、~~中文紧贴 URL 不可点~~、
  ~~归档管理页缺失~~、~~worktree 无用户可见的列表/清理~~、~~完成卡不能保存/重跑工作流~~、
  ~~工作流洞与补全在时间线上看不见~~、~~side-pane 不能全屏~~（首版：占满窗口）、
  ~~确认窗里不能改 run 设置~~、~~多语言只有两语~~、~~扩展排障无日志/权限面~~、
  ~~插件 UI 只能在页面层跑~~（首版：工具结果卡）。
- 其余差异是上游死代码、D 组红线，或本仓产品模型（远端 tab 形态、无营销面、无遥测）决定的不补项。
- **已完成（2026-11-26/30）**：9.1 前十一项全部落地，见上方「已补」表（窗控/媒体、CJK URL、
  MCP 进度、归档管理、worktree 弹窗、悬停详情卡、模式图标、session fleet 工具卡、
  完成卡保存/重跑、洞与补全可视化、side-pane 全屏首版、确认窗可调 run 设置、
  扩展日志/权限节/文件查看器路由、MCP App 工具卡首版）。剩余：插件 UI 侧栏面板与页面回调面
  （需 `pluginUiBridgeService`）；扩展 @ 提及等待 P2c 服务方法。三项已知的后续收口：
  聊天区完成卡接「保存 / 再次运行」需要先把远端身份穿进 `ToolCallBlockRenderContext`
  （UI spec `workflow-run-save.md` §4.5）；洞可视化在聊天卡横向时间线上未接、且不画
  补全区域头与生长动画（UI spec `workflow-timeline-holes.md` §4）；side-pane 全屏没有
  「对话成为第一个 tab」与浮动输入窗（UI spec `side-pane-full-view.md` §4）。
