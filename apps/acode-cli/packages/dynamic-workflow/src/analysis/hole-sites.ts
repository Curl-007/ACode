/**
 * 洞的站点类型、函数形态判定与补全溯源采集（specs/workflow-holes.md「补全溯源」）。
 *
 * 从 sites.ts 拆出：采集器主体已顶到 max-lines 门，而洞这一族（类型 + 标记识别 + 尾洞判定
 * + 展示表）是一块自洽的东西。sites.ts 原样再导出这里的类型与 `isFunctionLike`，既有的
 * `from "./sites.js"` 引用一个不改；运行时依赖只有 sites.ts → 本文件一个方向
 * （`declaredHolesOf` 对 SiteTable 只取类型）。
 */
import ts from "typescript";
import type { ScriptLoc } from "../compiler/compile.js";
import { fillKeyOf, parseFillMarker, type FillMarker } from "../hole/fill-marker.js";
import type { SiteTable } from "./sites.js";

/**
 * A `hole<T>(stage, prompt)` call site（挖洞-填充）。与 {@link ReportSite} 同一族：**sited but
 * drawn in neither graph**——洞是「脚本的形状在这里停住」，不是别人能等的一步工作；它要 id
 * 是因为停靠需要 journal 键（`hole-reached` 事件按 `hole#N` × 首达 ordinal 定位，
 * FillWorkflowHole 按它 splice）。它的实参**不是 taint sink**：stage/prompt 是给作者看的
 * 展示文本，不流向任何站点。
 *
 * `hole#N` 是自己的 per-kind 计数器，所以既有 `ask#N` / `actor#N` / `report#N` /
 * `artifact#N` / `world-read#N` id 逐字节不动（site-id stability 规则）。与 report 一样
 * 消耗全局 `order` 发现序。
 *
 * `funcDepth` 记收集时的函数嵌套深度（0 = 顶层）：fan-out 回调内的 hole 由诊断趟
 * （analysis/holes.ts，9005）按它拒绝——回调体逐元素并发执行，一个等作者来填的洞会把
 * 整个 fan-out 挂在没人能解锁的停靠上。
 */
export interface HoleSite {
  id: string;
  order: number;
  loc: ScriptLoc;
  /** `hole(stage, prompt)` 调用。 */
  call: ts.CallExpression;
  /** 包着这个洞的已补全洞（路径键，最近一层）；顶层洞没有。嵌套关系只记在这里。 */
  fill?: string;
  /** 洞调用是顶层 `return await hole(...)` 的操作数：脚本以它收尾（时间线的尾巴）。 */
  tail?: true;
  /** stage 字面量——只有无洞字符串字面量才读得出；缺席留给诊断趟按 stageExpr 定位拒绝。 */
  stage?: string;
  /** stage 实参原样保留（缺席时 undefined），供诊断定位到出问题的表达式上。 */
  stageExpr: ts.Expression | undefined;
  /** prompt 字面量；同 stage 规则。 */
  prompt?: string;
  /** prompt 实参原样保留。 */
  promptExpr: ts.Expression | undefined;
  /** 收集时的函数嵌套深度（顶层 0）；诊断趟据它拒绝 fan-out 回调内的洞。 */
  funcDepth: number;
}

/**
 * 一次补全的溯源：splice 在 IIFE 体首行留下的标记，只从**就地立即调用**的函数体上采集
 * （手写在普通函数里的标记不构成补全）。
 */
export interface HoleFillSite {
  /** 补全的**路径键**（`hole#N` 或 `hole#N>hole#M`）：逐脚本计数器会跨代撞号，路径才唯一。 */
  holeId: string;
  /** 标记里带的 stage 字面量（展示名）；缺失时调用方回退到 holeId。 */
  stage?: string;
  /** 补全体的函数节点（IIFE 的箭头/函数表达式），也是 fill 栈的入口。 */
  body: ts.FunctionLikeDeclaration;
  loc: ScriptLoc;
  /** 包着这次补全的已补全洞（路径键，最近一层）；顶层补全没有。 */
  fill?: string;
}

/**
 * 洞的展示事实（时间线用）：开放的与已补全的合成一张表，按脚本序。
 * 名字取 stage 字面量；诊断拒绝过非字面量 stage 的脚本不会走到这里，回退只为类型收窄。
 */
