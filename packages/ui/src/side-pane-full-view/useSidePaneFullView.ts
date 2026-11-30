// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: 首版只记「面板全屏」一个布尔（上游是 surface + floating 的状态机），
// 记忆按 workspace（ACode 的 taskSidePaneMemory 就是 workspace 级），面板关闭即清除。
//
// 侧边面板全屏的唯一状态所有者（spec: packages/ui/specs/side-pane-full-view.md）。
import { useCallback, useEffect, useRef, useState } from "react";
import {
  buildTaskSidePaneMemoryKey,
  readTaskSidePaneMemoryState,
  saveTaskSidePaneMemoryState,
} from "@/lib/taskSidePaneMemory.js";

export interface SidePaneFullViewController {
  /** 生效中的全屏：面板打开且记忆为 true。 */
  fullView: boolean;
  toggle: () => void;
}

/** 由开变关的那一帧要清记忆（上游同一条：面板关闭即退出完整视图）。纯函数，便于直测。 */
export function shouldClearFullView({
  wasOpen,
  isOpen,
  fullView,
}: {
  wasOpen: boolean;
  isOpen: boolean;
  fullView: boolean;
}): boolean {
  return wasOpen && !isOpen && fullView;
}

export function useSidePaneFullView({
  workspacePath,
  workspaceIdentity,
  isOpen,
}: {
  workspacePath: string;
  workspaceIdentity?: string;
  isOpen: boolean;
}): SidePaneFullViewController {
  // 与面板 tabs 同一把钥匙：taskId 不参与（切 task 不清面板状态）。
  const key = buildTaskSidePaneMemoryKey({
    workspacePath,
    workspaceIdentity,
    taskId: null,
  });
  const [stored, setStored] = useState(
    () => readTaskSidePaneMemoryState(key).sidePaneFullView,
  );
  // workspace 切换：改成读新 key 的值（不写回，也不算「关闭」）。
  const keyRef = useRef(key);
  useEffect(() => {
    if (keyRef.current === key) return;
    keyRef.current = key;
    setStored(readTaskSidePaneMemoryState(key).sidePaneFullView);
  }, [key]);

  const write = useCallback(
    (value: boolean) => {
      saveTaskSidePaneMemoryState(key, { sidePaneFullView: value });
      setStored(value);
    },
    [key],
  );

  // 关闭清除：用 ref 镜像最新值，effect 只依赖开合，不因 stored 变化重跑。
  const latestRef = useRef({ isOpen, stored });
  latestRef.current = { isOpen, stored };
  const previousOpenRef = useRef(isOpen);
  useEffect(() => {
    const wasOpen = previousOpenRef.current;
    previousOpenRef.current = isOpen;
    if (
      shouldClearFullView({ wasOpen, isOpen, fullView: latestRef.current.stored })
    ) {
      write(false);
    }
  }, [isOpen, write]);

  const toggle = useCallback(() => {
    // 面板关着时没有可全屏的对象：按钮本来就只在打开时渲染，这里守住不可达路径。
    if (!latestRef.current.isOpen) return;
    write(!latestRef.current.stored);
  }, [write]);

  return {
    fullView: isOpen && stored,
    toggle,
  };
}
