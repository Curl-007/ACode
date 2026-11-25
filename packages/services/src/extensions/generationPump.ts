// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: 无 modelRequestMetrics 遥测通知（no-telemetry）：准确值改为
// usage.delta（outputTokens + requestId 配对）× model_request_completed 的 durationMs，
// timeToFirstTokenMs 由流首 chunk 时间近似（spec: extension-host-port.md §10 B1-c）。
import { Emitter, type Event } from "@acode/rpc";
import { ESTIMATED_TOKEN_CHAR_DIVISOR } from "@acode/shared";
import { calculateOutputTps } from "@acode/shared";
import {
  GENERATION_STREAMING_PUSH_INTERVAL_MS,
  type GenerationMetrics,
  type WorkspaceRef,
} from "@acode/shared/extension-host";
import type { ConversationTelemetryFact } from "@acode/shared/acode-protocol-v4";
import type { IACodeAgentService } from "#src/acode-agent/acodeAgent.js";
import type { ServiceLogger } from "#src/logger/serviceLogger.js";
import {
  createWorkspaceSubscriptions,
  type WorkbenchState,
} from "#src/extensions/workbenchState.js";

// 生成速率：Window Host 是唯一聚合点。
// - 流式估算：stream.chunk 字符数 ÷ 除数常量 ÷ 距本请求首个 chunk 的时间，每个请求最多每 500ms 推一次。
// - 准确值：usage.delta 的服务商 output tokens ÷（完成事件 durationMs − 首字延迟）。
// - 只统计主轮请求；没有扩展订阅时不聚合。

/** 主轮请求的 querySource；标题生成、compact、子代理等旁路请求不计入。 */
const MAIN_TURN_QUERY_SOURCE = "main_turn";

interface StreamState {
  requestId: string;
  workspace: WorkspaceRef;
  model: { providerId: string; modelId: string };
  /** 请求开始时间（model_request_started 的 occurredAt）。 */
  startedAt: number;
  /** 本请求首个 chunk 的时间（fact 的 occurredAt）。 */
  firstChunkAt?: number;
  chars: number;
  /** 本地时钟：上一次推送的时间，用于每请求 500ms 节流。 */
  lastPushAt: number;
  /** 请求完成事件（含 durationMs）；usage.delta 与之配对出准确值。 */
  completedDurationMs?: number;
  /** usage.delta 的服务商 outputTokens。 */
  outputTokens?: number;
}

export interface GenerationPump {
  readonly onDidGenerate: Event<GenerationMetrics>;
  dispose(): void;
}

