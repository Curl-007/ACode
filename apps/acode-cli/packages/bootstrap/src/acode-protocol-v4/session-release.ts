// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename; v4 method namespace; busy 判定复用 B2 的 readSessionBusyState。
// Spec: apps/acode-cli/specs/managed-worktree-port.md §3.
// 受管 worktree 卸载前的驻留会话释放：目录内会话全部去激活；任一 busy → 整批不释放，
// 返回 busy 清单由 Host removal gate 裁决。与「彻底删除会话数据」共用同一 busy 判定。
import { isAbsolute, relative, resolve } from "node:path";
import { v4SessionReleaseUnderDirectoryParamsSchema } from "@acode/shared/acode-protocol-v4";
import { parseParams, type ACodeProtocolAgentServerContext } from "./server-types.js";
import { deactivateSessionRecord, readSessionBusyState } from "./session-residency.js";

export async function releaseSessionsUnderDirectory(
  context: ACodeProtocolAgentServerContext,
  rawParams: unknown,
) {
  const params = parseParams(v4SessionReleaseUnderDirectoryParamsSchema, rawParams);
  const sessionIds = [...context.sessions]
    .filter(([, record]) => isPathWithin(params.directory, record.workspace.workspacePath))
    .map(([sessionId]) => sessionId);
  const busy = sessionIds.filter(
    (sessionId) => readSessionBusyState(context, sessionId) === "busy",
  );
  if (busy.length > 0) return { released: [], busy };
  for (const sessionId of sessionIds) await deactivateSessionRecord(context, sessionId);
  return { released: sessionIds, busy: [] };
}

function isPathWithin(parent: string, candidate: string): boolean {
  const rel = relative(resolve(parent), resolve(candidate));
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}