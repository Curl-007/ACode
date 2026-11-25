// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；B1-d 把会话能力从能力表主文件拆出，避免主文件超过
// 400 行门禁（能力表仍是唯一定义，主文件 spread 本文件）。
import { z } from "zod";
import {
  appCreateSessionInputSchema,
  appForkSessionInputSchema,
  appInterruptSessionInputSchema,
  appListProjectsInputSchema,
  appListSessionsInputSchema,
  appListSessionsResultSchema,
  appOpenSessionInputSchema,
  appProjectRefSchema,
  appReadSessionInputSchema,
  appRenameSessionInputSchema,
  appSendToSessionInputSchema,
  appSetSessionArchivedInputSchema,
  appSetSessionPinnedInputSchema,
  appWaitSessionsInputSchema,
  createSessionResultSchema,
  forkSessionResultSchema,
  listProjectsResultSchema,
  mutationResultSchema,
  openSessionResultSchema,
  readSessionResultSchema,
  sendToSessionResultSchema,
  waitSessionsResultSchema,
} from "@acode/session-control/contracts";
import {
  sessionConversationEventSchema,
  sessionListEventSchema,
  sessionReadRowsInputSchema,
  sessionReadRowsResultSchema,
  sessionRowsEventSchema,
  sessionTargetInputSchema,
} from "./sessions.js";
import {
  sessionInteractionsEventSchema,
  sessionResolveInteractionInputSchema,
  sessionResolveInteractionResultSchema,
  sessionSetPermissionModeInputSchema,
  sessionSetPermissionModeResultSchema,
} from "./interactions.js";

// 会话能力（docs/plugins/extension-host.md §17）：四个读、读连接、三个订阅、两个交互动作与
// 八个写。入参与返回直接用 session-control 的端口 schema，与模型的会话控制工具同一份定义。

export const EXTENSION_SESSION_CAPABILITIES = {
  "sessions.listProjects": {
    kind: "call",
    input: appListProjectsInputSchema,
    output: listProjectsResultSchema,
    backend: "service",
    grant: "sessions.read",
    protocol: "sessions",
  },
  "sessions.listSessions": {
    kind: "call",
    input: appListSessionsInputSchema,
    output: appListSessionsResultSchema,
    backend: "service",
    grant: "sessions.read",
    protocol: "sessions",
  },
  "sessions.readSession": {
    kind: "call",
    input: appReadSessionInputSchema,
    output: readSessionResultSchema,
    backend: "service",
    grant: "sessions.read",
    protocol: "sessions",
  },
  "sessions.waitSessions": {
    kind: "call",
    input: appWaitSessionsInputSchema,
    output: waitSessionsResultSchema,
    backend: "service",
    grant: "sessions.read",
    protocol: "sessions",
  },
  // 会话读连接：完整行取自 v4 rows/range，会话目标经 facade 解析（与 readSession 同一份授权）。
  "sessions.readRows": {
    kind: "call",
    input: sessionReadRowsInputSchema,
    output: sessionReadRowsResultSchema,
    backend: "service",
    grant: "sessions.read",
    protocol: "rows",
  },
  // 列表泵：Window Host 控制器的投影（与侧栏、手机同一份）。第一个事件是 snapshot，之后是 delta。
  "sessions.onDidChangeList": {
    kind: "subscribe",
    input: z.undefined(),
    output: sessionListEventSchema,
    backend: "pump",
    grant: "sessions.read",
    protocol: "sessions",
  },
  // 会话镜像（按会话在插件之间共享）：只推修订号与阶段。
  "sessions.onDidChangeConversation": {
    kind: "subscribe",
    input: sessionTargetInputSchema,
    output: sessionConversationEventSchema,
    backend: "pump",
    grant: "sessions.read",
    protocol: "sessions",
  },
  // 会话镜像推 apply 之后的整行：先 reset，之后 rows；事件过大时 stale。
  "sessions.onDidChangeRows": {
    kind: "subscribe",
    input: sessionTargetInputSchema,
    output: sessionRowsEventSchema,
    backend: "pump",
    grant: "sessions.read",
    protocol: "rows",
  },
  // 回答审批、提问与切换权限模式：只对插件项目里的会话，档位 sessions.write；
  // 完全访问（yolo 与「允许并切到完全访问」）另外要 sessions.fullAccess，由后端按入参检查。
  "sessions.onDidChangeInteractions": {
    kind: "subscribe",
    input: sessionTargetInputSchema,
    output: sessionInteractionsEventSchema,
    backend: "pump",
    grant: "sessions.write",
    protocol: "rows",
  },
  "sessions.resolveInteraction": {
    kind: "call",
    input: sessionResolveInteractionInputSchema,
    output: sessionResolveInteractionResultSchema,
    backend: "service",
    grant: "sessions.write",
    protocol: "rows",
    requestIdentity: true,
  },
  "sessions.setPermissionMode": {
    kind: "call",
    input: sessionSetPermissionModeInputSchema,
    output: sessionSetPermissionModeResultSchema,
    backend: "service",
    grant: "sessions.write",
    protocol: "rows",
    requestIdentity: true,
  },
  // ── 会话 facade 的八个写：插件以客户端类调用方调用，入参与返回直接用 session-control 的
  // 端口 schema。网关注入来源 {kind:"extension", pluginId}；写范围与模型工具一致。每次调用写一行审计。
  // 不带 project 时放进插件项目：由端口 schema 派生，只把 project 改成可选。
  "sessions.createSession": {
    kind: "call",
    input: appCreateSessionInputSchema.extend({
      project: appProjectRefSchema
        .optional()
        .describe("A project from listProjects, replayed exactly as returned. Omit it to use the plugin project."),
    }),
    output: createSessionResultSchema,
    backend: "service",
    grant: "sessions.write",
    protocol: "sessions",
    requestIdentity: true,
  },
  "sessions.forkSession": {
    kind: "call",
    input: appForkSessionInputSchema,
    output: forkSessionResultSchema,
    backend: "service",
    grant: "sessions.write",
    protocol: "sessions",
    requestIdentity: true,
  },
  "sessions.sendToSession": {
    kind: "call",
    input: appSendToSessionInputSchema,
    output: sendToSessionResultSchema,
    backend: "service",
    grant: "sessions.write",
    protocol: "sessions",
    requestIdentity: true,
  },
  "sessions.interruptSession": {
    kind: "call",
    input: appInterruptSessionInputSchema,
    output: mutationResultSchema,
    backend: "service",
    grant: "sessions.write",
    protocol: "sessions",
    requestIdentity: true,
  },
  "sessions.renameSession": {
    kind: "call",
    input: appRenameSessionInputSchema,
    output: mutationResultSchema,
    backend: "service",
    grant: "sessions.write",
    protocol: "sessions",
    requestIdentity: true,
  },
  // 在窗口里打开会话（例如带用户去确认审批）；没有 requestId。
  "sessions.openSession": {
    kind: "call",
    input: appOpenSessionInputSchema,
    output: openSessionResultSchema,
    backend: "service",
    grant: "sessions.write",
    protocol: "sessions",
  },
  "sessions.setSessionArchived": {
    kind: "call",
    input: appSetSessionArchivedInputSchema,
    output: mutationResultSchema,
    backend: "service",
    grant: "sessions.write",
    protocol: "sessions",
    requestIdentity: true,
  },
  "sessions.setSessionPinned": {
    kind: "call",
    input: appSetSessionPinnedInputSchema,
    output: mutationResultSchema,
    backend: "service",
    grant: "sessions.write",
    protocol: "sessions",
    requestIdentity: true,
  },
} as const;
