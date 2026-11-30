// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: 上游把洞铸成阶段、补全体按 step/phase 的 `fill` 画区域头与生长动画；
// ACode 的洞不是阶段（没有 journal 节点行），站序由 loc 与相邻阶段合成，补全归属直接读
// `phases[].fill`。视觉收敛为「洞站 + 补全徽标」，虚线轨道与区域头不画（spec §4）。
//
// 时间线的洞层：把 `graph.holes` 与 run 的 `pendingHoles` 折进已有的时间线模型。
//
// spec: packages/ui/specs/workflow-timeline-holes.md
import type { WorkflowRunState } from "@acode/shared/acode-protocol-v4";
import type { WorkflowCausalityGraphData } from "@/components/workflow-graph/types.js";
import type {
  TimelineHole,
  TimelineRail,
  TimelineStation,
  WorkflowTimelineModel,
} from "./timeline-types.js";

/** `pendingHoles[].holeId` 是 `<站点 id>@<首达 ordinal>`（engine-hole 的复合身份）。 */
const PENDING_HOLE_REF = /^(.+)@(\d+)$/;

interface LocatedHole {
  hole: NonNullable<WorkflowCausalityGraphData["holes"]>[number];
  /** 脚本里的位置；缺席的按「全在最后」处理。 */
  at: { line: number; column: number } | undefined;
}

function locOfPhase(phase: { line?: number; column?: number }): LocatedHole["at"] {
  return phase.line === undefined
    ? undefined
    : { line: phase.line, column: phase.column ?? 1 };
}

function locBefore(left: LocatedHole["at"], right: LocatedHole["at"]): boolean {
  if (left === undefined || right === undefined) return false;
  return left.line < right.line || (left.line === right.line && left.column < right.column);
}

/** 等待中的洞：站点 id → { prompt, since }。`holeId` 的复合身份在这里拆开。 */
function waitingBySite(run: WorkflowRunState | undefined): Map<string, { prompt: string; since?: number }> {
  const out = new Map<string, { prompt: string; since?: number }>();
  for (const hole of run?.pendingHoles ?? []) {
    const siteId = PENDING_HOLE_REF.exec(hole.holeId)?.[1] ?? hole.holeId;
    out.set(siteId, { prompt: hole.prompt, ...(hole.askedAt === undefined ? {} : { since: hole.askedAt }) });
  }
  return out;
}

function holeOf(
  hole: LocatedHole["hole"],
  waiting: Map<string, { prompt: string; since?: number }>,
): TimelineHole {
  const filled = hole.filled === true;
  const live = filled ? undefined : waiting.get(hole.siteId);
  return {
    siteId: hole.siteId,
    name: hole.name,
    state: filled ? "filled" : live === undefined ? "open" : "waiting",
    ...(live === undefined ? {} : { prompt: live.prompt }),
    ...(live?.since === undefined ? {} : { since: live.since }),
    ...(hole.tail === true ? { tail: true as const } : {}),
  };
}

function holeStation(hole: TimelineHole): TimelineStation {
  return {
    id: hole.siteId,
    naming: { id: hole.siteId, name: hole.name },
    pills: [],
    // 灯只表达「正在等」：等待中的洞按 running 点成活的；开放与已补全没有节点状态可言，
    // 状态由徽标说（强制 done 会把一条还在跑的补全阶段说成已完成）。
    status: hole.state === "waiting" ? "running" : undefined,
    visited: false,
    rounds: 0,
    onLoop: false,
    track: 0,
    hole,
  };
}

/**
 * 洞层。零洞脚本原样返回**同一个对象**（不变式 1 的对象身份缓存不被这层打破）。
 *
 * 站位规则：已补全且有成员 step 的洞，它的阶段本来就是模型里的一站（id = 路径键），
 * 只挂徽标；其余洞按 `line/column` 插到第一个位置在它之后的站之前，越界的按脚本序接到末尾。
 * 插入会让既有轨道的下标失效，所以有插入时轨道按新相邻关系重建（原相邻两站沿用原墨迹），
 * 弧与带整体撤下——它们是旧下标空间里的东西，重映射得不偿失（spec §4.3）。
 */
