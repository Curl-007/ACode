// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: 只保留代码块修正；公式（KaTeX）分支不移植（ACode 不渲染 KaTeX，
// 选区文本里没有公式的结构性错位）。
//
// 选区对应的原文，发给模型用。以浏览器给出的选区文本为底，修正一处：代码块正文渲染在
// @pierre/diffs 的 Shadow DOM 里，Selection.toString() 不包含它——用户从代码块上方拖到下方，
// 引用里却没有代码。这里把被跨过的代码块以围栏代码块形式补到它所在的位置。
// 做法是把选区拆成段并数出每段的非空白字符数，再对着选区文本逐字符消费；字符数对不上时
// （未知的渲染形态）不做替换，只把代码块附在末尾，保证内容不丢、不插错位置。
import { CODE_BLOCK_HOST_SELECTOR } from "@/selection-comment/textAnchor.js";

const CODE_LINE_SELECTOR = "[data-line]";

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

function nonWhitespaceChars(text: string): string[] {
  return Array.from(text).filter((char) => !/\s/.test(char));
}

function fencedCode(code: string): string {
  return `\`\`\`\n${code}\n\`\`\``;
}

type SelectionPiece = { kind: "text"; count: number } | { kind: "code"; code: string };

/** 按文档顺序把选区拆成「文字段 / 代码块段」，只数真正渲染出来、且可选的文本节点。 */
function describeSelectionPieces(range: Range): SelectionPiece[] {
  const root =
    range.commonAncestorContainer instanceof Element
      ? range.commonAncestorContainer
      : range.commonAncestorContainer.parentElement;
  if (!root) return [];
  const pieces: SelectionPiece[] = [];
  const probe = document.createRange();
  // 代码块宿主夹在文本节点之间；按文档顺序在走到它后面的第一个文本节点之前插入。
  const hosts = selectedCodeBlocks(range);
  const flushCodeBefore = (node: Node | null) => {
    while (hosts.length > 0) {
      const host = hosts[0]!;
      if (node && !(host.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING)) break;
      hosts.shift();
      const code = Array.from(host.shadowRoot?.querySelectorAll(CODE_LINE_SELECTOR) ?? [])
        .map((line) => (line.textContent ?? "").replace(/\n$/, ""))
        .join("\n");
      if (code.trim()) pieces.push({ kind: "code", code });
    }
  };
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  // 只走选区覆盖的那一段文本节点：从选区起点开始，越过终点就停，不遍历整条消息。
  walker.currentNode = range.startContainer;
  const first = range.startContainer.nodeType === Node.TEXT_NODE ? range.startContainer : null;
  for (let node = first ?? walker.nextNode(); node; node = walker.nextNode()) {
    const text = node as Text;
    if (range.comparePoint(text, 0) > 0) break;
    if (!range.intersectsNode(text) || !text.parentElement) continue;
    flushCodeBefore(text);
    if (getComputedStyle(text.parentElement).userSelect === "none") continue;
    const from = text === range.startContainer ? range.startOffset : 0;
    const to = text === range.endContainer ? range.endOffset : text.data.length;
    const count = nonWhitespaceChars(text.data.slice(from, to)).length;
    if (count === 0) continue;
    // display:none 的节点不在选区文本里。
    probe.selectNodeContents(text);
    if (probe.getClientRects().length === 0) continue;
    pieces.push({ kind: "text", count });
  }
  flushCodeBefore(null);
  return pieces;
}

export function readSelectionText(selection: Selection, range: Range): string {
  const text = selection.toString();
  // 绝大多数选区里没有代码块：先用便宜的查询排除，不做逐节点的统计。
  if (selectedCodeBlocks(range).length === 0) return text;
  const pieces = describeSelectionPieces(range);
  if (!pieces.some((piece) => piece.kind === "code")) return text;
  const chars = Array.from(text);
  const expected = pieces.reduce((sum, piece) => sum + (piece.kind === "text" ? piece.count : 0), 0);
  if (expected !== nonWhitespaceChars(text).length) {
    const blocks = pieces.flatMap((piece) => (piece.kind === "code" ? [fencedCode(piece.code)] : []));
    return [text.trimEnd(), ...blocks].join("\n\n");
  }
  // 代码正文单独成段、原样保留；换行整理只作用在正文文字上（代码里的连续空行不被压掉）。
  const chunks: string[] = [];
  let output = "";
  let index = 0;
  const flushProse = () => {
    const prose = output.replace(/\n{3,}/g, "\n\n").trim();
    if (prose) chunks.push(prose);
    output = "";
  };
  /** 消费选区文本里接下来的 count 个非空白字符（连同它们之间的空白）。 */
  const take = (count: number): string => {
    const start = index;
    let remaining = count;
    while (remaining > 0 && index < chars.length) {
      if (!/\s/.test(chars[index]!)) remaining -= 1;
      index += 1;
    }
    return chars.slice(start, index).join("");
  };
  /** 段与段之间的空白。 */
  const takeGap = (): string => {
    const start = index;
    while (index < chars.length && /\s/.test(chars[index]!)) index += 1;
    return chars.slice(start, index).join("");
  };
  let previous: "start" | "text" | "block" = "start";
  for (const piece of pieces) {
    if (piece.kind === "text") {
      // text 之后的间隔原样保留；代码块之后另起一段。
      if (previous === "block") {
        const gap = takeGap();
        const newlines = gap.split("\n").length - 1;
        output += "\n".repeat(Math.min(Math.max(newlines, 2), 2));
      } else if (previous === "text") {
        output += takeGap();
      }
      output += take(piece.count);
      previous = "text";
    } else {
      flushProse();
      chunks.push(fencedCode(piece.code));
      previous = "block";
    }
  }
  flushProse();
  return chunks.join("\n\n");
}
