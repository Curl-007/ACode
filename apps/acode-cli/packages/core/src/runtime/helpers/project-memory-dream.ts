// Dream（项目记忆整理）的 runtime 驱动：会话选择、时机/锁 gate、记忆 agent 循环、
// 一次性 memory_update 提醒的消费。规格：apps/acode-cli/specs/memory-dream.md。
// 来源：机制移植自 zai-org/ZCode v4.0.0（Apache-2.0，Copyright 2026 Z.AI Co., Ltd）。
// Modified by ACode: drives the ACode runMemoryAgentLoop (executeTool + scope guard +
// write lifecycle, same as extraction) instead of the upstream entries/renderRequest loop;
// recall invalidation reduces to readFileState eviction (K1 injector re-verifies signatures
// before injection, so stale recall is fail-closed by the existing mechanism); inContextPaths
// uses readFileState + MEMORY.md (no upstream recall-state in this build); no auto-trigger.
import { basename, join, resolve } from "node:path";

import type { SessionInfo, TraceContext } from "../deps.js";
import {
  systemReminderAttachmentEntry,
  type RuntimeAttachmentEntry,
} from "../../agent/message-history.js";
import {
  acquireDreamLock,
  buildMemoryDreamPrompt,
  collectDreamTouchedPaths,
  evaluateAutoDreamTiming,
  readDreamLastConsolidatedAt,
  restoreDreamLockAfterFailure,
} from "../../memory/dream.js";
import { runMemoryAgentLoop } from "../../memory/memory-agent-loop.js";
import { getSessionShellSelectionFromConfig } from "../methods/session-shell-environment.js";
import { createReadFileStateKey, findLatestReadFileState } from "../../tool/read-file-state.js";
import type { AgentRuntimeInternal } from "../internal.js";
import { getRuntimeSidecarPort } from "../runtime-sidecar.js";
import {
  buildProjectMemoryAgentProviderMessages,
  captureProjectMemoryAgentContext,
  createProjectMemoryAgentToolExecutor,
  type ProjectMemoryAgentContext,
} from "./project-memory-agent.js";
import { isMainMemoryTaskType, resolveEnabledProjectMemoryRoot } from "./project-memory.js";

const DREAM_MINIMUM_TRANSCRIPT_SESSIONS = 5;
const DREAM_MAX_TURNS = 50;
const MEMORY_INDEX_BASENAME = "MEMORY.md";

export interface ProjectMemoryUpdate {
  inContextPaths: string[];
  paths: string[];
  source: "dream";
  summary: string;
}

export function selectProjectDreamSessions(input: {
  currentSessionId: AgentRuntimeInternal["sessionId"];
  sessions: readonly SessionInfo[];
  workspacePath: string;
  workspaceIdentity?: string;
}): SessionInfo[] {
  const workspaceIdentity = input.workspaceIdentity?.trim();
  const workspacePath = workspaceIdentity ? undefined : resolve(input.workspacePath);

  return input.sessions.filter((session) => {
    if (session.id === input.currentSessionId) return false;
    if (!isMainMemoryTaskType(session.taskType)) return false;
    if (workspaceIdentity) return session.workspaceID === workspaceIdentity;
    return resolve(session.directory) === workspacePath;
  });
}

// 当前产品链路不自动触发 Dream（沿上游）；保留可等待的 handler，自动调度待产品裁决。
export async function runProjectMemoryDream(
  runtime: AgentRuntimeInternal,
  input: { traceContext: TraceContext },
): Promise<void> {
  const memoryRoot = resolveEnabledProjectMemoryRoot(runtime.config, runtime.workspaceRoot);
  if (!memoryRoot) return;
  if (runtime.isRemoteWorkspace()) return;
  if (!runtime.sessionStore || !runtime.fileSystemPort) return;
  if (!runtime.modelIoDir) return;

  const context = captureProjectMemoryAgentContext(runtime, {
    memoryRoot,
    operation: "project_memory_dream",
    traceContext: input.traceContext,
  });
  await executeProjectMemoryDream(runtime, context);
}

