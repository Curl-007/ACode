# ACode：对话内可视化卡片（沙箱渲染）

## 背景与目标

CLI 侧把 `::visualize` 引用投影成 `artifactRow(html)`（见
`apps/acode-cli/specs/gen-ui-visualize.md`）。本 spec 定义 renderer 侧：正文里剥离
指令文本、在该位置渲染**沙箱化**交互卡片，桌面与 Web（含手机）同一实现。

## 安全设计（核心决策）

仓库纪律（`WorkflowArtifactBody.tsx:32`）禁止 iframe 的前提是
`allow-same-origin` 组合；本卡片的沙箱**不使用 allow-same-origin**：

```tsx
<iframe
  sandbox="allow-scripts"            // 仅此一项：无 same-origin/popups/forms/top-navigation
  srcDoc={wrapFragment(fragment, theme)}
/>
```

- 不透明源：无法访问应用 DOM/storage/IPC；`window.parent` 跨源不可达，仅
  `postMessage` 可通（高度上报用，父侧校验 `event.source === iframe.contentWindow`）。
- `wrapFragment` 注入两层防线（srcdoc 文档自身生效，不依赖应用 CSP）：
  1. `<meta http-equiv="Content-Security-Policy">`：`default-src 'none';
     script-src 'unsafe-inline' blob: data: <本地 vendor 源> <CDN 白名单>;
     style-src 'unsafe-inline' data: blob: <CDN>; img-src data: blob: <CDN>;
     font-src data: <CDN>; connect-src 'none'; form-action 'none'; base-uri 'none'`；
     本地 vendor 源只进 script-src（见「vendored 钉版渲染库」节），connect-src
     'none' 红线不因本地库而松动；
  2. 高度上报脚本（ResizeObserver → postMessage）与主题 CSS 变量（从卡片容器
     computed style 取当前主题 token，映射为上游技能同名的 `--background/
     --foreground/--card/--muted/...` 变量表）。
- widgetState：v1 提供**内存态** shim（`window.acodeViz.widgetState/get/set`，
  生命周期=卡片挂载期）；持久化登记为后续项。
- 卡片默认渲染高度上限 640px 内可滚动；`mode:"wide"` 占满会话栏宽。

## vendored 钉版渲染库与 CSP 本地源（2026-10-15）

片段过去只能从 CDN 白名单取 mermaid/chart.js：断网不可用，且供应链面开放
（CDN 内容非钉版）。本节把两个库钉版为**本地资产**，CSP 增加本地源，CDN
白名单保留为回退（其余库/字体仍走 CDN），红线不动：iframe sandbox 仍只有
`allow-scripts`，`connect-src 'none'`、`form-action 'none'`、`base-uri 'none'`
逐字保留，本地源只进 `script-src`。

### 钉版目录与完整性

- 钉版：`mermaid@11.17.2`、`chart.js@4.5.0`（packages/ui 的 **exact** 依赖，
  与本轮价值提取参考证据的版本对齐；升级必须显式改目录常量并复核 license）。
- 目录常量：`src/lib/visualizationVendor.ts` 的 `VISUALIZATION_VENDOR_LIBRARIES`
  ——文件名、sha256、npm 包内 dist 路径、可选 license banner 的单一事实源。
- 命名约定 `npm_<pkg>@<ver>_<dist路径，/ 换 _>`（钉版文件名即内容身份，可
  `max-age=31536000, immutable` 强缓存）：
  - `npm_mermaid@11.17.2_mermaid.min.js`（esbuild IIFE 构建剥掉了 license 头，
    构建期前置一行 MIT banner 再哈希；暴露 `window.mermaid`）
  - `npm_chart.js@4.5.0_chart.umd.min.js`（UMD 自带 MIT banner，原样；暴露
    `window.Chart`）
- 构建期校验：`packages/ui/vite/visualizationVendorPlugin.ts` 从 node_modules
  读钉版 dist → 组装工件 → sha256 与目录比对，**mismatch 即抛
  `VisualizationVendorIntegrityError`，dev/build 都失败**（fail-fast 挂
  buildStart）。产物 emit 到 `visualization-vendor/`（库文件 + `manifest.json`
  完整性清单，确定性字节：无时间戳、按 fileName 排序）。Web dist 由静态服务
  托管；桌面 `out/renderer/visualization-vendor/` 随 electron-builder
  `files: out/**/*` 进包。dev 态由同一插件的中间件按同一份已校验内存工件服务。

### 加载路径（两运行态；2026-10-15 Electron 41 实验判决）

