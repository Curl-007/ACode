// run 详情页三个「打开…」动作的处理器。
//
// 三个动作同构：行 / 卡片只交意图（actor 实例、阶段 id、产物 id），workspace scope 与
// run 身份在这里补。从 WorkflowRunSidePane 抽出只为守住 400 行门；行为与抽走前逐字一致。
import { useCallback } from "react";
import type { WorkflowRunArtifactView } from "@/hooks/useWorkflowRunArtifacts.js";
import type { WorkflowActorInstance } from "@/app-shell/workflowRunPanel.js";
import type {
  OpenScopedWorkflowActorSessionSideTabRequest,
  OpenScopedWorkflowArtifactSideTabRequest,
  OpenScopedWorkflowWorkspaceSideTabRequest,
  WorkflowRunSidePaneTab,
} from "@/lib/workspaceSidePane.js";

type WorkflowRunTabScope = Pick<
  OpenScopedWorkflowWorkspaceSideTabRequest,
  "workspacePath" | "workspaceIdentity" | "remoteSessionId"
>;

export function useWorkflowRunOpenHandlers({
  artifacts,
  onOpenWorkflowActorSession,
  onOpenWorkflowArtifact,
  onOpenWorkflowWorkspace,
  tab,
  tabScope,
}: {
  /** 活投影 + journal 合并后的产物清单：产物行只给 id，其余字段要现查。 */
  artifacts: readonly WorkflowRunArtifactView[];
  onOpenWorkflowActorSession?: (request: OpenScopedWorkflowActorSessionSideTabRequest) => void;
  onOpenWorkflowArtifact?: (request: OpenScopedWorkflowArtifactSideTabRequest) => void;
  onOpenWorkflowWorkspace?: (request: OpenScopedWorkflowWorkspaceSideTabRequest) => void;
  tab: WorkflowRunSidePaneTab;
  tabScope: WorkflowRunTabScope;
}) {
  const handleOpenActor = useCallback(
    (instance: WorkflowActorInstance) => {
      onOpenWorkflowActorSession?.({
        ...tabScope,
        parentSessionId: tab.parentSessionId,
        runId: tab.runId,
        ...(instance.sessionId ? { actorSessionId: instance.sessionId } : {}),
        siteId: instance.siteId,
        ordinal: instance.ordinal,
        ...(instance.name ? { actorName: instance.name } : {}),
      });
    },
    [onOpenWorkflowActorSession, tab.parentSessionId, tab.runId, tabScope],
  );

  // 脚本 transcript：与 actor 同构，行只交出阶段 id，scope 与 run 身份在这里补。
  const handleOpenWorkspace = useCallback(
    (phaseId: string) => {
      onOpenWorkflowWorkspace?.({
        ...tabScope,
        parentSessionId: tab.parentSessionId,
        toolCallId: tab.toolCallId,
        runId: tab.runId,
        ...(tab.workflowName ? { workflowName: tab.workflowName } : {}),
        phaseId,
      });
    },
    [
      onOpenWorkflowWorkspace,
      tab.parentSessionId,
      tab.runId,
      tab.toolCallId,
      tab.workflowName,
      tabScope,
    ],
  );

  const handleOpenArtifact = useCallback(
    (artifactId: string) => {
      // 卡片只发意图（哪个产物），会话与 workspace 身份由这里补齐——与 actor transcript
      // 同一条论证：卡片不感知 scope。**不带版本号**：打开即最新版。
      //
      // 这份清单是活投影 + journal 的合并视图，所以 `contentType` 与 `sourcePath` 两个键都在：
      // 前者让宿主把 html 产物直接开成浏览器 tab，后者省掉宿主再查一次 journal。
      const artifact = artifacts.find((candidate) => candidate.id === artifactId);
      onOpenWorkflowArtifact?.({
        ...tabScope,
        parentSessionId: tab.parentSessionId,
        runId: tab.runId,
        artifactId,
        ...(artifact?.title === undefined ? {} : { title: artifact.title }),
        ...(artifact?.contentType === undefined ? {} : { contentType: artifact.contentType }),
        ...(artifact?.sourcePath === undefined ? {} : { sourcePath: artifact.sourcePath }),
      });
    },
    [artifacts, onOpenWorkflowArtifact, tab.parentSessionId, tab.runId, tabScope],
  );

  return { handleOpenActor, handleOpenArtifact, handleOpenWorkspace };
}
