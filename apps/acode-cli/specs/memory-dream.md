# Spec：项目记忆 Dream 整理（A4）

> 状态：第一批上游移植 A4（`docs/upstream-v4-feature-parity-2026-11-23.md`）。
> 来源与许可：机制移植自 `zai-org/ZCode` v4.0.0（Apache-2.0，Copyright 2026 Z.AI Co., Ltd，
> commit `a4b44451`），上游落点 `memory/dream.ts` + `runtime/helpers/project-memory-dream.ts`。
> 台账登记 `third-party/copied-components.json`（ZCode memory dream）。
> 提示词恒英文（prompt-language-policy.md R1，上游 dream prompt 本就英文，逐字保留机制）。

## 1. 与 ACode K1 语义召回的重叠裁决（侦察结论）

- 上游 recall 是「selector 选路径 + prefetch」双分支（default-index / semantic-recall）；
  ACode K1 是独立语义检索管线（BM25/embedding + J3-2 injector 四层去重）。**两者机制不同，
  本批不搬上游 recall 重构**——只搬 dream 整理本身。
- dream 修改文件后的失效：上游 `invalidateProjectMemoryRecallPaths` 清 recall state + prefetch；
  ACode 等价物 = 清 `readFileState` 对应路径条目（Read 缓存失效）+ K1 injector 的
  **注入前重验证天然覆盖**（签名含 mtimeMs/contentHash，dream 改盘后 `entry-modified` 拒绝，
  fail-closed 既有语义，无需新增失效 API）。去重账本按 contentHash 键，新内容自然可再注入。
- `inContextPaths` 判定：上游查 recall state.recalledPaths；ACode 无该状态，改查
  readFileState（Read 过的文件）+ MEMORY.md 恒在上下文（index 注入）。语义等价保守。

## 2. 触发语义（沿上游：**不自动触发**）

上游生产链路无 dream 自动调度（`runProjectMemoryDream` 仅测试直调；注释明示
「当前产品链路不自动触发 Dream；保留可等待的 handler」）。本批同样：
- 交付 `runProjectMemoryDream(runtime, {traceContext})` 可等待 handler + 时机/锁/门槛纯函数。
- turn-loop 消费 `pendingMemoryUpdate` → `memory_update` reminder（一次性，取出即消费）。
- 自动调度接线**不做**（与上游一致，待产品裁决；spec 登记为后续项）。

## 3. 机制（移植面）

### memory/dream.ts（新文件，纯 IO 边界在 memory 域内）
- `evaluateAutoDreamTiming`：距上次整理 <24h skip(minimum-interval)；距上次扫描 <10min
  skip(scan-throttled)；否则 scan。
- `acquireDreamLock`：`.consolidate-lock` 文件，写 pid + write-readback 定所有权；
  新鲜（<1h）且 pid 存活 → null（他人持有）；失败恢复 `restoreDreamLockAfterFailure`
  （priorMtime=0 删锁，否则 utimes 回拨）。
- `readDreamLastConsolidatedAt`：锁文件 mtime（无锁=0）。
- `buildMemoryDreamPrompt`：四阶段（Orient/Gather/Consolidate/Prune+index），英文沿上游；
  工具约束声明（只读 shell + 记忆目录内 .md 删除）。**两处 ACode 适配**：
  ① 上游 Phase 1/2 的 `logs/`/`sessions/` 活动流指引删除（ACode 无该目录结构，extraction
  不产活动日志）；② 上游「Reconcile against CLAUDE.md」段删除（ACode 项目指令是 AGENTS.md
  且 dream 工具面只读 shell + 记忆目录写，无权改项目指令文件；reconcile 语义由 extraction
  的既有查重承担）。其余逐字保留。
- `collectDreamTouchedPaths`：Write/Edit 的 file_path + Bash rm 的记忆目录内 .md 路径
  （analyzeBashCommand 解析，resolveContainedMemoryFilePath 收口）。

### runtime/helpers/project-memory-dream.ts（新文件）
- `selectProjectDreamSessions`：同 workspace（identity 优先，否则 realpath 目录）、
  Main 等价 taskType（isMainMemoryTaskType 导出复用）、排除当前会话。
- `runProjectMemoryDream`：memory 启用 + 本地 + sessionStore/fileSystemPort/modelIoDir 齐备；
  时机 gate → 最近 transcript mtime > 上次整理 的会话 ≥5 → 拿锁 → prompt →
  **ACode runMemoryAgentLoop**（executeTool 单数 + isScopeStillCurrent + memoryWriteLifecycle，
  沿 extraction 同款驱动，不搬上游 entries/renderRequest 版 loop）→ touched paths →
  pendingMemoryUpdate + readFileState 失效；失败恢复锁。maxTurns=50。
- `consumePendingProjectMemoryUpdate`：取出即消费，产 `memory_update` reminder entry；
  正文英文（ambient context 指引 + stale 文件重读提示）。
- turn-loop 接线：每轮请求前检查 pendingMemoryUpdate（Dream 可能在同 turn 首个请求期间完成），
  经 commitTurnRequestEntries 注入；**ACode 无 persistAnnouncements**，per-request 档不落库
  （冷恢复后下一 turn 重新评估，与上游 per_current_turn descriptor 一致）。

### 状态所有权
- `memoryDreamLastScanAtMs` / `pendingMemoryUpdate` 挂 RuntimeSidecarOwner
  （runtime-sidecar.ts 扩两字段 + 端口），沿 R1-01 B4 纪律，不加扁平可写字段。
- `memory_update` 进 SYSTEM_REMINDER_PER_REQUEST_SOURCES + descriptor
  （current_turn/per_current_turn，不进 persisted/contracts 枚举，R7 断言覆盖）。
- contracts `ModelApiOperation.ProjectMemoryDream` + querySource 映射（System actor）。

## 4. 验收场景（测试钉死）

1. 时机：24h 内 skip、10min 扫描节流、过期 scan。
2. 锁：新鲜+活 pid 拒；write-readback 定所有权；失败恢复（删/回拨）。
3. 会话选择：identity/目录两路、taskType 过滤、排除当前。
4. touched paths：Write/Edit/rm 三路，目录外与非 .md 拒。
5. update 消费：取出即消费、reminder 正文含 stale 提示；turn-loop 注入后清空。
6. dream 执行：门槛（<5 transcript 不跑）、scope guard、失败恢复锁（集成桩）。

## 5. 不做

- 不自动调度（上游同）；不搬上游 recall 双分支重构；不动 K1 语义管线；
  不搬上游 entries 版 memory-agent-loop（ACode 版有 scope guard + 写侧生命周期，更强）。