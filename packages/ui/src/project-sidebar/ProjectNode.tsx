// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: 去掉手机远控禁用排序（`isWebRemoteControl`）与会话拖拽投递
// （`parseWorkbenchSessionDragPayload` 在 ACode 中是 `v4/workbenchDragDrop` 的等价实现，
// 但项目侧栏首版不接任务拖入项目，保留排序拖拽）。
import { useEffect, useMemo, useRef, useState } from "react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Collapsible } from "@/components/ui/collapsible.js";
import { ProjectNodeContent, type ProjectNodeProps } from "@/project-sidebar/ProjectNodeContent.js";
import { projectKey } from "@/project-sidebar/view.js";

export function ProjectNode(props: ProjectNodeProps) {
  const { project, expanded, onExpandedChange } = props;
  const online = props.availability?.online ?? true;
  const editable = online && !project.legacySingleRoot;
  const [sessionDropOver, setSessionDropOver] = useState(false);
  const dragDepth = useRef(0);
  const sessionDropTarget = editable && sessionDropOver;
  useEffect(() => {
    if (!editable) {
      dragDepth.current = 0;
      setSessionDropOver(false);
    }
  }, [editable]);
  // 主目录失效限制新建和文件入口，历史消息由独立存储读取；不能把目录存在性当作折叠开关。
  const canOpen = online;
  const isOpen = canOpen && expanded;
  const data = useMemo(
    () => ({ hostId: project.hostId, pinned: project.pinned }),
    [project.hostId, project.pinned],
  );
  const {
    setNodeRef,
    setActivatorNodeRef,
    attributes,
    listeners,
    transform,
    transition,
    isDragging,
    active,
    activeIndex,
    index,
    isOver,
  } = useSortable({ id: projectKey(project), data });
  // 原因：仅有排序位移无法明确落点；直接读取同一拖拽状态，避免提示与提交目标分叉。
  const dropPosition =
    isOver &&
    active &&
    !isDragging &&
    activeIndex >= 0 &&
    active.data.current?.pinned === project.pinned
      ? activeIndex > index
        ? "before"
        : "after"
      : null;
  return (
    <Collapsible
      asChild
      open={isOpen}
      onOpenChange={(value) => {
        if (canOpen) onExpandedChange(value);
      }}
    >
      <section
        ref={setNodeRef}
        style={{
          // 原因：项目高度不一致时 dnd-kit 会缩放活动项；只保留排序位移。
          transform: transform
            ? CSS.Transform.toString({ ...transform, scaleX: 1, scaleY: 1 })
            : undefined,
          transition,
          position: "relative",
          zIndex: dropPosition ? 20 : isDragging ? 10 : undefined,
        }}
        data-project-id={project.id}
        data-project-host={project.hostId}
        data-connection-state={props.remoteHost?.connectionStatus}
        data-project-name={project.name}
        data-primary-root-status={project.primaryRootStatus}
        className={`min-w-0 rounded-xl ${sessionDropTarget ? "bg-accent" : ""}`}
      >
        {dropPosition && (
          <div
            aria-hidden="true"
            data-testid="project-drop-indicator"
            data-drop-position={dropPosition}
            className={`pointer-events-none absolute left-5 right-2 z-20 h-0.5 bg-icon-blue ${dropPosition === "before" ? "top-0 -translate-y-1/2" : "bottom-0 translate-y-1/2"}`}
          >
            <span className="absolute -left-1 top-1/2 size-2 -translate-y-1/2 rounded-full border-2 border-icon-blue bg-sidebar" />
          </div>
        )}
        <ProjectNodeContent
          {...props}
          editable={editable}
          dragEnabled
          canOpen={canOpen}
          isOpen={isOpen}
          attributes={attributes}
          listeners={listeners}
          setActivatorNodeRef={setActivatorNodeRef}
        />
      </section>
    </Collapsible>
  );
}
