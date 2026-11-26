# 设置页「个性化」（用户自定义指令）

- 状态：**已落地（2026-11-26）**
- 上游参照：zai-org/ZCode v4.0.0（`a4b44451`，Apache-2.0）`ui/src/settings/PersonalizationSection.tsx`
  （307 行）+ `services/src/setting/settingService.ts` 的 `getUserInstructions`/`saveUserInstructions`
- 关联：`docs/upstream-v4-feature-parity-2026-11-23.md`（设置面差距）、`apps/acode-cli/specs/settings-search-port.md`

## 1. 产品规则

1. 设置页新增「个性化」分区（Agent 能力组第一项），编辑器直接铺在页面背景上，不用等宽字体。
2. **唯一事实源是 `~/.acode/AGENTS.md`**：CLI 的用户级默认指令（`apps/acode-cli/packages/adapters/
   src/context/index.ts` 的 `findDefaultUserInstructionFile`），注入所有会话。设置页只做读写，
   不另存一份。
3. 显式「保存 / 取消」：保存仅在**脏态 + 未超限 + 未保存中**时可用；取消丢弃修改恢复基线；
   `Ctrl/Cmd+S` 与保存按钮等价（同时阻止浏览器「保存网页」）。
4. 字节上限 100 KB（`USER_INSTRUCTIONS_MAX_BYTES`），与 CLI 读取截断一致。超限时：
   保存按钮禁用、显示红色提示、计数变红；服务层也会拒绝并返回
   `code === "user_instructions_too_large"`（防止其他 RPC 调用方绕过 UI）。
5. 读取成功前禁用编辑（没有基线无法判定脏态）；读取失败给出重试入口，**不当作空文件**。
6. 只有桌面本地入口可编辑：手机远控的 base services 可能归属远程 Source（文件路径不是跨机器
   身份），编辑会写错机器，因此只显示「本机桌面端编辑」指引。

## 2. 数据归属与接口

| 数据 | owner | 说明 |
|---|---|---|
| 指令正文 | `~/.acode/AGENTS.md` | 文件是唯一事实源；UI 不持有第二份 |
| 读写 | `ISettingService.getUserInstructions` / `saveUserInstructions` | RPC 面新增两个方法，参数校验在 `setting.ts` |
| 草稿与失败态 | `PersonalizationSection` 模块级 zustand store | 保存中切走分区（组件卸载）后草稿仍存活可重试 |
| 上限常量 | `packages/shared/src/userInstructions.ts` | 与 CLI `DEFAULT_MAX_BYTES` 必须同步 |

事件顺序：

```
挂载 ──► beginLoad(service) ──► getUserInstructions()
          ├─ 成功 ──► markLoadSuccess（文件已变则文件优先，否则续用草稿）
          └─ 失败 ──► markLoadError（禁用编辑 + 重试入口）

编辑 ──► setDraft（脏态 = draft ≠ baseline）
保存 ──► beginSave（使在途读取失效）──► saveUserInstructions(draft)
          ├─ 成功 ──► endSaveSuccess（baseline = draft）+ toast
          └─ 失败 ──► endSaveFailure（草稿保留）+ toast（超限与一般失败分别提示）
```

## 3. 与上游的差异

- 路径：上游 `~/.zcode/AGENTS.md` → 本仓 `~/.acode/AGENTS.md`（与本仓 CLI 读取面一致）。
- 服务面：上游 `getUserInstructions`/`saveUserInstructions` 在 `settingService` 上；本仓同样落在
  `ISettingService`，并补了 `allowedMethods` 与参数校验（上游由 RPC 层隐式放行）。
- 写入：用本仓既有的 `atomicWritePrivateTextFile`（0600 + 原子 rename），避免 rename 换 inode
  把既有 0600 放宽成 umask 默认。
- 文案键前缀改为 `settings.personalization.*`；`data-testid` 用本仓 `settings-personalization-*` 命名。
- 未移植：上游该分区顶部的「保存失败草稿仍在编辑器」提示样式细节、以及 `OccupationOnboarding`
  的联动入口（本仓 onboarding 走独立对话框）。

## 4. 验收场景

1. 首次进入（文件不存在）：编辑器可编辑、内容为空、不报错。
2. 保存后重进：内容为刚保存的内容，保存按钮禁用（非脏态）。
3. 超限（> 100 KB）：保存按钮禁用、红色提示、计数变红；服务层直调也拒绝并带
   `user_instructions_too_large`。
4. 读取失败（服务抛错）：显示「读取失败」+ 重试按钮，编辑器禁用。
5. 非桌面（`isDesktop=false`）：只显示本机编辑指引，不发起任何读写。
6. 保存中切走分区再回来：草稿与失败态仍在（模块级 store）。

自动化覆盖：`packages/ui/test/personalizationSection.test.ts`（服务契约与上限常量、接线守护、
文案两语言）；`packages/services/test/userInstructions.test.ts`（读写语义、ENOENT 等价空、
超限错误码、0600 权限）。
