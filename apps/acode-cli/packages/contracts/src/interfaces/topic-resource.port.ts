// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；B4 话题资源端口（Host 唯一解析，CLI 不自行找凭据）。
import type { ChannelReplyRequest, ChannelReplyResult } from "@acode/shared";

/** 话题历史附件与频道回复的 Host 端口；只读当前任务已接纳的话题快照。 */
export interface TopicResourcePort {
  /** 同一可信 Host 渠道的显式发送能力；缺省不允许 CLI 自行寻找其他机器人凭据。 */
  reply?(
    request: ChannelReplyRequest,
    context: { signal: AbortSignal; trace?: unknown },
  ): Promise<ChannelReplyResult>;
  read(
    request: {
      taskId: string;
      inputId: string;
      authorizationId: string;
      messageId: string;
      resourceIndex: number;
    },
    context: { signal: AbortSignal; trace?: unknown },
  ): Promise<{ ref: string; fileName: string; mime: string; bytes: number }>;
}
