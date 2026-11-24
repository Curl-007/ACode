# Spec：design 内置插件移植（C1）

> 状态：第一批上游移植 C1（`docs/upstream-v4-feature-parity-2026-11-23.md`）。
> 来源与许可：整包移植自 `zai-org/ZCode` v4.0.0（Apache-2.0，Copyright 2026 Z.AI Co., Ltd，
> commit `a4b44451`）；design-resources 第三方子树各自登记（open-design / html-ppt /
> Zara Zhang html-ppt / gstack / frontend-design / brand-guidelines / taste-skill）。
> 台账登记 `third-party/copied-components.json`（8 条）。

## 1. 范围

design-plugin = 技能入口（SKILL.md）+ 11 份 references 规则 + 7 个随包脚本 +
SessionStart hook（design-rules 指针注入）+ design-resources 第三方设计资产。
纯内容型插件，无 MCP，默认关闭（用户可启用/停用/不可卸载）。

移植面：
- 整包复制 + 品牌归一：`data-zcode-design`→`data-acode-design`、
  `ZCODE_PLUGIN_ROOT`→`ACODE_PLUGIN_ROOT`、`@zcode/design-plugin`→`@acode/design-plugin`、
  `.zcode-plugin`→`.acode-plugin`；上游对 open-design 的 `Modified by ZCode:` 归属行保留
  （Apache 4(b)），不覆盖。
- 注册：`official-plugin-definitions.ts` design 条目（defaultEnabled 缺省 = 关）+
  `official-plugin-shared.ts` OFFICIAL_DESIGN_REQUIRED_SEED_PATHS（22 项钉子）+
  `sea-official-plugin-assets.mjs` design 条目（requiresRuntime:false）。
- `.gitattributes`：design-resources `-text`（保原字节）、hooks LF、技能 md/test LF
  （build-catalog 逐字节对照测试钉住，autocrlf 检出 CRLF 会误红）。
- 架构豁免 `design-plugin-vendored-assets`（max-file-lines，skills/**，无到期日：
  资产随上游版本整体替换，不按文件拆分偿还）；包级 `.oxlintrc.json` skills/** max-lines off。

## 2. ACode 适配（与上游不等价处）

- **测试框架**：上游 vitest → 本仓 node:test。自撰 `test/vitest-shim.ts` 适配
  describe/it/beforeEach/afterEach + expect matcher（含 not/arrayContaining/stringContaining/
  skipIf）。不引入 vitest 依赖。
- **Windows 测试适配**：① spawnSync("sh") 在 win32 按 Windows PATH 解析，POSIX PATH 无效，
  补 Git usr/bin；② 路径断言归一（反斜杠→/、cygpath -m 盘符形）；③ 假 cygpath 用 tr+sed
  模拟真实 cygpath 的反斜杠归一与双斜杠折叠。
- **CRLF 归一**：cp 从 autocrlf 工作区带来 CRLF，统一归一为 LF（与上游 git 索引一致）。
- **data-acode-design 标记**：ACode 无 design-runtime 消费方（C4 未移植），标记保留语义
  改 acode 品牌；SKILL.md 的「宿主设计模式按有无降级」规则已覆盖无消费方场景。
- **visualize/presentations 引用**：ACode 有 visualize bundled skill 与 presentations-plugin，
  SKILL.md 的排除指引（对话内视图用 visualize、pptx 用 presentations）语义成立，保留。

## 3. 不做

- 不搬 design-runtime / useBrowserDesignMode（C4，desktop 设计模式消费链，随 B1/浏览器面另批）。
- 不搬 zcode-site-plugin（D3，官方托管服务）。
- 不动 ACode 既有 visualize bundled skill。

## 4. 验收

- design-plugin.test.ts 19 用例（结构/manifest/frontmatter/规则体量/链接/英文/产出约定/hook）。
- catalog.test.ts 21 用例（build-catalog 逐字节一致/新鲜度/覆盖）。
- design-lint.test.ts 12 + import-design-system.test.ts 7 用例。
- audit.test.ts 45 用例（浏览器审查，需 Playwright/Chromium；无则跳过，CI 上失败）。
- official-plugin-packaging-parity / agent-teams-registration-parity 回归绿。