# Spec：session-control 独立包 + App 控制面（上游 v4 B3 + B1-d）

> 状态：实施中。裁决：**以上游为准**（2026-11-25）。对照基线 zai-org/ZCode v4.0.0（a4b44451）。
> 上游规格：packages/session-control/src/CONTRACT.md + docs/architecture/zcode-app-control-design.md §7。

## 1. 范围与批次

B3 = session-control 独立包（契约 + CLI/App facade + 边界/等待用例）+ CLI 端口适配
+ services/app-control（Host owner）+ B1-d（extensions sessions 能力 + grants 授权 + plugin-api 类型包）。
- B3-a（本批）：packages/session-control 整包移植（contract/application/domain/testing），
  纯用例无进程依赖；contract.test.ts 移植。CLI 端口适配（cli-session-control）同批。
- B3-b（已实现 Host 层）：services/app-control（可信 bind/bindClient、发现目录、执行、观察、
  reverseRpc）与 createLocalServices 的 onAppControlServiceCreated 交接；扩展来源能力位与
  V4 source 线格式/持久化同批。desktop app-control-navigation 与 CLI App 工具消费端归 B3-c。
- B1-d（随 B3-b）：extensions sessionsBackend/sessionReads/sessionControls/grantsStore/
  auditLog/grants UI；plugin-api 类型包（从 extension-host-protocol 导出，不手写第二份）。

## 2. 产品规则（照上游，逐条见上游 CONTRACT.md）

- 调用形态恒为 `(trustedContext, input)`；模型输入不能提供身份、权限或 trace。
- 指向已有会话只暴露 sessionId；完整引用由端口 resolveSession 解析后走原授权。
- requestId 是端口必填幂等键，不由模型提供（工具层注入 retryOf ?? toolCallId）。
- App 授权 scope: host|project|workspace；发现链 discoveryScopes 缺省回退 allowedScopes。
- wait：默认 30s 上限 300s；同 epoch 严格递增 revision；重复事件去重、换代失效。
- CLI readAnyLocalSession 只放宽 listSessions/readSession。

## 3. ACode 适配差异

- 品牌与包名：@acode/session-control；sourceServerId 形状保留（remote-projects 已有该词）。
- ACode 无 zcode-app-control 的 source server 注册表：discovery 的 source 枚举走
  remote-projects/连接注册表既有面；无 source 时按本机单源处理。
- 无遥测：execution 的观测只进 ServiceLogger，不接官方平台。
- 会话身份：ACode session id 既有 `sess_*` 与 `session_*` 两种格式，identifierSchema 原样接受。
- 删除语义：ACode `SessionInfo.time` 没有 `deleted`，`getSession` 在物理删除后返回 `null`。CLI 读取端口按记录不存在处理，不新增软删除字段或伪造删除时间。
- CLI 端口拆分：owner 唯一持有 roots、来源代际、幂等回执与 operation 观测；读写投影与执行变更分属独立 adapter。Core 仍是 accepted input 队列唯一 owner。
- app-control-navigation 的窗口桥（B3-c 落地）：线协议收在 `@acode/shared/app-control/navigation`
  （shared 是通道词表与运行时 schema 的唯一来源，desktop 只做 Electron 接线）；main 侧窗口
  surface 以 BrowserWindow 为键（WeakMap），不新建第二份窗口注册表；IPC 过
  `platformIpcRegistry` 工厂（sender = app-renderer，载荷过 shared schema）。host 侧端口实现
  services 的 `AppControlNavigationPort`，回执按 requestId 归位；renderer 侧 handler 以
  generation 隔离，新请求 superseded 旧请求。
- B3-b 事件顺序：可信 binding → 项目目录授权快照 → 最终同步 fence/来源代际复验 →
  原 V4 command FIFO admission；观察独立订阅 desktop-continuous，不改手机 replayable 链路。
- 客户端扩展来源：ACode 尚无 `supportsExtensionInputSource` 能力位时明确 `unavailable`，
  不发无来源输入；`AppControlServiceHandle` 只在进程内交接，不注册 RPC 频道。
- 远端创建：ACode Source Server identity resolver 未注入时明确 `unavailable`，不回落本地路径。

## 3.1 B3-c 装配顺序（CLI 工具面 + 桌面导航）

1. Host 每次物化会话前推送 `appControlEnabled`（值 = 本 Host 是否持有 App-control facade），
   CLI 落进程级缓存；**能力位由 Host 装配决定，不由设置应答方声明**。
2. CLI `createRecord` 在 `appControlEnabled` 且当前是独立产品根（fork / 无父的
   interactive / workflow_parent）时注入 `sessionControl` 绑定；子代理与工作流子会话不继承。
3. 绑定存在 → core 注册 App 工具族（12 个）；不存在 → 整族不注册，既有舰队工具不变。
4. `openSession` 走 Host 反 RPC → services `navigation` 端口 → host 桥 → main 窗口 surface
   → renderer handler；任一段缺席都返回 `unavailable`，不伪造 opened。
5. `navigation` 端口只在 desktop local host 注入：远端 Host 与手机没有 Electron 通道，
   `openSession` 因此不进 `availableActions`。

## 4. 验收

- contract.test.ts（176 行）全过；testing/index.ts 的手动 deadline/deferred/feed 用例可跑。
- CLI facade 8 方法与 App facade 12 方法的输入/输出/越权复验（上游 contract.test 覆盖）。
- B3-b/B1-d 验收随各批补。
- B3-c 验收：`packages/desktop/tests/app-control-navigation.test.mjs`（6 例：未登记 renderer
  拒绝、uiTarget/重复/旧代际拒绝、dispose 收口、host 端口取消与 dispose、代际失效双重校验、
  renderer superseded 与卸载）；`packages/services/test/appControlService.test.ts` 覆盖
  `sendToSession` 来源注入与客户端无来源 fail-closed。
