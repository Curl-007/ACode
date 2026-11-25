# Spec：cmd.exe 只读判定与 guarded 缺口裁决（A6）

> 状态：第一批上游移植 A6（`docs/upstream-v4-feature-parity-2026-11-23.md`）。
> 来源与许可：`bash-cmd-readonly-policy.ts` 移植自 `zai-org/ZCode` v4.0.0（Apache-2.0，
> Copyright 2026 Z.AI Co., Ltd，commit `a4b44451`）。台账登记 `third-party/copied-components.json`。
> 侦察结论：A6 原描述「guarded 解析器」实为两个独立面，本批只做安全缺口修复面。

## 1. 侦察裁决：A6 拆两半

### A6a（本批实施）：cmd.exe 只读判定 —— ACode 真实安全缺口

**缺口**：ACode `resolveBashPermissionCapability`（bash.ts）与 memory-agent-loop 的 Bash 判定
都只用 `isRuntimeReadOnlyBashCommand`（Bash AST）。当实际执行器是 cmd.exe（dialect=cmd，
或 Windows legacy-shell 回落 ComSpec）时，Bash AST 不能代表 CMD 语法：
`type # & python x.py` 在 Bash 里只剩 `type`（只读放行），cmd.exe 却会执行 `&` 后的 python。
**这是免审批直通的安全缺口**，上游已修（!3566 收紧 + bash-cmd-readonly-policy）。

移植面：
- `bash-cmd-readonly-policy.ts`（339 行，整文件移植）：
  - `isCmdExecutedShellSelection`：只信系统目录 cmd.exe（realpath 后 = %SystemRoot%\System32
    或 SysWOW64\cmd.exe；裸名/工作区同名文件不信任——Edit 模式免审批可替换执行器）。
  - `isCmdShellReadOnlyCommand`：白名单程序（dir/type/findstr/where/git）+ 字符白名单
    （内置允许 Unicode 字母，外部只 ASCII 子集）+ UNC/NT 路径/设备名拒绝 +
    外部程序同名劫持检查（当前目录 + PATH 中工作区内目录的 PATHEXT 候选 lstat 探测）。
  - `mayExecuteThroughCmd`：cmd dialect 或 Windows legacy-shell（给无审批兜底的 Memory 策略用）。
- 接线 1（bash.ts）：capability context 补 `bashShellSelection`
  （`resolveRuntimePermissionContext` 从 deps.getBashShellSelection 取，deps 已有该端口）；
  `resolveBashPermissionCapability` 在 cmd/legacy-shell dialect 下改走
  `isCmdShellReadOnlyCommand`，判不了不给只读（fail-closed，交回审批/Plan 拒绝）。
- 接线 2（memory-agent-loop）：`MemoryAgentToolPolicyInput` 补 `bashShellSelection`
  （runMemoryAgentLoop input 已有该字段，ACode 版 loop 需补传）；Bash 只读判定按
  `mayExecuteThroughCmd` 分流；`isContainedMarkdownBashRemoval` 经 cmd 执行时直接 false
  （Bash AST 证明不了 cmd 下的 rm 单命令）。
- 接线 3（project-memory-agent/dream/extraction）：loop input 传 bashShellSelection
  （getSessionShellSelectionFromConfig，executor 已用同源）。

### A6b（已实施，2026-11-25 用户裁决「以上游为准」）：guarded 协作模式

上游 `guarded` 是 CollaborationMode 新档（plan/build/edit/yolo/guarded/auto），核心是
`matchDangerousCommand`（guarded/ 目录 705 行：rm/rsync --delete/find -delete/git 危险形/
cmd 删除/robocopy /MIR 等文法匹配）+ `userApprovalRule` 单次确认（approvalMode: "user-once"）。
全链路规模：core 15 文件 + shared 12 + ui 12 + bootstrap 11 + contracts 事件/reducer。
ACode 已有 dontAsk 扩展档与 bash-target-risk 防御层（上游无），模式闭集不同。
**后续**：用户裁决「需要裁决的以上游为准」后已按上游语义整链移植，
见 apps/acode-cli/specs/guarded-collaboration-mode-port.md（含 robocopy/cmd 删除守卫）。

## 2. 不变量

- cmd 只读判定宁可漏放、不可错放；判不了一律 false（交回审批/Plan 拒绝）。
- 前台 bash.ts 对所有 legacy-shell 都不给只读（比 Memory 策略更严，沿上游注释裁决）；
  Memory 策略用 mayExecuteThroughCmd 让 POSIX legacy-shell 维持 Bash AST 判定。
- capability 判定接口同步（同步 IO：lstat/realpath），不引入异步。
- 测试 host 注入（setCmdReadonlyHostForTest）支持非 Windows 跑 win32 语义。

## 3. 验收场景

1. cmd 白名单只读（dir/type/findstr/where/git 只读形）放行；写形/未知程序拒。
2. `type # & python x.py` 在 cmd 下拒（Bash AST 会误放）。
3. 非系统 cmd.exe（工作区同名/裸名）不信任 → 不给只读。
4. UNC/设备名/非 ASCII 外部命令拒。
5. 外部程序同名劫持（工作区目录有 findstr.exe）拒。
6. POSIX legacy-shell 前台不给只读；Memory 策略维持 Bash AST。
7. memory Bash rm 经 cmd 执行时拒。

## 4. 不做

- A6a 批次不动 ACode dontAsk/target-risk（guarded 移植批次保留两者，见 A6b spec §3）。