export function consumePendingProjectMemoryUpdate(
  runtime: AgentRuntimeInternal,
): RuntimeAttachmentEntry | undefined {
  const update = getRuntimeSidecarPort(runtime).takePendingMemoryUpdate();
  if (!update) return undefined;
  return systemReminderAttachmentEntry("memory_update", formatProjectMemoryUpdate(update));
}

async function executeProjectMemoryDream(
  runtime: AgentRuntimeInternal,
  context: ProjectMemoryAgentContext,
): Promise<void> {
  const telemetry = runtime.agentTelemetry.detached({
    causation: context.causation,
    executionKind: "background",
    operation: "project_memory_dream",
    targetKind: "project_memory",
    traceContext: context.traceContext,
    trigger: "scheduler",
  });

  await telemetry.run(async () => {
    let acquiredPriorMtimeMs: number | undefined;
    try {
      const sidecar = getRuntimeSidecarPort(runtime);
      const nowMs = runtime.now().getTime();
      const lastConsolidatedAtMs = await readDreamLastConsolidatedAt(context.memoryRoot);
      const timing = evaluateAutoDreamTiming({
        lastConsolidatedAtMs,
        lastScanAtMs: runtime.memoryDreamLastScanAtMs,
        nowMs,
      });
      if (timing.decision === "skip") {
        telemetry.setResultType("metadata");
        telemetry.finishCompleted();
        return;
      }

      sidecar.markDreamScanned(nowMs);
      const sessions = selectProjectDreamSessions({
        currentSessionId: runtime.sessionId,
        sessions: await runtime.sessionStore!.listSessions(),
        workspacePath: context.workspaceRoot,
        workspaceIdentity: runtime.config.memory?.workspaceIdentity,
      });
      const transcriptSessionIds = await recentModelIoSessionIds(
        runtime,
        sessions,
        context,
        lastConsolidatedAtMs,
      );
      if (transcriptSessionIds.length < DREAM_MINIMUM_TRANSCRIPT_SESSIONS) {
        telemetry.setResultType("metadata");
        telemetry.finishCompleted();
        return;
      }

      const priorMtimeMs = await acquireDreamLock({ memoryRoot: context.memoryRoot, nowMs });
      if (priorMtimeMs === null) {
        telemetry.setResultType("metadata");
        telemetry.finishCompleted();
        return;
      }
      acquiredPriorMtimeMs = priorMtimeMs;

      const prompt = buildMemoryDreamPrompt({
        memoryRoot: context.memoryRoot,
        sessionIds: transcriptSessionIds,
        transcriptRoot: runtime.modelIoDir!,
      });
      const providerMessages = buildProjectMemoryAgentProviderMessages(runtime, context, prompt);
      const executor = createProjectMemoryAgentToolExecutor(runtime, context);
      const touchedPaths = new Set<string>();
      // scope guard 沿 extraction 同款（specs/memory-injection-fail-closed.md R9）：
      // 循环期间记忆 scope 变化立即停轮，不把整理写进已不属于本会话的目录。
      let scopeSuperseded = false;
      const isScopeStillCurrent = () => {
        if (scopeSuperseded) return false;
        const current = resolveEnabledProjectMemoryRoot(runtime.config, runtime.workspaceRoot);
        if (current === context.memoryRoot) return true;
        scopeSuperseded = true;
        return false;
      };

      await runMemoryAgentLoop({
        // 实际 shell 选择与 executor 同源（specs/bash-cmd-readonly-policy.md）。
        bashShellSelection: getSessionShellSelectionFromConfig(runtime.config),
        executeTool: async (toolCall, options) => {
          collectDreamTouchedPaths(touchedPaths, {
            rootDir: context.memoryRoot,
            toolCall,
            workingDirectory: context.workingDirectory,
            workspaceRoot: context.workspaceRoot,
          });
          return executor.execute(toolCall, {
            signal: options.abortSignal,
            traceContext: context.traceContext,
          });
        },
        isScopeStillCurrent,
        maxTurns: DREAM_MAX_TURNS,
        // 写侧生命周期沿 extraction（veracity 缺省 + 归一化去重合并）；dream 是整理者，
        // 缺省档 extracted 与 extraction 同源，enforcement 失败只 warn 不断循环。
        memoryWriteLifecycle: {
          defaultVeracity: "extracted",
          fileSystem: runtime.fileSystemPort!,
          logger: runtime.logger,
        },
        messages: providerMessages,
        model: context.model,
        rootDir: context.memoryRoot,
        tools: context.tools,
        workingDirectory: context.workingDirectory,
        workspaceRoot: context.workspaceRoot,
      });

      const paths = [...touchedPaths];
      if (paths.length > 0 && !scopeSuperseded) {
        sidecar.setPendingMemoryUpdate(createProjectMemoryUpdate(runtime, paths));
        invalidateDreamTouchedReadState(runtime, paths);
      }
      telemetry.finishCompleted();
    } catch (error) {
      telemetry.finishFailed("execute", "internal", error);
      if (acquiredPriorMtimeMs !== undefined) {
        try {
          await restoreDreamLockAfterFailure({
            memoryRoot: context.memoryRoot,
            priorMtimeMs: acquiredPriorMtimeMs,
          });
        } catch {
          // Dream 已失败；lock 恢复失败不改变前台 turn，也不追加第二套恢复机制。
        }
      }
    }
  });
}