沙箱 iframe 是 opaque origin（无 allow-same-origin），srcdoc 文档**继承父文档
base URL**。实验实测（真 Electron + 真 sandbox 属性 + 真 meta CSP）：

| 路径 | 结果 |
| --- | --- |
| file: 页面里相对路径 `visualization-vendor/x.js` | **失败**（opaque-origin 文档加载 file: 子资源被 Chromium 拒绝，onerror） |
| 自定义 privileged scheme `acode-viz-vendor://vendor/x.js` | 成功（protocol.handle 应答） |
| 同 scheme + SRI（integrity + crossorigin，corsEnabled + ACAO:\*） | 成功（备用强化面，本轮未启用） |

因此运行态二分（`resolveVisualizationVendorRuntime(baseURI)`，纯函数）：

- **父策略交集**：srcdoc 文档继承宿主页面 CSP，脚本装载须同时通过「父策略 ∩
  iframe 自身 meta 策略」。桌面主窗 `src/renderer/index.html` 的 meta CSP
  script-src 因此同步加了 `acode-viz-vendor:`（specs/electron-hardening.md §3；
  缺它时实验实测装载被拦，负对照 mermaid 全局缺席）。Web 宿主页无应用级 CSP，
  仅 iframe meta 策略生效。
- **origin 运行态**（Web dev/prod、桌面 dev——页面在 http(s) 上）：片段的规范
  相对引用经 base 继承直接落到应用源；CSP script-src 增加
  `<文档目录>/visualization-vendor/` 的「源+目录前缀」窄面（不是裸 origin），
  不重写片段。
- **scheme 运行态**（桌面生产——loadFile 的 file: 页面）：宿主把片段里对目录内
  库的规范相对引用**字面量重写**为 `acode-viz-vendor://vendor/<file>`
  （`rewriteVisualizationVendorReferences`；文件名钉版、逐串替换，不触碰片段
  其余字节）；CSP script-src 增加 `acode-viz-vendor:`。协议处理器在
  `packages/desktop/src/main/visualizationVendorProtocol.ts`：
  - 只认单 host（`vendor`）+ 钉版文件名形状的单段路径（decode 后再校验，
    `%2F`/NUL/嵌套路径全拒）；
  - **运行态第二道完整性闸（fail-closed）**：每次装载按资产旁 manifest.json
    复核 sha256，mismatch/缺 manifest/缺文件一律 404，绝不带病进沙箱；已校验
    字节进内存缓存（钉版文件名即缓存键）。

### 片段侧契约（技能教同一张表）

片段引用钉版库用规范相对路径（在线/离线、桌面/Web 同一写法，宿主负责两态解析）：

```html
<script src="visualization-vendor/npm_mermaid@11.17.2_mermaid.min.js"></script>
<script src="visualization-vendor/npm_chart.js@4.5.0_chart.umd.min.js"></script>
```

CDN 引用不重写、仍按白名单放行（回退路径）；目录外文件名的
`visualization-vendor/...` 引用不参与重写，由 CSP 自然裁决。

### 跨包字面量与后续项

- scheme 字面量在 ui（重写侧）与 desktop main（协议侧）各持一份——
  packages/shared 本轮禁触无法上收单一事实源；两侧一致性由
  `packages/desktop/tests/visualization-vendor-protocol.test.mjs` 钉住。
  后续项：上收 packages/shared（与 `LOCAL_MEDIA_PREVIEW_SCHEME` 同居）。
- 后续项：SRI（integrity 属性）启用——实验已证明通路成立，需要 renderer 侧
  重写为「注入完整 script 标签」而非路径替换，收益（运行态字节钉死）已由
  main 侧 manifest 复核覆盖大半，暂不引入。

### 离线验收（手工步骤）

1. 桌面：`pnpm dev:desktop` 起 dev（origin 运行态）或安装生产包（scheme 运行
   态）；断开网络（关 Wi-Fi/拔网线，dev 态另需先加载完页面）；
2. 让模型加载 visualize 技能后产出一张引用
   `visualization-vendor/npm_mermaid@11.17.2_mermaid.min.js` 的卡片（或手工经
   WriteVisualizationFragment 写入含该 script 标签的片段）；
3. 断言：卡片内 SVG 渲染出现（`#mm svg` 在场），DevTools Network 面板无外域
   请求，`acode-viz-vendor://`（生产）或同源 `/visualization-vendor/`（dev/Web）
   命中 200；
4. 2026-10-15 已按等价路径实机验证：真 Electron 41 + file: 宿主页 + 真协议
   模块 + 真 vite 产物资产，沙箱 iframe 内 mermaid `render()` 出 SVG、
   chart.js 画布绘制成功（`connect-src 'none'` 全程生效）。

