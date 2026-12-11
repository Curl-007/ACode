// Modified by ACode: ported from zai-org/ZCode v4.0.0 with local modifications.
/**
 * 时间线模型的公开类型（从 timeline-model.ts 拆出：那里顶到 400 行门，且声明与构造是两块
 * 可以分开读的东西）。`timeline-model.ts` 原样再导出这里的每一个名字，渲染层的既有两个
 * 导入入口（model / bands）都不变。
 *
 * 挖洞-填充的两个字段（`TimelineStation.hole` / `.fill`）由 `timeline-holes.ts` 在模型
 * 构造**之后**补上：模型本体不认识洞站，洞的站位与补全归属是一层派生视图
 * （spec: packages/ui/specs/workflow-timeline-holes.md）。
 */
import type { LaneRef } from "@/components/workflow-graph/lane-name.js";
import type { PhaseNaming } from "@/components/workflow-graph/phase-name.js";
import type { LaneClass, StepRunStatus } from "@/components/workflow-graph/types.js";
import type { StationUnlisted } from "./station-observation.js";
import type { TimelineRailKind } from "./timeline-bands.js";

export type TimelineInk = "faint" | "strong" | "march";

export interface TimelinePill {
  /** 拆分后的参与者 id（实例卡 `${participant}@${ordinal}`）；React key 与打开实例的抓手。 */
  key: string;
  lane: LaneRef;
  laneClass: LaneClass;
  /** 引擎发出的运行时名（persona 可能改写脚本里的名字）；缺席时渲染车道显示名。 */
  runtimeName?: string;
  /** workflow 内按代理身份分配的头像编号，跨阶段复用。 */
  avatarIndex?: number;
  /** 无 run 时 undefined（静态药丸，与 pending 逐像素相同）。 */
  status: StepRunStatus | undefined;
  /** 该药丸在投影里对应的实例；合成车道（workspace / unknown）没有。 */
  instance?: { siteId: string; ordinal: number; sessionId?: string };
  /**
   * 药丸交出的槽位身份：有实例就是实例的序号；没有实例就是它**将来**
   * 的序号——成员卡 `member.index + 1`，单卡与 `many` 卡 1（引擎按站点顺序发号）。只有活的 run
   * 里的 agent 车道才有；有了它，还没启动的子代理也能开一个占位的 transcript tab。
   */
  slot?: { siteId: string; ordinal: number };
  /**
   * 脚本药丸交出的抓手：
   * 它没有实例、没有会话，能开的是**整个 run 的脚本 transcript**，落到这一站的第一张卡。
   * 与 `slot` 互斥：只有活的 run 里的 workspace 车道才有；没有 run 就没有可开的东西。
   */
  workspace?: { phaseId: string };
  /** 该参与者在本阶段的 step id（侧栏行的活动与计数素材）。 */
  stepIds: string[];
  /** 该实例有待答的升级问题（`run.pendingQuestions`）；名册的钉位规则读它。 */
  asking?: true;
}

/** 一次洞在时间线上的样子（spec: packages/ui/specs/workflow-timeline-holes.md）。 */
export interface TimelineHole {
  /** 站点 id：开放洞是 `hole#N`；已补全洞是路径键（`hole#N>hole#M`）。 */
  siteId: string;
  /** stage 字面量（洞站的名字）。 */
  name: string;
  state: "open" | "waiting" | "filled";
  /** 主代理收到的提示语（等待中，来自 `run.pendingHoles` 的 prompt）。 */
  prompt?: string;
  /** 到达时刻（等待中，来自 `askedAt`）：脊线头显示已等时长。 */
  since?: number;
  /** 开放的洞以脚本收尾：时间线在它之后留一截省略。 */
  tail?: true;
}

export interface TimelineStation {
  id: string;
  naming: PhaseNaming;
  pills: TimelinePill[];
  /** 成员 step 状态的折叠；无 run 时 undefined。 */
  status: StepRunStatus | undefined;
  /** 投影里存在任一节点落在该站的站点上。 */
  visited: boolean;
  /** 该站站点上节点的最大 ordinal；0 = 未到。 */
  rounds: number;
  /** 是任一回边（向左的弧）的源或目标——只有这样的站才显示 `⟳ n`。 */
  onLoop: boolean;
  /** 所在的轨道（`timeline-bands.ts`）；带外一律 0，也就是主线。 */
  track: number;
  /** `settled / observed`；一个节点都没观察到时缺席。表外已结算的实例也在这两个数里。 */
  fraction?: { settled: number; observed: number };
  /** 界在这一站花掉的表外条目（`station-observation.ts`）；一条都没少时缺席。 */
  unlisted?: StationUnlisted;
  /** 流式草稿里尚未闭合的最后一站。 */
  typing?: true;
  /** 这一站**就是**一次洞（开放 / 等待 / 已补全）；普通阶段站没有。 */
  hole?: TimelineHole;
  /** 这一站的阶段标记落在某次补全体里时，那次补全的洞 id 与展示名。 */
  fill?: { holeId: string; name: string };
}

/** 一条轨道上前后相接的两站之间的一段轨道；下标指向 `stations`。 */
export interface TimelineRail {
  from: number;
  to: number;
  ink: TimelineInk;
  /** 缺席 = 一条轨道上的普通段；带的两端是 `fork` / `merge`，带内跨轨道的相邻两站是 `twin`。 */
  kind?: TimelineRailKind;
}

/**
 * 非相邻的边：`to < from` 是回边。`lane` 从 0 起，贴近轨道的是 0；只有在 x 上**相交**的弧才分道
 * （见 `assignArcLanes`），互不相干的弧同高。
 */
export interface TimelineArc {
  from: number;
  to: number;
  lane: number;
  ink: TimelineInk;
  /** 画在哪条轨道的空中；分道按空各算各的，所以 `arcLaneCount` 要先按 `air` 筛。 */
  air: number;
}

/** 带内的一条轨道；`stations` 是它的成员，声明序。 */
export interface TimelineTrack {
  stations: number[];
  /** 分叉进入这条轨道的墨；没有前驱时按首站到没到过。 */
  entry: TimelineInk;
  /** 这条轨道汇合出去的墨；没有汇合站时按末站到没到过。 */
  exit: TimelineInk;
}

/** 一条带：声明序上连续的一段站，拆到若干轨道上；弧把它当一个节点（`timeline-bands.ts`）。 */
export interface TimelineBand {
  from: number;
  to: number;
  /** 分叉所在的前驱站；缺席时画面上只有一小截尾巴。 */
  pred?: number;
  /** 汇合所在的后继站；缺席时画面上只有一小截残段。 */
  join?: number;
  tracks: TimelineTrack[];
}

export interface WorkflowTimelineModel {
  stations: TimelineStation[];
  rails: TimelineRail[];
  arcs: TimelineArc[];
  /** 并行阶段折成的带，按 `from` 升序；没有 `alongside` 的时间线是空的。 */
  bands: TimelineBand[];
  /** 正在运行的站（多个时取最右）；无则 undefined。 */
  runningIndex: number | undefined;
  /** 是否有 run 投影参与（决定灯 / 墨迹是否有话说）。 */
  live: boolean;
  /** 流式草稿：站由笔逐字写出，子代理只计数不画（`draft-scan.ts`）。分析器的模型没有它。 */
  draft?: { agents: number };
}
