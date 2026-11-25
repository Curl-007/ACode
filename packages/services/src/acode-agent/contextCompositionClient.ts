// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；剥离 modelRequestMetrics 遥测通知（no-telemetry 红线，
// spec: extension-host-port.md §10 B1-c）；指标改由 runtime 请求完成监听（见 generationPump）。
// App 侧 context 组成：查询与变更通知路由（existing-only）。
// 不在模块顶层创建 logger：本文件经 acodeAgent 可达 Renderer。
import { Emitter, type Event } from "@acode/rpc";
import {
  V4_METHODS,
  V4_NOTIFICATIONS,
  v4ConversationContextCompositionChangedSchema,
  v4ConversationContextCompositionParamsSchema,
  v4ConversationContextCompositionResultSchema,
  type ContextComposition,
  type ContextCompositionChangedEvent,
} from "@acode/shared/acode-protocol-v4";
import type { ModelSelection } from "@acode/shared";
import type { ServiceLogger } from "#src/logger/serviceLogger.js";
import type { ACodeAgentWorkspaceTarget } from "#src/acode-agent/acodeAgentPluginParams.js";
import type { ACodeProtocolClient } from "#src/acode-agent/acodeProtocolClient.js";

/** JSON-RPC method-not-found：旧 CLI 不认识查询方法。 */
const METHOD_NOT_FOUND_CODE = -32601;

export interface ACodeAgentContextCompositionParams extends ACodeAgentWorkspaceTarget {
  sessionId: string;
  /** 完整模型选择（含思考档位）；省略时 CLI 用会话当前模型。草稿按 Renderer 报告的所选模型传。 */
  modelSelection?: ModelSelection;
}

export interface ContextCompositionClientDeps {
  /** existing-only：工作区没有运行中的 CLI 时返回 undefined，不启动进程。 */
  getExistingClient(target: ACodeAgentWorkspaceTarget): ACodeProtocolClient | undefined;
  resolveWorkspaceKey(target: ACodeAgentWorkspaceTarget): string;
  logger: Pick<ServiceLogger, "debug">;
}

export interface ContextCompositionClient {
  getContextComposition(
    params: ACodeAgentContextCompositionParams,
  ): Promise<ContextComposition | null>;
  onDidChange(target: ACodeAgentWorkspaceTarget): Event<ContextCompositionChangedEvent>;
  /** 通知路由：认识的方法返回 true（已处理，调用方直接 return）。 */
  handleNotification(
    workspace: ACodeAgentWorkspaceTarget,
    message: { method: string; params?: unknown },
  ): boolean;
  dispose(): void;
}

export function createContextCompositionClient(
  deps: ContextCompositionClientDeps,
): ContextCompositionClient {
  const changedEmitters = new Map<string, Emitter<ContextCompositionChangedEvent>>();
  const emitterFor = (target: ACodeAgentWorkspaceTarget) => {
    const key = deps.resolveWorkspaceKey(target);
    let emitter = changedEmitters.get(key);
    if (!emitter) {
      emitter = new Emitter<ContextCompositionChangedEvent>();
      changedEmitters.set(key, emitter);
    }
    return emitter;
  };

  return {
    async getContextComposition(params) {
      const wire = v4ConversationContextCompositionParamsSchema.parse({
        sessionId: params.sessionId,
        ...(params.modelSelection ? { modelSelection: params.modelSelection } : {}),
      });
      // existing-only：没有运行中的 CLI 就没有内存里的会话，按「会话不在内存」处理。
      const client = deps.getExistingClient(params);
      if (!client) return null;
      try {
        const result = await client.request(
          V4_METHODS.conversationContextComposition,
          wire,
          v4ConversationContextCompositionResultSchema,
        );
        return result.composition;
      } catch (error) {
        // 旧 CLI 不认识方法：界面显示「当前版本不支持」，不当作错误。
        if (isMethodNotFoundError(error)) return null;
        throw error;
      }
    },
    onDidChange(target) {
      return emitterFor(target).event;
    },
    handleNotification(workspace, message) {
      if (message.method === V4_NOTIFICATIONS.conversationContextCompositionChanged) {
        const parsed = v4ConversationContextCompositionChangedSchema.safeParse(message.params);
        if (parsed.success) emitterFor(workspace).fire(parsed.data);
        // 每次变更一条，按消息流同数量级，只记 debug。
        else deps.logger.debug(undefined, "丢弃无效 context 组成变更通知");
        return true;
      }
      return false;
    },
    dispose() {
      for (const emitter of changedEmitters.values()) emitter.dispose();
      changedEmitters.clear();
    },
  };
}

function isMethodNotFoundError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === METHOD_NOT_FOUND_CODE
  );
}
