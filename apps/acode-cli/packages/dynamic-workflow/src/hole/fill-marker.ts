/**
 * 补全溯源标记（specs/workflow-holes.md「补全溯源」）：splice 后在 IIFE 体首行留下的一条
 * 字符串表达式语句，运行期无副作用，只为让分析器知道「这段代码是谁的补全体」。
 *
 * 为什么不是上游的形态（把函数体当 hole 调用的最后一个实参）：ACode 的 fill 已经钉死为
 * 「完整表达式换完整表达式」的 IIFE，改成实参形态要同时改运行期 shim、child 生成物、
 * facade 与降级器；而可视化只需要**阶段归属**，不需要执行形态改变。标记是解析层唯一入口，
 * 只在本模块格式化/解析，splice 与采集两侧不各写一份格式。
 *
 * 只有**就地立即调用**的函数体上的标记才被采集（见 analysis/sites.ts）：手写一个普通函数
 * 里的标记不构成补全。标记本身只影响展示（哪片区域属于哪次补全），不影响任何执行或授权。
 *
 * **嵌套与身份**：ACode 的站点 id 是逐脚本的 `hole#N` 计数器，splice 一代之后外层洞与新
 * 加入的内层洞可能撞上同一个 `hole#N`。所以补全的身份是**路径键**：`fill` 链 + 自己的
 * 站点 id（`hole#1>hole#2`）。开放洞在单份脚本内 id 唯一，直接用 `hole#N`。
 */

export const FILL_MARKER_PREFIX = "acode-fill:";

/** 站点 id 与路径键的形态：`hole#N` 或 `hole#N>hole#M>…`。 */
const HOLE_PATH_PATTERN = /^hole#\d+(?:>hole#\d+)*$/;

/** 路径键长度上界（与协议 id 上限同档；嵌套深度由 9005 的脚本规模自然约束）。 */
const HOLE_PATH_MAX_CHARS = 64;

export interface FillMarker {
  /** 本次补全原洞的站点 id（`hole#N`，当前脚本内唯一）。 */
  hole: string;
  /** 包着它的已补全洞的路径键；顶层补全没有。 */
  fill?: string;
  /** 洞的 stage 字面量；缺失时展示回退到路径键。 */
  stage?: string;
}

/** 把一次补全的（站点 id, 外层 fill 路径）拼成路径键。 */
export function fillKeyOf(hole: string, fill: string | undefined): string {
  return fill === undefined ? hole : `${fill}>${hole}`;
}

/**
 * 把标记格式化成**一行 JavaScript 字符串字面量**（含引号，不含分号）。
 * 结果由输入唯一决定（固定键序），splice 是确定性纯函数的一部分。
 */
export function formatFillMarker(marker: FillMarker): string {
  const payload = {
    hole: marker.hole,
    ...(marker.fill === undefined ? {} : { fill: marker.fill }),
    ...(marker.stage === undefined ? {} : { stage: marker.stage }),
  };
  return JSON.stringify(`${FILL_MARKER_PREFIX}${JSON.stringify(payload)}`);
}

/**
 * 解析字符串字面量的**值**（已解码的文本）。不是标记、前缀后不是合法 JSON、或 id 不是
 * 合法路径键时返回 undefined——看不懂的标记按没有标记处理，绝不让一条坏标记挡住编译。
 */
export function parseFillMarker(text: string): FillMarker | undefined {
  if (!text.startsWith(FILL_MARKER_PREFIX)) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.slice(FILL_MARKER_PREFIX.length));
  } catch {
    return undefined;
  }
  if (typeof parsed !== "object" || parsed === null) return undefined;
  const record = parsed as { hole?: unknown; fill?: unknown; stage?: unknown };
  if (!isHolePath(record.hole)) return undefined;
  if (record.fill !== undefined && !isHolePath(record.fill)) return undefined;
  if (record.stage !== undefined && typeof record.stage !== "string") return undefined;
  return {
    hole: record.hole,
    ...(record.fill === undefined ? {} : { fill: record.fill }),
    ...(record.stage === undefined ? {} : { stage: record.stage }),
  };
}

function isHolePath(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= HOLE_PATH_MAX_CHARS &&
    HOLE_PATH_PATTERN.test(value)
  );
}
