// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: 品牌归一；**公式（KaTeX）分支不移植**——ACode 的 Markdown 不渲染 KaTeX，
// `.katex` 选择器永无命中，保留会带进一整段无消费面的布局代码。代码块（@pierre/diffs 的
// Shadow DOM）分支保留：ACode 的代码块同样渲染在 `diffs-container` 里。
//
// 选区文字锚点：把一段 DOM Range 记成「来源行 → 第几个可选区域 → 字符偏移」，
// 之后（虚拟滚动卸载又挂回、流式追加、页面重排之后）再还原成 Range 来画标记。
// 不存 DOM 引用，也不靠全文搜索：同一句话在回答里可能出现多次，只有偏移能指到用户框的那一处。
// 还原时必须校验文字，校验不过就放弃画标记，宁可少画也不画到别处。
import type { ConversationSelectionTextAnchor } from "@/lib/conversationSelectionReference.js";

export const SELECTABLE_REGION_SELECTOR = "[data-conversation-selectable]";

/** 代码块正文的宿主元素（内容在 open Shadow DOM 里）与其中的代码行。 */
export const CODE_BLOCK_HOST_SELECTOR = "diffs-container";
const CODE_LINE_SELECTOR = "[data-line]";

function textNodesOf(region: Element): Text[] {
  const nodes: Text[] = [];
  const walker = document.createTreeWalker(region, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) nodes.push(node as Text);
  return nodes;
}

/** 选区文字里的空白（Selection.toString 会在块之间补换行）不参与比较。 */
export function normalizeSelectionText(text: string): string {
  return text.replace(/\s+/g, "");
}

function offsetWithin(region: Element, container: Node, offset: number): number | null {
  // 端点落在元素节点上时，等价于「该元素第 offset 个子节点之前」：换算成它之前所有文本的长度。
  const probe = document.createRange();
  probe.selectNodeContents(region);
  try {
    probe.setEnd(container, offset);
  } catch {
    return null;
  }
  return probe.toString().length;
}

/** 为刚创建的引用记录文字锚点；选区不在单个可选区域内时返回 null。 */
export function describeSelectionTextAnchor(
  range: Range,
  rowElement: HTMLElement,
): ConversationSelectionTextAnchor | null {
  const regions = Array.from(rowElement.querySelectorAll(SELECTABLE_REGION_SELECTOR));
  const startElement =
    range.startContainer instanceof Element
      ? range.startContainer
      : range.startContainer.parentElement;
  const region = startElement?.closest(SELECTABLE_REGION_SELECTOR);
  if (!region || !region.contains(range.endContainer)) return null;
  const regionIndex = regions.indexOf(region);
  if (regionIndex < 0) return null;
  const start = offsetWithin(region, range.startContainer, range.startOffset);
  const end = offsetWithin(region, range.endContainer, range.endOffset);
  if (start === null || end === null || end <= start) return null;
  return { regionIndex, start, end, rangeText: normalizeSelectionText(range.toString()) };
}

/** 还原锚点；行没挂载、内容变了或文字对不上时返回 null。 */
export function resolveSelectionTextAnchor(
  rowElement: HTMLElement,
  anchor: ConversationSelectionTextAnchor,
  expectedText: string,
): Range | null {
  const region = rowElement.querySelectorAll(SELECTABLE_REGION_SELECTOR)[anchor.regionIndex];
  if (!region) return null;
  let cursor = 0;
  let startNode: { node: Text; offset: number } | null = null;
  let endNode: { node: Text; offset: number } | null = null;
  for (const node of textNodesOf(region)) {
    const length = node.data.length;
    if (!startNode && anchor.start < cursor + length) {
      startNode = { node, offset: anchor.start - cursor };
    }
    if (anchor.end <= cursor + length) {
      endNode = { node, offset: anchor.end - cursor };
      break;
    }
    cursor += length;
  }
  if (!startNode || !endNode) return null;
  const range = document.createRange();
  try {
    range.setStart(startNode.node, startNode.offset);
    range.setEnd(endNode.node, endNode.offset);
  } catch {
    return null;
  }
  const expected = anchor.rangeText ?? normalizeSelectionText(expectedText);
  return normalizeSelectionText(range.toString()) === expected ? range : null;
}

export interface SelectionLineRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** 被选区跨过的代码块宿主，按文档顺序。选区端点进不了 Shadow DOM，所以相交即整块被选中。 */
function selectedCodeBlocks(range: Range): Element[] {
  const root =
    range.commonAncestorContainer instanceof Element
      ? range.commonAncestorContainer
      : range.commonAncestorContainer.parentElement;
  if (!root) return [];
  return Array.from(root.querySelectorAll(CODE_BLOCK_HOST_SELECTOR)).filter(
    (host) => host.shadowRoot && range.intersectsNode(host),
  );
}