## 挂点

- 正文剥离：`lib/assistantVisualizeReference.ts`（复用
  `assistantDirectiveParser.ts` 的 `extractAssistantDirectives`），在
  `ai-elements/message.tsx` 投影链（L1350-1365 一带）把 `::visualize{...}` 替换为
  空白（保持行结构），与 citation 投影同一模式。
- 卡片渲染：`v4/ConversationRowView.tsx` 的 `artifactRow` 分支（已有消费点 L150）
  按 `artifactType === "html"` 分派到新组件 `v4/VisualizationArtifactRow.tsx`：
  读字节（`conversationVisualizationRead` 分块拼装，≤1MiB）→ 沙箱卡片；
  读失败/超限 → 降级卡（标题 + `chat.visualize.loadFailed` + 重试）。
- 字节缓存：卡片组件内 useRef 缓存，不进全局 store（避免投影全量补拉的教训，
  见 renderer-memory-budget.md）。

## 放大视图（2026-11-26，对齐上游 GenUiCard 的 expand 面）

上游 `ui/src/gen-ui/components/GenUiCard.tsx` 的放大是「同一沙箱页在 Dialog 里重新 preview」；
ACode 的卡片是 srcDoc iframe，按等价语义落地：

- 卡片头在 `phase === "ready"` 时出现放大按钮（`chat.visualize.expand`），点击打开 Dialog：
  `85vh × min(1100px, 94vw)`，关掉默认关闭按钮，右上角 `chat.visualize.collapse`；
- **同一片段只跑一份**：放大期间内联 iframe 卸载，片段只在 Dialog 的 iframe 里执行（不并行
  两套定时器/动画，也不重复发 `conversationVisualizationRead`——字节走组件 ref 缓存）；
- 收起后内联 iframe 按缓存字节重建（片段内部状态不复位到上次滚动位置，这是与上游
  「移动同一个 webview」的已知差异，代价换的是不复制 DOM 与不双跑脚本）；
- Dialog iframe 与内联 iframe 使用同一个 `VISUALIZATION_IFRAME_SANDBOX` 常量，能力面不因
  放大放宽；高度上报仍只认内联 iframe 的 `event.source`，Dialog 内的上报被丢弃；
- Escape / 遮罩点击关闭由 Dialog 原语处理，关闭后焦点回到放大按钮（`onCloseAutoFocus`）。

不移植的上游卡片面（记录理由，避免「仍未落」的误读）：

| 上游 | ACode 处置 | 理由 |
|---|---|---|
| `GenUiCard` 的 copyImage | 不移植 | 复制图片走平台沙箱端口（main 侧 webview 截图）；ACode 卡片是纯 DOM iframe，无截图通道，且片段可交互，截一张静态图不是既有产品承诺。 |
| `TweakPanel` / `setTweaks` 控件面板 | 不移植 | tweaks 是 gen-ui 沙箱页自声明的控件组契约；ACode 的 `::visualize` 片段是一次写入的 HTML，没有 tweak 声明通道，面板没有数据源。 |
| `GenUiMessageResponse` + `domain/references.ts` | 不移植 | 那是「正文引用 → 卡片」的第二条渲染路径；ACode 的引用投影在 CLI 的 v4 投影层（artifactRow），renderer 只按 row 分发。两套并存会让同一指令渲染两张卡。 |

## 读取 effect 的收敛纪律（防无限重渲染 + RPC 洪泛）

卡片挂载即发一次 `conversationVisualizationRead`（分块拼装）把字节读进缓存；该读取
effect 必须**收敛**——同一 `row.ref` 只读一次，读到 `ready` 后渲染 iframe。据此约束：

- `parseVisualizationArtifactRef(row.ref)` 每次调用都返回**全新的** `{ sessionId, name }`
  对象字面量（引用不稳定）。组件在渲染体里派生的 `identity` 必须用 `useMemo`（键
  `row.ref`）稳定，**不得**直接把裸调用结果放进任何 effect 依赖数组。
- 读取 effect 的依赖数组只允许**稳定原语/稳定引用**：`cacheKey`（字符串
  `${sessionId}/${name}`，已是 identity 的值代表）、宿主注入且 memo 稳定的
  `readChunk`、显式重试信号 `retryCount`。把引用不稳定的 `identity` 放进依赖 = 每次
  渲染依赖都 `Object.is` 不等 = effect 必然重跑 = cleanup 中断在途读 + `setState`
  触发下一次渲染，形成**没有不动点**的环：iframe 永远停在 loading、`fragmentCacheRef`
  永不填充、`conversationVisualizationRead`（经 gateway → NodeVisualizationFragmentStore
  真实磁盘 `readFile`）以渲染速率无界洪泛。

