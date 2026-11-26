# 附件图片圈画编辑（移植自上游 `image-preview-editor`）

> 状态：**已落地（2026-11-26）**。上游参照：zai-org/ZCode v4.0.0（`a4b44451`，Apache-2.0）
> `ui/src/image-preview-editor/`（11 文件 1.4k 行）。模块级审计：
> `docs/upstream-v4-feature-parity-2026-11-23.md` §6/§7。

## 1. 产品规则

- 图片附件在预览对话框里可以「圈画」：画笔、文字、矩形、椭圆、箭头；颜色可选；撤销/重做；
  选中后可拖动或按 Delete 删除；Ctrl/Cmd+Z、Shift+Ctrl/Cmd+Z 快捷键。
- 缩放/平移：滚轮以光标为锚点缩放（0.5×–3×），左键拖动平移，触屏双指捏合缩放。
- 「添加到聊天」把**原图 + 标注**栅格化为 PNG（自然尺寸，≤3200 万像素）写回 composer
  附件队列；入队仍只有 `addAttachmentFiles` 一条通道，编辑器不持有上传队列。
- 当前没有可接收图片的 composer（历史预览、只读视图）时提示「当前没有可接收图片的输入框」，
  不静默失败。
- 有未保存圈画时关闭（X / Esc / 遮罩点击）先确认：继续编辑 / 放弃修改 / 添加到聊天。
- 保存/导出期间禁用工具与关闭确认，防止重入。

## 2. 数据归属与接口

| 数据 | owner | 说明 |
|---|---|---|
| 标注历史（past/present/future） | `useImageEditor`（当前预览唯一持有） | 复制/缩放的 `transform` 不在历史里，撤销只作用标注 |
| 标注几何 | `geometry.ts`（纯函数）+ `annotations.tsx`（SVG 渲染与 canvas 导出） | 32MP 上限、PNG 输出 |
| 图片字节 | 预览对话框传入的 `src`（原字节只读） | 编辑器不写回源文件 |
| composer 接收方 | `captureImageComposerTarget()`（同步捕获） | 异步导出完成后不重新查找，避免追加到另一会话 |
| 入队 | `useComposerAttachments.addAttachmentFiles` | 编辑器只拿到 `append(file)` |

事件顺序：

```
合成步骤1：绘制（浏览器指针事件）
  pointerdown ──► draft 标注 ──► pointerup 提交到 history
  Ctrl/Cmd+Z ──► undo；Delete ──► 删除选中

合成步骤2：添加到聊天
  点击「添加到聊天」──► captureImageComposerTarget()
      ├─ null ──► 提示 noComposer
      └─ target ──► exportAnnotatedImage(img, svg) ──► PNG File ──► target.append(file)
                          └─ false（队列拒绝/超限）──► 提示 saveFailed
```

## 3. ACode 适配差异

- 上游的 `ImagePreviewActions`（315 行，含下载/复制图片/系统应用列表）与 `file-menu` 未移植：
  ACode 预览对话框只做查看与圈画，「添加到聊天」按钮固定悬在舞台底部居中，不做按图形包围盒
  跟随。下载/复制不在本批范围（ACode 附件下载走既有链路）。
- 上游 684 行 surface 按 400 行门禁拆成 `useImageEditor`（状态/保存）、`useImageGestures`
  （指针/捏合）与 `ImagePreviewSurface`（渲染壳）。
- 上游的 `index.ts` barrel 未保留：本仓消费方都按具体模块导入（`ImagePreviewSurface.js` /
  `composerTarget.js`），barrel 无消费者，knip 会报 unused file。
- 预览对话框：图片分支渲染 `ImagePreviewSurface`，X/Esc/遮罩关闭经 `requestClose` 守卫；
  视频/PDF 分支不变。
- composer 侧在 `useComposerAttachments` 注册接收方（`registerImageComposerTarget`）。

## 4. 验收场景

1. geometry：平移夹取（放大后受限、图片小于视口归零）、以锚点缩放、撤销/重做对称与空历史恒等
   （`packages/ui/test/imagePreviewEditor.test.ts`）。
2. 接线：图片走编辑器、关闭经 `requestClose`、入队只有 `addAttachmentFiles`（同测试源码断言）。
3. 文案：`imageEditor.*` / `preview.image.*` 两语言齐备（同测试）。
4. 手工验收（未自动化，如实记录）：画笔/矩形/椭圆/箭头/文字各画一笔 → 撤销/重做 → 添加到
   聊天 → composer 出现 PNG 附件；缩放/平移/双指；未保存时关闭弹确认。
5. 导出上限：超过 3200 万像素的原图导出报错并提示保存失败（代码路径，未单测）。

## 5. 未覆盖

- 位图导出（canvas + SVG 序列化）依赖真实浏览器环境，仓库无 jsdom 先例，只做代码路径与
  手工验收，不做单测。
- 下载/复制图片/系统应用三项动作未移植（见 §3）。