/**
 * Range 在每一行上的文字矩形，按从上到下排序。
 *
 * 只取选区内各文本节点自身的矩形：Range.getClientRects() 对被整块选中的元素会额外返回它的
 * border box，单行段落时与文字行同高、过滤不掉，跨段落的标记就会多出一条撑满整行的线。
 */
export function getSelectionLineRects(range: Range): SelectionLineRect[] {
  const root =
    range.commonAncestorContainer instanceof Element
      ? range.commonAncestorContainer
      : range.commonAncestorContainer.parentElement;
  if (!root) return [];
  // 每个文字矩形记下它所在的块级容器（段落、列表项、表格单元格）。
  const rects: (SelectionLineRect & { block: Element })[] = [];
  const blocks = new Map<Element, Element>();
  const blockOf = (element: Element): Element => {
    let block = blocks.get(element);
    if (!block) {
      block = element;
      while (block.parentElement && getComputedStyle(block).display.startsWith("inline")) {
        block = block.parentElement;
      }
      blocks.set(element, block);
    }
    return block;
  };
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const part = document.createRange();
  // 从选区起点开始走到选区终点为止：流式输出时每帧都会重算，不能每次遍历整条消息的文本节点。
  walker.currentNode = range.startContainer;
  const first = range.startContainer.nodeType === Node.TEXT_NODE ? range.startContainer : null;
  for (let node = first ?? walker.nextNode(); node; node = walker.nextNode()) {
    const text = node as Text;
    if (range.comparePoint(text, 0) > 0) break;
    if (!range.intersectsNode(text) || !text.parentElement) continue;
    // 夹在选区中间的界面文字（表格工具栏、代码块语言标签）不可选，不属于被注释的原文。
    if (getComputedStyle(text.parentElement).userSelect === "none") continue;
    part.setStart(text, text === range.startContainer ? range.startOffset : 0);
    part.setEnd(text, text === range.endContainer ? range.endOffset : text.data.length);
    const block = blockOf(text.parentElement);
    for (const rect of part.getClientRects()) {
      if (rect.width > 0.5 && rect.height > 0.5) {
        rects.push({ left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, block });
      }
    }
  }
  // 被选区整个跨过的代码块：正文在 Shadow DOM 里，上面的遍历进不去，这里逐行补上。
  // 每行文字的矩形裁到代码块可视范围内（代码块可横向滚动，超出的部分不画）。
  for (const host of selectedCodeBlocks(range)) {
    const clip = (host.parentElement ?? host).getBoundingClientRect();
    for (const line of host.shadowRoot?.querySelectorAll(CODE_LINE_SELECTOR) ?? []) {
      part.selectNodeContents(line);
      for (const rect of part.getClientRects()) {
        const left = Math.max(rect.left, clip.left);
        const right = Math.min(rect.right, clip.right);
        if (
          right - left > 0.5 &&
          rect.height > 0.5 &&
          rect.bottom > clip.top &&
          rect.top < clip.bottom
        ) {
          rects.push({ left, right, top: rect.top, bottom: rect.bottom, block: line });
        }
      }
    }
  }
  // 同一个块里的同一视觉行合并成一条线：加粗、链接、行内代码各是独立文本节点，
  // 逐个矩形画线会在行内代码两边断开。垂直重叠超过较矮者一半就算同一行；不同块不合并。
  const lines: (SelectionLineRect & { block: Element })[] = [];
  for (const rect of rects) {
    const line = lines.find((candidate) => {
      if (candidate.block !== rect.block) return false;
      const overlap = Math.min(candidate.bottom, rect.bottom) - Math.max(candidate.top, rect.top);
      return overlap > Math.min(candidate.bottom - candidate.top, rect.bottom - rect.top) / 2;
    });
    if (line) {
      line.left = Math.min(line.left, rect.left);
      line.right = Math.max(line.right, rect.right);
      line.top = Math.min(line.top, rect.top);
      line.bottom = Math.max(line.bottom, rect.bottom);
    } else {
      lines.push({ ...rect });
    }
  }
  // 列表项从开头被选中时，下划线向左带上序号/圆点（浏览器生成的标记没有文本节点）。
  const firstLineOfItem = new Map<Element, SelectionLineRect>();
  for (const line of lines) {
    const item = line.block.closest("li");
    if (!item || !range.isPointInRange(item, 0)) continue;
    const current = firstLineOfItem.get(item);
    if (!current || line.top < current.top) firstLineOfItem.set(item, line);
  }
  for (const [item, line] of firstLineOfItem) {
    const style = getComputedStyle(item);
    const contentLeft =
      item.getBoundingClientRect().left +
      Number.parseFloat(style.borderLeftWidth) +
      Number.parseFloat(style.paddingLeft);
    line.left = Math.min(line.left, contentLeft);
  }
  return lines
    .map(({ left, right, top, bottom }) => ({ left, right, top, bottom }))
    .sort((a, b) => a.top - b.top || a.left - b.left);
}
