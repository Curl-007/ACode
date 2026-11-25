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
- app-control-navigation 的窗口桥：desktop 已有 windowHostProcessMap/窗口生命周期，
  electronBridge 按既有 host 句柄接线，不新建第二份窗口注册表。
- B3-b 事件顺序：可信 binding → 项目目录授权快照 → 最终同步 fence/来源代际复验 →
  原 V4 command FIFO admission；观察独立订阅 desktop-continuous，不改手机 replayable 链路。
- 客户端扩展来源：ACode 尚无 `supportsExtensionInputSource` 能力位时明确 `unavailable`，
  不发无来源输入；`AppControlServiceHandle` 只在进程内交接，不注册 RPC 频道。
- 远端创建：ACode Source Server identity resolver 未注入时明确 `unavailable`，不回落本地路径。

## 4. 验收

- contract.test.ts（176 行）全过；testing/index.ts 的手动 deadline/deferred/feed 用例可跑。
- CLI facade 8 方法与 App facade 12 方法的输入/输出/越权复验（上游 contract.test 覆盖）。
- B3-b/B1-d 验收随各批补。
