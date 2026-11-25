// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: split from useBrowserDesignMode.ts (400-line gate); semantics unchanged.
// See packages/ui/specs/browser-design-mode-port.md.
import { useCallback, useRef, useState } from "react";
import type { DesignRuntimeCommand, DesignSelectedElement } from "@acode/design-runtime";
import type {
  DesignElementEdit,
  DesignSourceCheck,
  DesignWriteResult,
} from "@/browser-use/useBrowserDesignSourceWriter.js";

// 选中元素的「能不能写回」检查与写回/撤销后的页面重读（从 useBrowserDesignMode 拆出，400 行治理）。
// 源码是唯一事实：每次选中变了按当前源码查一次，结果对不上当前选中就丢掉。

const selectorOf = (selection: DesignSelectedElement) => selection.element.selector ?? "";

export function useBrowserDesignWriteSync({
  checkWritable,
  latest,
  reconcileChips,
  runLatest,
  setPanelOpen,
  setSelections,
  writer,
}: {
  checkWritable: (selections: readonly DesignSelectedElement[]) => Promise<DesignSourceCheck>;
  latest: {
    current: { selections: readonly DesignSelectedElement[]; toolsVisible: boolean };
  };
  reconcileChips: () => void;
  runLatest: (command: DesignRuntimeCommand) => Promise<unknown>;
  setPanelOpen: (open: boolean) => void;
  setSelections: (items: readonly DesignSelectedElement[]) => void;
  writer: {
    commitElements: (edits: readonly DesignElementEdit[]) => Promise<DesignWriteResult>;
    undo: () => Promise<DesignWriteResult>;
    redo: () => Promise<DesignWriteResult>;
  };
}) {
  /** 选中的元素都能在源码里找到（能直接写回）；null 表示还在查 */
  const [writable, setWritable] = useState<boolean | null>(null);
  /** 主选中元素的文字能不能在面板里改（源码里只含文字） */
  const [textWritable, setTextWritable] = useState(false);
  /** 源文件读不了（不是 UTF-8、太大、读报错）：面板说明原因，不当成「元素对不上」 */
  const [sourceUnreadable, setSourceUnreadable] = useState(false);

  // ---- 选中能不能写回：每次选中变了按当前源码查一次，结果对不上当前选中就丢掉 ----
  const checkGenerationRef = useRef(0);
  const checkedKeyRef = useRef("");
  const refreshWritable = useCallback(
    (items: readonly DesignSelectedElement[]) => {
      const generation = ++checkGenerationRef.current;
      if (items.length === 0) {
        checkedKeyRef.current = "";
        setWritable(null);
        setTextWritable(false);
        return;
      }
      // 同一组元素重读（写回、撤销后）时保留上次结果，面板不闪「正在对应源码」
      const key = items.map(selectorOf).join("\n");
      if (key !== checkedKeyRef.current) setWritable(null);
      checkedKeyRef.current = key;
      void checkWritable(items).then(({ elements, readable }) => {
        if (generation !== checkGenerationRef.current) return;
        const all = readable && elements.every((element) => element.located);
        setWritable(all);
        setSourceUnreadable(!readable);
        // 面板里改文字只在单选且源码里该元素只含文字时开（!3450 SG-01）
        setTextWritable(all && elements.length === 1 && elements[0]?.textWritable === true);
      });
    },
    [checkWritable],
  );

  const applySelections = useCallback(
    (items: readonly DesignSelectedElement[]) => {
      latest.current.selections = items;
      setSelections(items);
      // 设计稿页面点中元素就打开属性面板显示它（关过面板也一样，11-05 反馈）；
      // 普通网页点选是为了把元素加进聊天，不自动弹面板挡住页面，要改再点「调整面板」（11-11 用户反馈）
      if (items.length > 0 && latest.current.toolsVisible) setPanelOpen(true);
      refreshWritable(items);
      reconcileChips();
    },
    [reconcileChips, refreshWritable],
  );

  // 写回 / 撤销之后按选择器重新读一遍选中元素：面板显示的是页面上的实际值（唯一来源），不在宿主侧拼
  const rereadSelections = useCallback(() => {
    const selectors = latest.current.selections.map(selectorOf);
    if (selectors.length > 0) void runLatest({ type: "set-selection", selectors });
  }, [runLatest]);
  const {
    commitElements: writeElements,
    undo: undoWrite,
    redo: redoWrite,
  } = writer;
  // 写回失败时页面由 writer 按这次读到的源码撤回（!3450 SG-02、Q-design-rollback-baseline）；
  // 换了页面的过期任务（stale）什么都不动，连重读也不发
  const commitElements = useCallback(
    async (edits: Parameters<typeof writeElements>[0]) => {
      const result = await writeElements(edits);
      if (result !== "stale") rereadSelections();
      return result;
    },
    [rereadSelections, writeElements],
  );
  const undo = useCallback(async () => {
    if ((await undoWrite()) === "written") rereadSelections();
  }, [rereadSelections, undoWrite]);
  const redo = useCallback(async () => {
    if ((await redoWrite()) === "written") rereadSelections();
  }, [redoWrite, rereadSelections]);


  return {
    writable,
    textWritable,
    sourceUnreadable,
    resetWritable: () => {
      setWritable(null);
      setTextWritable(false);
      setSourceUnreadable(false);
    },
    applySelections,
    commitElements,
    undo,
    redo,
  };
}
