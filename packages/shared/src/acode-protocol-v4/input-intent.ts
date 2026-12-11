// Modified by ACode: ported from zai-org/ZCode v4.0.0 with local modifications.
// CLI admission 后的自包含输入事实。
// queue / guide / runtime / transcript 只能携带同一个 intent，不允许各层重建字段。
import { z } from "zod";
import { timestampSchema } from "./core.js";
import { attachmentRefSchema } from "./attachment-ref.js";
import { modelSelectionSchema } from "../model-selection.js";
import { conversationQuotesSchema } from "../conversationSelection.js";
import { submissionModeSchema } from "./submission.js";
import { conversationInputSourceSchema } from "./conversation-input-source.js";
import { botGroupInputSourceSchema } from "../bot-group-source.js";

export const conversationInputDeliverySchema = z
  .object({
    requested: z.enum(["auto", "startNow", "queue", "guide"]),
    admitted: z.enum(["startNow", "queue", "guide"]),
    fallbackReasonCode: z.string().optional(),
  })
  .strict();

export const conversationInputOrderSchema = z
  .object({
    admissionSeq: z.number().int().nonnegative(),
    queuePosition: z.number().int().nonnegative().optional(),
  })
  .strict();

export const conversationInputSteerSchema = z
  .object({
    state: z.enum(["notRequested", "submitting", "steering", "guided", "fellBack"]),
    reasonCode: z.string().optional(),
  })
  .strict();

export const conversationInputDispatchSchema = z
  .object({
    state: z.enum(["admitted", "queued", "reserved", "promoting", "drained"]),
    reservationId: z.string().optional(),
  })
  .strict();

export const conversationInputIntentSchema = z
  .object({
    // 结构化对话引用（specs/conversation-quote-context.md）：admission 固定，贯穿冷热两路。
    conversationQuotes: conversationQuotesSchema.optional(),
    sourceCommandId: z.string().min(1),
    queueItemId: z.string().min(1),
    clientId: z.string().min(1),
    // Host 可信注入的输入来源；随 intent 贯穿冷热两路（queueItemSchema 由本 schema extend，
    // 队列提升自动保留）。消费方仅 CLI ambient 设计模式声明，见 browser-design-mode-port.md §3.6。
    inputOrigin: z.enum(["desktop", "mobile"]).optional(),
    source: conversationInputSourceSchema.optional(),
    // 群聊/话题来源（B4）：只由可信 Host 注入，随 intent 贯穿冷热两路。
    // channel-reply 与 ReadTopicResource 从这里解析可信目标；模型不能设置。
    // schema 在叶子模块（bot-group-source.ts），避免 bots.ts ↔ 本文件成环。
    botGroupSource: botGroupInputSourceSchema.optional(),
    // compact 是可排队的维护意图；消费时走 compact lifecycle，不投影为 user row。
    kind: z.enum(["sendText", "sendGoalCommand", "compact"]),
    text: z.string(),
    attachments: z.array(attachmentRefSchema).default([]),
    // optional 只服务旧 snapshot hydration；新 admission 必须填入完整 Submission。
    modelSelection: modelSelectionSchema.optional(),
    mode: submissionModeSchema.optional(),
    planEnabled: z.boolean().optional(),
    delivery: conversationInputDeliverySchema,
    order: conversationInputOrderSchema,
    steer: conversationInputSteerSchema,
    dispatch: conversationInputDispatchSchema,
    admittedAt: timestampSchema,
    provenance: z
      .object({
        sourceCommandId: z.string().min(1),
        queueItemId: z.string().min(1).optional(),
        clientId: z.string().min(1).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

export type ConversationInputIntent = z.infer<typeof conversationInputIntentSchema>;
