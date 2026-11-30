import { z } from "zod";
import { acodeWorkspaceRefSchema } from "../acode-session-types.js";

// MCP App 资源读取的 v4 面（上游 v4 plugin-ui，B5-b 宿主面）。
//
// 宿主（Window Host）为插件卡片取 `ui://` 资源的 HTML：只读、会话级、限本会话已配置的
// MCP server。归属与 mimeType 白名单在 CLI 侧校验（`isMcpAppsUiReadResourceMimeAllowed`），
// 单次结果总大小上限同 shared 常量。base64 只在资源是二进制时出现（MCP Apps 资源必须返回 HTML 文本）。

const nonEmptyString = z.string().trim().min(1);

export const v4McpReadResourceParamsSchema = z
  .object({
    workspace: acodeWorkspaceRefSchema,
    sessionId: nonEmptyString,
    /** namespaced server 名（`plugin:<name>:<server>` 或配置名）；必须是本会话已配置的 server。 */
    serverName: nonEmptyString,
    uri: nonEmptyString,
  })
  .strict();
export type V4McpReadResourceParams = z.infer<typeof v4McpReadResourceParamsSchema>;

export const v4McpReadResourceContentSchema = z
  .object({
    uri: nonEmptyString,
    mimeType: nonEmptyString.optional(),
    /** 文本内容（HTML 资源走这一项）。 */
    text: z.string().optional(),
    /** base64；与 text 二选一。 */
    blob: nonEmptyString.optional(),
  })
  .strict();
export type V4McpReadResourceContent = z.infer<typeof v4McpReadResourceContentSchema>;

export const v4McpReadResourceResultSchema = z
  .object({
    contents: z.array(v4McpReadResourceContentSchema),
  })
  .strict();
export type V4McpReadResourceResult = z.infer<typeof v4McpReadResourceResultSchema>;
