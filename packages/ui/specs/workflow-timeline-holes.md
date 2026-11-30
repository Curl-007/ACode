# run 详情脊线上的洞与补全

> 状态：**已落地（2026-11-30）**
> 上游参照：zai-org/ZCode v4.0.0（`a4b44451`，Apache-2.0）
> `components/workflow-timeline/timeline-holes.ts`(344) / `timeline-frames.ts`(240) /
> `WorkflowTimelineFills.tsx`(300) / `use-fill-growth.ts`(78) / `WorkflowStreamChevrons.tsx`(110) /
> `WorkflowHoleParts.tsx`(101) / `app-shell/WorkflowRunFillFrames.tsx`(152) /
> `WorkflowRunHoleParts.tsx`(148)
> 上游行为规格：`docs/dynamic-workflow/presentation.md`「Holes on the timeline」「The fill row」
> 后端：`apps/acode-cli/specs/workflow-holes.md`「补全溯源」（洞与 fill 进显示载荷）
> 关联：`docs/upstream-v4-feature-parity-2026-11-23.md` §9.1「工作流 hole/fill 可视化」

## 1. 产品规则

- run 详情侧板的脊线把每一次洞画成一**站**：
  - **待补全（open）**：脚本里有洞、run 还没到它——虚线圆圈徽标「待补全」；
  - **等待补全（waiting）**：run 正停在它上——徽标「等待补全」，`title` 带主代理收到的
    prompt；灯按运行中点亮；
  - **已补全（filled）**：徽标「已补全」（笔形图标），灯为完成。
- 补全写下的阶段（`phases[].fill`）在站头带一枚笔形徽标，`title` 说「来自补全 <stage>」。
  一个补全若体内有自己的 `phase()` 标记，这些阶段本来就是独立的站，徽标把它们归到同一次补全。
- 洞站的站位按源位置：分析器给洞与阶段都带 `line/column`，洞插到第一个位置在它之后的站
  之前；越界的按脚本序接到末尾。已补全且体内有成员 step 的洞，其阶段本来就是模型里的一站
  （id = 路径键），只挂徽标、不另插站。
- 零洞脚本：`withTimelineHoles` 原样返回**同一个模型对象**——不变式 1 的对象身份缓存不破。

## 2. 数据归属

| 数据 | 来源 |
|---|---|
| 洞的存在与位置 | `causalityGraph.holes[]`（`siteId` / `name` / `line` / `column` / `tail` / `filled`） |
| 补全归属 | `causalityGraph.phases[].fill`（洞 id / 路径键） |
| 等待中的洞 | `run.pendingHoles[]`：`holeId` 拆出站点 id（`<站点 id>@<ordinal>`），取 prompt / askedAt |
| 站与轨道 | `buildWorkflowTimeline(graph, run)` 的模型；洞层只在其上增改 |

`pendingHoles` 只服务等待态：补全后 run 被后继替代，等待记录不会落在已补全的洞上。

## 3. 时序

```
graph.holes 为空 ──► 原模型（同一个对象）
否则：
  1. 已有站的洞（路径键命中）→ 挂 station.hole
  2. 其余洞按 loc 插站；插了站就重建轨道（原相邻两站沿用原墨迹，新相邻段 faint），
     弧与带整体撤下（旧下标空间的东西）
  3. run.pendingHoles 把对应洞从 open 翻成 waiting（prompt/askedAt 随行）
```

## 4. 与上游的差异

1. **洞不是阶段**。ACode 的分析器不把洞铸成阶段（那要重写阶段商图与 CFG 的 mark 边），
   站序由 UI 按 `line/column` 与相邻阶段合成。副作用：无 `phase()` 标记的脚本只有一个
   隐式站，洞站只能接在它之后（位置近似）。
2. **不画补全区域头、生长动画与流轨 chevron**。上游把补全画成一条覆盖若干站的头 + body
   生长；ACode 的首版收敛为「洞站 + 成员站笔形徽标」。虚线轨道也不画——洞两侧沿用
   faint 墨迹。
3. **有插入时弧与带撤下**。插入改变站的下标，弧/带是旧下标空间的产物；重映射的复杂度
   与收益不成比例（带洞的脚本通常没有并行带）。
4. **聊天卡的横向时间线（`WorkflowTimeline`）本期未接**：它消费同一个模型，但渲染在
   工具卡与确认窗的固定高度里；洞站会改变卡片高度预算，另立一项。
5. 上游的 `narrowTimelineToFill`（补全行的草稿阶段线）不对应本仓任何界面，不移植。

## 5. 验收场景

1. 有开放洞的 run → 脊线在洞的源位置出现「待补全」站。
2. run 停在该洞 → 变「等待补全」，title 带 prompt；run 恢复后回「待补全」。
3. fill 后新 run → 洞站变「已补全」；体内 `phase()` 产生的站带「来自补全」徽标。
4. 洞出现在首站之前 / 末站之后（尾洞）→ 插到最前 / 最后；尾洞不留尾巴虚线（§4.2）。
5. 零洞脚本 → 模型对象与 `buildWorkflowTimeline` 的返回值**引用相同**。
6. 插入后：轨道连续（相邻站两两成段），无悬空下标；`runningIndex` 指向新站序里的运行站。
7. 嵌套补全（路径键 `hole#1>hole#1`）→ 两个洞站互不覆盖，内层徽标归内层。
