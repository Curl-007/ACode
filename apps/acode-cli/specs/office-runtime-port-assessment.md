# Spec：office-runtime 共享查看器（C2）移植侦察与裁决登记

> 状态：**侦察完成，裁定不移植**（2026-11-26 复核：ACode 已有等价能力面）。
> 第一批上游移植 C2（`docs/upstream-v4-feature-parity-2026-11-23.md`）
> 对照基线：上游 `zai-org/ZCode` v4.0.0（`a4b44451`）↔ ACode `feature/upstream-v4-batch1`。

## 1. 结论

**不移植 office-runtime 本体。** 上游 office-runtime（10.2k 行）是「文档查看器跑在 MCP App
沙箱里、经插件 surface 路由」的一套架构；ACode 的等价能力是 **previewPane 内联组件链**
（docx / xlsx / legacy doc / pptx / pdf 各自成链，2209 行），覆盖同一批格式且不依赖沙箱
与插件 surface。两条路径是架构选择差异，不是能力缺口。

## 2. 能力对照（2026-11-26 实测）

| 格式 | 上游 office-runtime | ACode 现状 | 判定 |
|---|---|---|---|
| `.docx` | `ui/viewers/DocxView.tsx` + `src/adapters/parse/docx.ts`（docx-preview） | `previewPaneOfficeDocxContent.tsx`（docx-preview 0.4.0，247 行） | 等价 |
| `.doc`（legacy） | 上游无独立链 | `previewPaneOfficeLegacyDocContent.tsx`（213 行） | **ACode 领先** |
| `.xlsx` | `XlsxView.tsx` + `parse/xlsx.ts`（exceljs） | `previewPaneOfficeXlsxContent.tsx`（188 行） | 等价 |
| `.pptx` | `PptxView.tsx` + `parse/pptx.ts`（@aiden0z/pptx-renderer） | `components/ui/pptx-preview-viewer.tsx`（956 行） | 等价 |
| `.pdf` | `PdfView.tsx` + `parse/pdf.ts`（pdfjs-dist） | `components/ui/pdf-viewer.tsx` + `lib/pdfJsAssets.ts`（pdfjs-dist 5.4.296） | 等价 |
| CJK 字体运行时 | `ui/cjkFontRuntime.ts` + `cjkFonts.ts`（@fontsource/noto-sans-sc） | 走系统字体栈 | 差异（不影响功能） |
| 面板宿主 | MCP App 沙箱 + 插件 surface 路由 | previewPane 内联 + 文件类型路由 | 架构差异 |

## 3. 阻断依赖（若强行移植）

| 依赖 | 上游落点 | 规模 | ACode 现状 |
|---|---|---|---|
| office-runtime 本体 | `apps/zcode-cli/packages/office-runtime` | 10.2k 行 / 92 文件 | 无 |
| 四插件 dist 注册 | `OFFICIAL_OFFICE_VIEWER_RUNTIME_PATHS`（dist/server.mjs + panel.html） | — | ACode 四插件是纯内容型，无 dist |
| 插件 surface 路由 | `ui/src/plugin-ui/officeViewerOpen.ts` + `pluginUiPageRegistry` | 依赖完整 plugin-ui（7.5k） | 本批只落了 Gen UI 需要的最小集 |
| 独立构建链 | `scripts/build.mjs`（esbuild → panel.html） | — | 无 |

## 4. 裁定

1. **不搬 office-runtime 本体、不搬其构建链、不改 ACode 四个 office 插件。**
   理由：ACode 已有同格式覆盖且更简单（无沙箱、无插件 surface、无独立构建产物）；
   移植会把 10.2k 行沙箱面板叠在已工作的 2.2k 行内联链之上，净增复杂度。
2. **登记为架构差异，不是未落项。** 上游的面板模型（文档查看器作为 MCP App）与 ACode 的
   内联预览模型是产品架构选择；若未来 ACode 要把 office 预览搬进插件面板，再随
   plugin-ui 完整面立项。
3. **CJK 字体**：上游为沙箱面板自带 Noto Sans SC 子集；ACode 用系统字体栈。若出现
   跨平台 CJK 渲染不一致，再单独立项补字体资产。

## 5. 验收

- 本裁定不引入代码改动。
- 对照表 C2 行从「📋 裁决登记」改为「✅ 裁定不移植（ACode 已有等价 previewPane 链）」。