失败降级路径（loadFailed / oversized）是**终态**，不是这种活锁环——设计意图始终是
「读到就渲染 iframe，读不到就干净降级」，绝不能是「读到一半被自己中断，无限重来」。

## i18n（en-US + zh-CN 同步）

`chat.visualize.card / loadFailed / retry / openStandaloneHint / oversized / wide`。

## 验收场景

1. 引用卡内联渲染：iframe `sandbox` 属性仅 `allow-scripts`；`event.source` 校验
   高度上报；主题切换后卡片内 CSS 变量跟随。
2. fragment 里 `fetch()` 被 CSP `connect-src 'none'` 拦截（测试用例内联断言 CSP 串）。
3. 降级：读失败显示重试卡；>1MiB 显示 oversized 卡。
4. 桌面 dev 构建手测一轮（CDP 9229 截图），Web 端 `pnpm dev:web` 手测一轮；未执行
   须在交付说明里写明。
5. 手机布局：卡片宽 100%、高度钳制、可滚动。
6. 读取 effect 收敛（`test/genUiVisualizeCard.test.ts` 结构守护）：`identity` 经
   `useMemo` 稳定；读取 effect 依赖数组不含裸 `identity`。仓库无 DOM/组件渲染测试先例
   （无 jsdom / react-test-renderer），此不变量以源码结构断言钉住，防依赖漂移复发活锁。
7. 放大视图：ready 态才出现放大按钮；放大期间内联 iframe 不在 DOM；Dialog iframe 的
   `sandbox` 仍是 `allow-scripts`；Escape 关闭后焦点回放大按钮。
   `test/genUiVisualizeCard.test.ts` 结构守护（源码断言）覆盖 1 与 3，未跑真机手测时如实标注。
8. 真机 DOM 验收（`packages/desktop/scripts/e2e-visualization-card-render.mjs`，
   `pnpm --filter @acode/desktop e2e:genui-card`）：补场景 6 的缺口——场景 6 只能做源码
   正则守护与手写 commit-loop 仿真，从未在真实 React 调度器 + 真实 Chromium DOM 下跑过
   真实组件。该 harness 用仓库已有的真 Electron（`e2e-smoke.mjs` 同一手法：本仓 Electron
   二进制 + `--user-data-dir` 隔离），把**真实 `VisualizationArtifactRow`** 连同真实
   `ACodeIntlProvider`、真实 `parseVisualizationArtifactRef` / `fetchVisualizationFragment`
   挂进真实 DOM，由真实渲染次数（`displayName` getter）、真实 RPC 计数与真实 `AbortSignal`
   观测收敛。2026-10-12 实测（Windows / Electron Chrome 146）：
   - 修复后：`renders=4`、`rpcCalls=1`、`abortedCalls=0`、`phase=ready`、iframe
     `sandbox="allow-scripts"`、`data-v4-visualization-mode="wide"`——真实 DOM 里卡片出现且
     有不动点；
   - 破坏对照 `--control`（把当前源码里的 `useMemo` 修复**机械逆回**裸调用后经内存插件构建
     进同一 harness、同一真实 DOM；对照自洽于工作树，不依赖 `git show HEAD`，因此修复与
     harness 同批提交后仍可长期复现）：2.5s 内 `renders`/`rpcCalls`/`abortedCalls` 均达两万
     量级（实测三次分别为 22722、21453、21993，具体值随调度浮动，判据是超过
     `LIVELOCK_RENDER_FLOOR=20` 即认定没有不动点）、`phase` 恒为 `loading`、无 iframe——
     活锁在真实 Chromium 下逐字复现。撤掉 `useMemo` 即红。
   临时目录与 Electron 进程树在两个方向都验证清理干净（无残留、临时目录可删）。
   harness 保真纪律：`--control` 的 HEAD 源码经 esbuild 插件（虚拟 namespace + `resolveDir`
   指向真实 `src/v4`）**只在内存里**供出，绝不写进 `src/v4`——src 树被 tsconfig include 与
   oxlint 扫描，落盘副本一旦因信号中断留在盘上会污染下一轮门禁。Electron 运行时骨架
   （二进制解析、argv、带超时 spawn、进程树清理、checkpoint 记账）与
   `e2e-network-capture-auth.mjs` 共用 `packages/desktop/scripts/e2e-electron-harness.mjs`。