export interface DeclaredHole {
  /** 开放洞是站点 id（`hole#N`）；已补全洞是路径键（`hole#N>hole#M`）。 */
  id: string;
  /** 展示名（stage 字面量）。 */
  name: string;
  loc: ScriptLoc;
  /** 开放的洞以脚本收尾（顶层 `return await hole(...)`）。 */
  tail?: true;
  /** 包着它的已补全洞（路径键）。 */
  fill?: string;
  /** 已经补上了函数体（标记来自 splice）。 */
  filled?: true;
}

/** True iff the node introduces its own function scope (a body that runs only when called). */
export function isFunctionLike(node: ts.Node): boolean {
  return (
    ts.isFunctionDeclaration(node) ||
    ts.isFunctionExpression(node) ||
    ts.isArrowFunction(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isGetAccessorDeclaration(node) ||
    ts.isSetAccessorDeclaration(node) ||
    ts.isConstructorDeclaration(node)
  );
}

/**
 * 一个函数体是否**就地立即调用**（`(async () => { … })()` 的 IIFE 形态）。
 * IIFE 对 funcDepth **透明**：它不是回调（没人稍后按元素调它），而是外层语句的就地延伸——
 * 挖洞-填充的 splice 正是把洞调用换成这样一个 IIFE，fill 语句里允许再留 tail hole（嵌套
 * 生长，specs/workflow-holes.md），把 IIFE 算作嵌套函数会让每一次嵌套生长都被 9005 误杀。
 * `xs.map(async (x) => …)` 的箭头是**实参**（调用发生在 map 内部），不在本判定之列。
 */
export function isImmediatelyInvoked(node: ts.Node): boolean {
  const parent = node.parent;
  if (parent === undefined || !ts.isParenthesizedExpression(parent)) return false;
  const grandparent = parent.parent;
  return (
    grandparent !== undefined &&
    ts.isCallExpression(grandparent) &&
    grandparent.expression === parent &&
    grandparent.arguments.length === 0
  );
}

/**
 * 就地立即调用函数体首行的溯源标记（specs/workflow-holes.md「补全溯源」）。
 * 只认 IIFE：标记是 splice 的产物，普通函数（哪怕手写一个同名语句）不算补全。
 */
export function fillMarkerOfBody(
  node: ts.Node,
): { body: ts.FunctionLikeDeclaration; marker: FillMarker } | undefined {
  if (!isFunctionLike(node) || !isImmediatelyInvoked(node)) return undefined;
  const bodyNode = (node as ts.FunctionLikeDeclaration & { body?: ts.Node }).body;
  if (bodyNode === undefined || !ts.isBlock(bodyNode)) return undefined;
  const first = bodyNode.statements[0];
  if (first === undefined || !ts.isExpressionStatement(first)) return undefined;
  if (!ts.isStringLiteral(first.expression)) return undefined;
  const marker = parseFillMarker(first.expression.text);
  const bodyDecl = node as ts.FunctionLikeDeclaration;
  return marker === undefined ? undefined : { body: bodyDecl, marker };
}

/** 尾洞：顶层 `return await hole(...)` 的操作数——脚本以这个洞收尾。 */
export function isTailHole(call: ts.CallExpression, funcDepth: number): boolean {
  if (funcDepth !== 0) return false;
  const awaited = call.parent;
  return ts.isAwaitExpression(awaited) && ts.isReturnStatement(awaited.parent);
}

export function declaredHolesOf(table: SiteTable): DeclaredHole[] {
  return [
    ...table.holes.map((hole): DeclaredHole => ({
      id: hole.id,
      name: hole.stage ?? hole.id,
      loc: hole.loc,
      ...(hole.tail === true ? { tail: true as const } : {}),
      ...(hole.fill === undefined ? {} : { fill: hole.fill }),
    })),
    ...table.holeFills.map((fill): DeclaredHole => ({
      filled: true as const,
      id: fill.holeId,
      name: fill.stage ?? fill.holeId,
      loc: fill.loc,
      ...(fill.fill === undefined ? {} : { fill: fill.fill }),
    })),
  ].sort((left, right) => left.loc.line - right.loc.line || left.loc.column - right.loc.column);
}

/** 补全的路径键：外层 fill 链 + 自己的站点 id（splice 的标记里也带同一份）。 */
export { fillKeyOf };