async function recentModelIoSessionIds(
  runtime: AgentRuntimeInternal,
  sessions: readonly SessionInfo[],
  context: ProjectMemoryAgentContext,
  lastConsolidatedAtMs: number,
): Promise<string[]> {
  const sessionIds = await Promise.all(
    sessions.map(async (session) => {
      try {
        const result = await runtime.fileSystemPort!.stat({
          path: join(runtime.modelIoDir!, `model-io-${session.id}.jsonl`),
          trace: context.traceContext,
        });
        // gate 以真实 transcript mtime 为准；SessionStore.updated 只描述 durable session，
        // 不能代替 transcript 是否在上次 consolidation 后发生变化。
        return result.kind === "file" &&
          result.mtimeMs !== undefined &&
          result.mtimeMs > lastConsolidatedAtMs
          ? String(session.id)
          : undefined;
      } catch {
        return undefined;
      }
    }),
  );
  return sessionIds.filter((sessionId): sessionId is string => sessionId !== undefined);
}

/**
 * Dream 改盘后的 Read 缓存失效（ACode 适配，spec §1）：清 readFileState 对应路径的全部
 * offset/limit 条目。K1 语义召回无需新增失效 API——injector 注入前重验证签名
 * （mtimeMs/contentHash），改盘后 entry-modified fail-closed 拒绝，既有机制覆盖。
 */
function invalidateDreamTouchedReadState(
  runtime: AgentRuntimeInternal,
  paths: readonly string[],
): void {
  if (paths.length === 0) return;
  const touchedPathKeys = new Set(
    paths.map((path) => createReadFileStateKey(path, undefined, undefined).split("\0")[0]!),
  );
  // 先收集再删：避免迭代中修改 Map。key = pathKey\0offset\0limit，pathKey 前缀匹配即同文件。
  const staleKeys = [...runtime.readFileState.keys()].filter((key) =>
    touchedPathKeys.has(key.split("\0")[0]!),
  );
  for (const key of staleKeys) runtime.readFileState.delete(key);
}

function createProjectMemoryUpdate(
  runtime: AgentRuntimeInternal,
  paths: string[],
): ProjectMemoryUpdate {
  const inContextPaths = paths.filter(
    (path) =>
      basename(path) === MEMORY_INDEX_BASENAME ||
      findLatestReadFileState(runtime.readFileState, path) !== undefined,
  );
  return {
    inContextPaths,
    paths,
    source: "dream",
    summary: `consolidated ${paths.length} memory file${paths.length === 1 ? "" : "s"}`,
  };
}

function formatProjectMemoryUpdate(update: ProjectMemoryUpdate): string {
  const lines = [
    `Background memory consolidation updated your memory directory: ${update.summary}`,
  ];
  if (update.paths.length > 0) {
    lines.push(`Files changed: ${update.paths.join(", ")}`);
  }
  if (update.inContextPaths.length > 0) {
    lines.push(
      `Your loaded copy of ${update.inContextPaths.join(", ")} is now stale relative to disk — Read it again if you need current contents.`,
    );
  }
  lines.push(
    "This is ambient context — do not narrate it to the user unless they ask or it is directly relevant to their request.",
  );
  return lines.join("\n");
}