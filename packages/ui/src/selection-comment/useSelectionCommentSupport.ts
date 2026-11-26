// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: 上游走 agent 服务的 supportsConversationQuoteComment 查询；ACode 的能力面
// 是 v4 hello 的 capabilities（hostSupportsConversationQuoteComment），握手已在
// agentV4ConnectionHandshake 里共享，不新增第二条查询通道。
//
// 选区「批注」入口只对声明 conversationQuoteComment 的 Host 开放：旧 Host 会静默剥掉引用上的
// comment，用户看到批注而模型收不到。握手失败/旧 Host/远端未实现时一律按不支持隐藏。
import { useEffect, useState } from "react";
import { hostSupportsConversationQuoteComment } from "@acode/shared/acode-protocol-v4";
import { useWorkspaceServices } from "@/hooks/useWorkspaceServices.js";
import { logger } from "@/logger.js";
import { ensureAgentV4ConnectionHandshake } from "@/v4/agentV4ConnectionHandshake.js";

export function useSelectionCommentSupport(
  workspacePath: string,
  workspaceIdentity: string | undefined,
  enabled: boolean,
): boolean {
  const services = useWorkspaceServices(workspacePath, null, workspaceIdentity);
  const agentService = services.acodeAgentService;
  const [supported, setSupported] = useState(false);
  useEffect(() => {
    if (!enabled || !agentService) {
      setSupported(false);
      return;
    }
    let disposed = false;
    ensureAgentV4ConnectionHandshake(agentService).then(
      (hello) => {
        if (!disposed) setSupported(hostSupportsConversationQuoteComment(hello.capabilities));
      },
      (error: unknown) => {
        logger.warn("[selection-comment] 读取批注能力失败，隐藏批注入口", { error });
        if (!disposed) setSupported(false);
      },
    );
    return () => {
      disposed = true;
    };
  }, [agentService, enabled]);
  return enabled && supported;
}
