// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename; B3-c 把 renderer/host/main 三段线协议收进 shared，
// 使 channels.ts 与 validation.ts 共用同一份 schema（上游原放在 desktop 模块内）。
import { z } from "zod";

/** Renderer ↔ Main 的导航 IPC 频道；channels.ts 从这里取唯一字面量。 */
export const APP_NAVIGATION_CHANNEL = "acode:app-control-navigation";

const identifier = z.string().min(1).max(4096);

/** 导航目标：workspacePath 用于定位，identity 存在时优先按身份匹配（与任务 key 规则一致）。 */
export const appNavigationTargetSchema = z.strictObject({
  workspacePath: identifier,
  workspaceIdentity: identifier.optional(),
  taskId: identifier,
});
export type AppNavigationTarget = z.infer<typeof appNavigationTargetSchema>;

export const appNavigationResultSchema = z.strictObject({
  status: z.enum(["opened", "unavailable"]),
  uiTarget: identifier.optional(),
  reason: z.string().optional(),
});
export type AppNavigationResult = z.infer<typeof appNavigationResultSchema>;

/** renderer 侧导航处理器：只做窗口内跳转，不建立连接、不创建会话。 */
export type AppNavigationHandler = (
  target: AppNavigationTarget,
  signal: AbortSignal,
) => Promise<AppNavigationResult>;

// ── host → main ─────────────────────────────────────────────────────────────

export const appNavigationHostMessageSchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("app-navigation-open"),
    requestId: identifier,
    uiTarget: identifier.optional(),
    target: appNavigationTargetSchema,
  }),
  z.strictObject({ type: z.literal("app-navigation-cancel"), requestId: identifier }),
]);
export type AppNavigationHostMessage = z.infer<typeof appNavigationHostMessageSchema>;

// ── main → host ─────────────────────────────────────────────────────────────

export const appNavigationResultMessageSchema = z.strictObject({
  type: z.literal("app-navigation-result"),
  requestId: identifier,
  result: appNavigationResultSchema,
});
export type AppNavigationResultMessage = z.infer<typeof appNavigationResultMessageSchema>;

// ── main → renderer ─────────────────────────────────────────────────────────

export const appNavigationRendererMessageSchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("open"),
    requestId: identifier,
    generation: identifier,
    target: appNavigationTargetSchema,
  }),
  z.strictObject({ type: z.literal("cancel"), requestId: identifier, generation: identifier }),
]);
export type AppNavigationRendererMessage = z.infer<typeof appNavigationRendererMessageSchema>;

// ── renderer → main ─────────────────────────────────────────────────────────

export const appNavigationRendererIpcSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("register"), generation: identifier }),
  z.strictObject({ type: z.literal("unregister"), generation: identifier }),
  z.strictObject({
    type: z.literal("result"),
    generation: identifier,
    requestId: identifier,
    result: appNavigationResultSchema,
  }),
]);
export type AppNavigationRendererIpc = z.infer<typeof appNavigationRendererIpcSchema>;
