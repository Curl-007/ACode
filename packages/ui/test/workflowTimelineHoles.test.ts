// Modified by ACode: ported from zai-org/ZCode v4.0.0 with local modifications.
// 脊线上的洞与补全（spec: packages/ui/specs/workflow-timeline-holes.md）。
// 洞层是纯函数：站位、状态、补全归属、轨道重建全部可穷举断言。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import type { WorkflowRunState } from "@acode/shared/acode-protocol-v4";
import type { WorkflowCausalityGraphData } from "../src/components/workflow-graph/types.js";
import { withTimelineHoles } from "../src/components/workflow-timeline/timeline-holes.js";
import type {
  TimelineStation,
  WorkflowTimelineModel,
} from "../src/components/workflow-timeline/timeline-model.js";
import zhCN from "../src/i18n/locales/zh-CN.js";
import enUS from "../src/i18n/locales/en-US.js";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const pane = read("../src/app-shell/WorkflowRunSidePane.tsx");
const phaseList = read("../src/app-shell/WorkflowRunPhaseList.tsx");

function station(id: string, name?: string): TimelineStation {
  return {
    id,
    naming: { id, ...(name === undefined ? {} : { name }) },
    pills: [],
    status: undefined,
    visited: false,
    rounds: 0,
    onLoop: false,
    track: 0,
  };
}

function model(stations: TimelineStation[], rails: WorkflowTimelineModel["rails"] = []): WorkflowTimelineModel {
  return { arcs: [], bands: [], live: false, rails, runningIndex: undefined, stations };
}

function graph(input: {
  holes?: NonNullable<WorkflowCausalityGraphData["holes"]>;
  phases?: NonNullable<WorkflowCausalityGraphData["phases"]>;
}): WorkflowCausalityGraphData {
  return {
    handoffs: [],
    lanes: [],
    participants: [],
    steps: [],
    ...(input.holes === undefined ? {} : { holes: input.holes }),
    ...(input.phases === undefined ? {} : { phases: input.phases }),
  } as unknown as WorkflowCausalityGraphData;
}

test("零洞脚本原样返回同一个模型对象（对象身份缓存不破）", () => {
  const source = model([station("phase#1", "准备")]);
  assert.equal(withTimelineHoles(source, graph({}), undefined), source);
});

test("开放洞按源位置插站：在第一个位置在它之后的阶段之前", () => {
  const source = model(
    [station("phase#1", "准备"), station("phase#2", "收尾")],
    [{ from: 0, ink: "strong", to: 1 }],
  );
  const next = withTimelineHoles(
    source,
    graph({
      holes: [{ siteId: "hole#1", name: "决定导览结构", line: 5, column: 1 }],
      phases: [
        { id: "phase#1", name: "准备", line: 1, column: 1 },
        { id: "phase#2", name: "收尾", line: 10, column: 1 },
      ],
    }),
    undefined,
  );
  assert.deepEqual(
    next.stations.map((item) => item.id),
    ["phase#1", "hole#1", "phase#2"],
  );
  assert.equal(next.stations[1]?.hole?.state, "open");
  assert.equal(next.stations[1]?.hole?.name, "决定导览结构");
  // 插入后轨道重建：旧下标失效，按新相邻关系成段；弧与带撤下。
  assert.deepEqual(next.rails, [
    { from: 0, ink: "faint", to: 1 },
    { from: 1, ink: "faint", to: 2 },
  ]);
  assert.deepEqual(next.arcs, []);
  assert.deepEqual(next.bands, []);
});

test("run 停在洞上 → waiting：prompt/askedAt 随行；holeId 的复合身份被拆开", () => {
  const run = {
    pendingHoles: [
      { askedAt: 1_700_000_000_000, holeId: "hole#1@2", ordinal: 2, prompt: "盘点：空", stage: "第1步" },
    ],
  } as unknown as WorkflowRunState;
  const next = withTimelineHoles(
    model([station("phase#1", "准备")]),
    graph({
      holes: [{ siteId: "hole#1", name: "第1步", line: 1, column: 1 }],
      phases: [{ id: "phase#1", name: "准备", line: 5, column: 1 }],
    }),
    run,
  );
  const hole = next.stations[0]?.hole;
  assert.equal(hole?.state, "waiting");
  assert.equal(hole?.prompt, "盘点：空");
  assert.equal(hole?.since, 1_700_000_000_000);
  assert.equal(next.stations[0]?.status, "running");
  assert.equal(next.runningIndex, 0);
});

test("已补全的洞若本来就是一站（路径键命中）→ 只挂徽标，不另插站", () => {
  const next = withTimelineHoles(
    model([station("phase#1", "准备"), station("hole#1", "第1步")]),
    graph({
      holes: [{ filled: true, siteId: "hole#1", name: "第1步", line: 5, column: 1 }],
      phases: [{ id: "phase#1", name: "准备", line: 1, column: 1 }],
    }),
    undefined,
  );
  assert.equal(next.stations.length, 2);
  assert.equal(next.stations[1]?.hole?.state, "filled");
});

test("补全归属：phases[].fill 让成员站带笔形徽标，名字从洞表取", () => {
  const next = withTimelineHoles(
    model([station("phase#1", "准备"), station("phase#2", "整理")]),
    graph({
      holes: [{ filled: true, siteId: "hole#1", name: "第1步", line: 5, column: 1 }],
      phases: [
        { id: "phase#1", name: "准备", line: 1, column: 1 },
        { fill: "hole#1", id: "phase#2", name: "整理", line: 6, column: 1 },
      ],
    }),
    undefined,
  );
  const member = next.stations.find((item) => item.id === "phase#2");
  assert.deepEqual(member?.fill, { holeId: "hole#1", name: "第1步" });
});

test("尾洞在所有站之后：接到末尾", () => {
  const next = withTimelineHoles(
    model([station("phase#1", "准备")]),
    graph({
      holes: [{ siteId: "hole#1", name: "最终步", line: 99, column: 1, tail: true }],
      phases: [{ id: "phase#1", name: "准备", line: 1, column: 1 }],
    }),
    undefined,
  );
  assert.deepEqual(
    next.stations.map((item) => item.id),
    ["phase#1", "hole#1"],
  );
  assert.equal(next.stations[1]?.hole?.tail, true);
});

test("洞层接在侧板模型上（PhaseList 通过 StationBadges 画徽标）", () => {
  assert.match(pane, /withTimelineHoles\(model, graph, run\)/u);
  assert.match(pane, /model=\{timeline\}/u);
  assert.match(phaseList, /StationBadges/u);
});

test("i18n：四个洞徽标键两种语言齐全", () => {
  const ids = [
    "chat.toolCall.workflow.timeline.hole.open",
    "chat.toolCall.workflow.timeline.hole.waiting",
    "chat.toolCall.workflow.timeline.hole.filled",
    "chat.toolCall.workflow.timeline.hole.fill",
  ] as const;
  for (const id of ids) {
    assert.equal(typeof zhCN[id], "string", `zh-CN 缺 ${id}`);
    assert.equal(typeof enUS[id], "string", `en-US 缺 ${id}`);
  }
});