export function withTimelineHoles(
  model: WorkflowTimelineModel,
  graph: WorkflowCausalityGraphData,
  run: WorkflowRunState | undefined,
): WorkflowTimelineModel {
  const holes = graph.holes ?? [];
  if (holes.length === 0) return model;

  const waiting = waitingBySite(run);
  const holeName = new Map(holes.map((hole) => [hole.siteId, hole.name]));
  const phaseById = new Map((graph.phases ?? []).map((phase) => [phase.id, phase]));
  // 补全归属：阶段 → 它属于哪次补全（名字从洞表取；洞表缺席时回退到路径键）。
  const fillOfPhase = new Map<string, { holeId: string; name: string }>();
  for (const phase of graph.phases ?? []) {
    if (phase.fill === undefined) continue;
    fillOfPhase.set(phase.id, {
      holeId: phase.fill,
      name: holeName.get(phase.fill) ?? phase.fill,
    });
  }
  const stations = model.stations.map((station) => {
    const fill = fillOfPhase.get(station.id);
    return {
      ...station,
      ...(fill === undefined ? {} : { fill }),
    };
  });
  // 已有站的洞（补全过、体内有成员 step）：挂上洞本身，不另插站。
  const located: LocatedHole[] = [];
  for (const hole of holes) {
    const index = stations.findIndex((station) => station.id === hole.siteId);
    if (index >= 0) {
      stations[index] = { ...(stations[index] as TimelineStation), hole: holeOf(hole, waiting) };
      continue;
    }
    located.push({
      hole,
      at: hole.line === undefined ? undefined : { line: hole.line, column: hole.column ?? 1 },
    });
  }
  if (located.length === 0) return { ...model, stations };

  // 站位：逐个洞找第一个位置在其后的站；没有位置的站不参与比较。
  const stationLoc = new Map<string, LocatedHole["at"]>();
  for (const [id, phase] of phaseById) stationLoc.set(id, locOfPhase(phase));
  const merged: TimelineStation[] = [];
  const oldIndexOfNew: number[] = [];
  let cursor = 0;
  for (let index = 0; index < stations.length; index += 1) {
    const at = stationLoc.get((stations[index] as TimelineStation).id);
    while (cursor < located.length && locBefore((located[cursor] as LocatedHole).at, at)) {
      const entry = located[cursor] as LocatedHole;
      merged.push(holeStation(holeOf(entry.hole, waiting)));
      oldIndexOfNew.push(-1);
      cursor += 1;
    }
    merged.push(stations[index] as TimelineStation);
    oldIndexOfNew.push(index);
  }
  while (cursor < located.length) {
    const entry = located[cursor] as LocatedHole;
    merged.push(holeStation(holeOf(entry.hole, waiting)));
    oldIndexOfNew.push(-1);
    cursor += 1;
  }

  // 轨道重建：原相邻两站沿用原墨迹，其余新相邻段取 faint。
  const oldRails = new Map<string, TimelineRail>();
  for (const rail of model.rails) oldRails.set(`${rail.from}>${rail.to}`, rail);
  const rails: TimelineRail[] = [];
  for (let index = 0; index + 1 < merged.length; index += 1) {
    const from = oldIndexOfNew[index] as number;
    const to = oldIndexOfNew[index + 1] as number;
    const original = from >= 0 && to === from + 1 ? oldRails.get(`${from}>${to}`) : undefined;
    rails.push({
      from: index,
      to: index + 1,
      ink: original?.ink ?? "faint",
      ...(original?.kind === undefined ? {} : { kind: original.kind }),
    });
  }
  const runningIndex = merged.findIndex((station) => station.status === "running");
  return {
    ...model,
    arcs: [],
    bands: [],
    rails,
    runningIndex: runningIndex < 0 ? undefined : runningIndex,
    stations: merged,
  };
}
