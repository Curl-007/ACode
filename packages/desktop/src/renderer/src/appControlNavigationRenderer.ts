// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename; 线协议收进 @acode/shared/app-control/navigation。
import type {
  AppNavigationHandler,
  AppNavigationRendererMessage,
  AppNavigationResult,
} from "@acode/shared/app-control/navigation";

/**
 * Renderer 侧导航 owner：只登记本窗口的跳转能力。
 * 同一窗口只有一个导航意图，新请求让旧请求失去选择资格（superseded）。
 */
export function registerAppControlNavigationHandler(
  transport: {
    subscribe(handler: (message: AppNavigationRendererMessage) => void): () => void;
    register(generation: string): void;
    unregister(generation: string): void;
    reply(message: {
      requestId: string;
      generation: string;
      result: AppNavigationResult;
    }): void;
  },
  handler: AppNavigationHandler,
  generation: string,
): () => void {
  let disposed = false;
  const pending = new Map<string, AbortController>();
  const unsubscribe = transport.subscribe((message) => {
    if (disposed || message.generation !== generation) return;
    if (message.type === "cancel") {
      pending.get(message.requestId)?.abort();
      pending.delete(message.requestId);
      return;
    }
    if (pending.has(message.requestId)) return;
    for (const [requestId, current] of pending) {
      pending.delete(requestId);
      current.abort();
      transport.reply({
        requestId,
        generation,
        result: { status: "unavailable", reason: "superseded" },
      });
    }
    const controller = new AbortController();
    pending.set(message.requestId, controller);
    const finish = (result: AppNavigationResult) => {
      if (pending.get(message.requestId) !== controller) return;
      pending.delete(message.requestId);
      if (disposed) return;
      transport.reply({
        requestId: message.requestId,
        generation,
        result: controller.signal.aborted ? { status: "unavailable", reason: "cancelled" } : result,
      });
    };
    try {
      void handler(message.target, controller.signal).then(finish, (error: unknown) =>
        finish({
          status: "unavailable",
          reason: error instanceof Error ? error.message : String(error),
        }),
      );
    } catch (error) {
      finish({
        status: "unavailable",
        reason: error instanceof Error ? error.message : String(error),
      });
    }
  });
  try {
    transport.register(generation);
  } catch (error) {
    disposed = true;
    for (const current of pending.values()) current.abort();
    pending.clear();
    unsubscribe();
    throw error;
  }
  return () => {
    if (disposed) return;
    disposed = true;
    for (const current of pending.values()) current.abort();
    pending.clear();
    try {
      transport.unregister(generation);
    } finally {
      unsubscribe();
    }
  };
}
