// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: 品牌替换 @acode/session-control；补齐 core 侧 AppSessionControlBinding
// 类型（bootstrap 装配面已有同形结构，此处不复用 bootstrap 实现，避免 core 反向依赖）。
import type {
  AppSessionControl,
  AppSessionTrustedContext,
  CliSessionControl,
  CliTrustedContext,
} from "@acode/session-control/contracts";
import type { SessionTaskType } from "@acode/contracts";

export function sessionControlForRuntime(
  binding: SessionControlBinding | undefined,
  taskType: SessionTaskType | undefined,
  sessionId: string,
): SessionControlBinding | undefined {
  // taskType 的子会话种类并不都使用 runtimeScope=subagent，必须从同一入口收口注册与执行。
  if (
    taskType !== undefined &&
    taskType !== "interactive" &&
    taskType !== "fork" &&
    taskType !== "workflow_parent"
  )
    return undefined;
  if (binding?.context().rootSession.sessionId !== sessionId) return undefined;
  return binding;
}

/**
 * App 会话控制的启动装配绑定（App binding 由 bootstrap 构造，core 只消费）。
 * 模型工具只构造会话类调用方（有根会话）；客户端类调用方只由 App Host 构造。
 */
export interface AppSessionControlBinding {
  kind: "app";
  control: AppSessionControl;
  context(): AppSessionTrustedContext;
}

/** 启动装配绑定来源与权限；工具 JSON 不能选择 surface 或重建调用者。 */
export type SessionControlBinding =
  | { kind: "cli"; control: CliSessionControl; context(): CliTrustedContext }
  | AppSessionControlBinding;
