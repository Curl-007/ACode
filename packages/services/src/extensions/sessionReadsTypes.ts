// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；B1-d 会话读连接（§17.5）拆出的共享类型与纯函数。
import {
  TopicWireFrameAssembler,
  conversationTopic,
  conversationTopicFrameSchema,
  type ConversationSnapshot,
  type ConversationTopicFrame,
} from "@acode/shared/acode-protocol-v4";
import { isExtensionError, type ExtensionError, type SessionRowsEvent } from "@acode/shared/extension-host";
import type { IACodeAgentService } from "#src/acode-agent/acodeAgent.js";

// 会话读连接（docs/plugins/extension-host.md §17.5，P3b）：插件是与手机同级的客户端，读走自己的连接。
// 类型与纯函数在这里，连接作用域在 sessionReads.ts，按会话共享的镜像在 sessionReadsMirror.ts。

/** 解析后的会话目标（facade readSession 的 summary 归一）。 */
export interface SessionReadTarget {
  workspacePath: string;
  workspaceIdentity?: string;
  sessionId: string;
}

export type SessionReadRegistrationKind = "rows" | "conversation" | "interactions";

export interface SessionReadRegistration {
  pluginId: string;
  sessionId: string;
  kind: SessionReadRegistrationKind;
  /** 一次性读取的登记：换代或断开时以 cancelled 结束（订阅由 RPC 服务端一起释放，不需要）。 */
  oneShot?: boolean;
  listener: (event: never) => void;
  fail: (error: ExtensionError) => void;
  mirror: SessionReadMirror | null;
  disposed: boolean;
}

/**
 * 按会话共享的镜像。ACode 差异：v4 没有 per-session lifecycle topic，故没有 `detached` 相位——
 * 会话停止时由订阅失败收敛到 unavailable，重启由 runtime restart 重订。
 */
export interface SessionReadMirror {
  key: string;
  target: SessionReadTarget;
  topic: string;
  assembler: TopicWireFrameAssembler<ConversationTopicFrame>;
  registrations: Set<SessionReadRegistration>;
  /** 每次（重新）订阅加一：迟到的 ACK 与失败按它判断是否过期。 */
  attempt: number;
  phase: "subscribing" | "live" | "resyncing" | "closed";
  subscriptionId: string | null;
  snapshot: ConversationSnapshot | null;
  rowBytes: Map<number, number>;
  totalBytes: number;
  /** 最近一次推给会话状态订阅者的 logEpoch/revision/phase。 */
  stateKey: string | null;
  /** 最近一次推给交互订阅者的权限模式与交互（不含修订号：流式期间修订号一直变，内容没变不推）。 */
  interactionsKey: string | null;
}

/** 一条读连接需要的最小 agent 面：连接作用域已经就绪，只做订阅与查询。 */
export type SessionReadConnectionPort = {
  gen: number;
  ready: Promise<void>;
  service: Pick<
    IACodeAgentService,
    | "subscribeConversationV4"
    | "resyncConversationV4"
    | "unsubscribeConversationV4"
    | "conversationRowsRangeV4"
  >;
};

export const jsonBytes = (value: unknown): number => Buffer.byteLength(JSON.stringify(value));

export const workspaceKeyOf = (target: {
  workspacePath: string;
  workspaceIdentity?: string;
}): string => target.workspaceIdentity?.trim() || target.workspacePath;

export const mirrorKeyOf = (target: SessionReadTarget): string =>
  `${workspaceKeyOf(target)}\0${target.sessionId}`;

export const describe = (error: unknown): string =>
  isExtensionError(error)
    ? error.code
    : (((error as { code?: unknown } | null)?.code as string | undefined) ??
      (error instanceof Error ? error.name : typeof error));

export const resetEvent = (snapshot: ConversationSnapshot): SessionRowsEvent => ({
  kind: "reset",
  logEpoch: snapshot.logEpoch,
  revision: snapshot.revision,
  rows: snapshot.rows.window,
});

export const newMirror = (target: SessionReadTarget): SessionReadMirror => ({
  key: mirrorKeyOf(target),
  target,
  topic: conversationTopic(target.sessionId),
  assembler: new TopicWireFrameAssembler(conversationTopicFrameSchema),
  registrations: new Set(),
  attempt: 0,
  phase: "subscribing",
  subscriptionId: null,
  snapshot: null,
  rowBytes: new Map(),
  totalBytes: 0,
  stateKey: null,
  interactionsKey: null,
});
