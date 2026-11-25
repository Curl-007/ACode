// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: 从 module.ts 拆出只读会话投影（400 行门）。
import { SessionControlError, type CliSessionControlDependencies } from "@acode/session-control/contracts";
import type { CliSessionControlOwner } from "./owner.js";
import { page, scopeKey, storedRef, storedSummary } from "./owner.js";

export function createCliSessionReads(
  host: CliSessionControlOwner,
): CliSessionControlDependencies["sessions"] {
  return {
    async resolveSession(ctx, sessionId) {
      host.assertOpen();
      host.owner(ctx.rootSession);
      if (host.roots.has(sessionId)) return host.ref(sessionId);
      const stored = await host.readStored(sessionId);
      return stored ? storedRef(stored) : undefined;
    },
    async listSessions(ctx, input, grant) {
      host.validateRead(ctx, grant);
      // 只读全库授权只放宽读取；否则只列本 owner 的已验证根。
      const items = ctx.readAnyLocalSession
        ? await host.listStored()
        : await Promise.all(
            [...host.roots.values()].filter((root) => root.verified).map(host.summary),
          );
      const query = input.query?.toLocaleLowerCase();
      const paged = page(
        items
          .filter((item) => !query || item.title.toLocaleLowerCase().includes(query))
          .sort(
            (a, b) =>
              (b.updatedAt ?? "").localeCompare(a.updatedAt ?? "") ||
              a.session.sessionId.localeCompare(b.session.sessionId),
          ),
        input.cursor,
        input.limit,
      );
      return {
        sessions: paged.items,
        ...(paged.nextCursor ? { nextCursor: paged.nextCursor } : {}),
      };
    },
    async readSession(ctx, input, grant) {
      host.validateRead(ctx, grant);
      const root =
        host.roots.has(input.session.sessionId) || !ctx.readAnyLocalSession
          ? host.owner(input.session)
          : undefined;
      const stored = await host.readStored(input.session.sessionId);
      if (!root && (!stored || scopeKey(storedRef(stored)) !== scopeKey(input.session)))
        throw new SessionControlError("forbidden", "Session is not in the local session store");
      if (input.view === "summary")
        return { view: "summary", summary: root ? await host.summary(root) : storedSummary(stored!) };
      const visible = stored ? await host.readVisibleMessages(stored) : [];
      const paged = page(visible, input.cursor, input.limit);
      return {
        view: "messages",
        session: input.session,
        messages: paged.items.map((message) => ({
          id: String(message.info.id),
          role: message.info.role,
          text: message.parts
            .filter((part) => part.type === "text")
            .map((part) => part.text)
            .join("\n"),
        })),
        ...(paged.nextCursor ? { nextCursor: paged.nextCursor } : {}),
      };
    },
  };
}