export function createGenerationPump(deps: {
  agent: Pick<IACodeAgentService, "onDynamicConversationTelemetryFact">;
  workbench: WorkbenchState;
  logger: Pick<ServiceLogger, "debug" | "info">;
  now?: () => number;
}): GenerationPump {
  const now = deps.now ?? Date.now;
  /** stream.chunk 不带 requestId：按会话记当前进行中的主轮请求（来自 model.request.status）。 */
  const streams = new Map<string, StreamState>();

  const emitFinal = (workspace: WorkspaceRef, stream: StreamState, sessionId: string) => {
    if (stream.completedDurationMs === undefined || stream.outputTokens === undefined) return;
    const firstContentMs =
      stream.firstChunkAt !== undefined ? stream.firstChunkAt - stream.startedAt : undefined;
    // 与开发者工具面板同一定义：生成时长 = durationMs − 首字延迟，两者都有且前者更大时才有准确值。
    const generationMs =
      firstContentMs !== undefined && stream.completedDurationMs > firstContentMs
        ? stream.completedDurationMs - firstContentMs
        : null;
    const outputTokensPerSecond = calculateOutputTps(stream.outputTokens, generationMs);
    if (outputTokensPerSecond === null) return;
    emitter.fire({
      sessionId,
      workspace,
      requestId: stream.requestId,
      model: stream.model,
      phase: "final",
      outputTokensPerSecond,
      outputTokens: stream.outputTokens,
      ...(firstContentMs !== undefined ? { timeToFirstTokenMs: firstContentMs } : {}),
    });
    deps.logger.debug(
      undefined,
      `generation final sessionId=${sessionId} requestId=${stream.requestId} tps=${outputTokensPerSecond.toFixed(2)}`,
    );
  };

  const handleFact = (workspace: WorkspaceRef, fact: ConversationTelemetryFact) => {
    if (fact.kind === "model.request.status") {
      const current = streams.get(fact.sessionId);
      if (fact.status === "model_request_started") {
        if (fact.querySource === MAIN_TURN_QUERY_SOURCE) {
          streams.set(fact.sessionId, {
            requestId: fact.requestId,
            workspace,
            model: { providerId: fact.providerId, modelId: fact.modelId },
            startedAt: fact.occurredAt,
            chars: 0,
            lastPushAt: Number.NEGATIVE_INFINITY,
          });
        }
        return;
      }
      if (current?.requestId !== fact.requestId) return;
      if (fact.status === "model_retry_scheduled") {
        // 重试从头流：首个 chunk 时间与字符数作废。
        delete current.firstChunkAt;
        current.chars = 0;
        return;
      }
      if (fact.status === "model_request_completed") {
        // 等 usage.delta 配对；若 usage 永远不到（旧 CLI），准确值缺席，流式估算已给过。
        current.completedDurationMs = fact.durationMs;
        emitFinal(workspace, current, fact.sessionId);
        if (current.outputTokens !== undefined) streams.delete(fact.sessionId);
        return;
      }
      if (fact.status === "model_request_failed") {
        streams.delete(fact.sessionId);
      }
      return;
    }
    if (fact.kind === "usage.delta") {
      // 主轮 usage（sidecar/compact 已在 CLI 侧过滤）；requestId 缺失时不配对。
      if (!fact.requestId) return;
      const current = streams.get(fact.sessionId);
      if (!current || current.requestId !== fact.requestId) return;
      current.outputTokens = fact.outputTokens;
      if (current.completedDurationMs !== undefined) {
        emitFinal(workspace, current, fact.sessionId);
        streams.delete(fact.sessionId);
      }
      return;
    }
    if (fact.kind !== "stream.chunk" || fact.parentToolCallId) return;
    const stream = streams.get(fact.sessionId);
    if (!stream) return;
    stream.firstChunkAt ??= fact.occurredAt;
    stream.chars += fact.chunkLength;
    const elapsedMs = fact.occurredAt - stream.firstChunkAt;
    // 回放或批量到达的流可能同一时刻到达：没有经过时间就没有速率。
    if (elapsedMs <= 0) return;
    const pushedAt = now();
    if (pushedAt - stream.lastPushAt < GENERATION_STREAMING_PUSH_INTERVAL_MS) return;
    stream.lastPushAt = pushedAt;
    const outputTokensPerSecond = (stream.chars / ESTIMATED_TOKEN_CHAR_DIVISOR / elapsedMs) * 1000;
    emitter.fire({
      sessionId: fact.sessionId,
      workspace: stream.workspace,
      requestId: stream.requestId,
      model: stream.model,
      phase: "streaming",
      outputTokensPerSecond,
    });
    // 每请求每秒最多 2 次，和消息流同数量级：只记 debug。
    deps.logger.debug(
      undefined,
      `generation streaming sessionId=${fact.sessionId} requestId=${stream.requestId} tps=${outputTokensPerSecond.toFixed(2)}`,
    );
  };

  const telemetry = createWorkspaceSubscriptions(
    (workspace) => deps.agent.onDynamicConversationTelemetryFact(workspace),
    handleFact,
    (workspaceKey) => deps.logger.info(undefined, `generation pump subscribed ${workspaceKey}`),
  );
  let active = false;
  const sync = () => telemetry.sync(deps.workbench.workspaces());
  const emitter = new Emitter<GenerationMetrics>({
    // 没有扩展订阅 models.onDidGenerate 时不做聚合。
    onWillAddFirstListener: () => {
      active = true;
      sync();
      deps.logger.info(undefined, `generation pump started workspaces=${telemetry.size()}`);
    },
    onDidRemoveLastListener: () => {
      active = false;
      telemetry.disposeAll();
      streams.clear();
      deps.logger.info(undefined, "generation pump stopped");
    },
  });
  const reportSubscription = deps.workbench.onDidChangeReport(() => {
    if (active) sync();
  });

  return {
    onDidGenerate: emitter.event,
    dispose() {
      reportSubscription.dispose();
      telemetry.disposeAll();
      streams.clear();
      emitter.dispose();
    },
  };
}
