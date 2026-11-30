// MCP App 卡片取 `ui://` 资源 HTML 的 v4 handler（上游 v4 plugin-ui，spec: docs/upstream-v4-feature-parity-2026-11-23.md §9.1）。
//
// 只读、会话级：server 必须是本会话已配置的 MCP server（配置来自 createConfig 与启动插件），
// uri 必须是 `ui://`；mimeType 与单次总大小按 shared 常量校验（页面只有 HTML 一种形态）。
// 资源不存在时回空表——宿主据此显示「资源不可用」，不伪造内容。
import { createConfig } from "@acode/adapters/config";
import type { Logger, McpPort } from "@acode/contracts";
import {
  MCP_APPS_UI_RESOURCE_SCHEME,
  isMcpAppsUiReadResourceMimeAllowed,
} from "@acode/shared/mcp-apps";
import {
  v4McpReadResourceParamsSchema,
  v4McpReadResourceResultSchema,
  type V4McpReadResourceResult,
} from "@acode/shared/acode-protocol-v4";
import { parseParams, type ACodeProtocolAgentServerContext } from "./server-types.js";

const MCP_READ_RESOURCE_TIMEOUT_MS = 30_000;

const noopLogger: Logger = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
  child: () => noopLogger,
};

/**
 * 资源 HTML 读取。server 名必须是会话已配置的 server（namespaced 插件 server 与普通 server 同一判据）：
 * 任意 server 名探测由这里挡住，不把 uri 交给未配置的连接。
 */
export async function readMcpResourceForApp(
  context: ACodeProtocolAgentServerContext,
  rawParams: unknown,
): Promise<V4McpReadResourceResult> {
  const params = parseParams(v4McpReadResourceParamsSchema, rawParams);
  if (!params.uri.startsWith(MCP_APPS_UI_RESOURCE_SCHEME)) {
    throw new Error(`MCP App resource uri must use ${MCP_APPS_UI_RESOURCE_SCHEME}`);
  }
  const mcpPort = context.deps.mcpPort;
  if (!mcpPort || !mcpPort.readResource) return { contents: [] };
  const configResult = createConfig({
    env: context.deps.env,
    workingDirectory: params.workspace.workspacePath,
  });
  if (!Object.hasOwn(configResult.config.mcp.servers, params.serverName)) {
    throw new Error(`MCP server is not configured: ${params.serverName}`);
  }
  const read = await readWithPort(mcpPort, params.serverName, params.uri, context.logger);
  if (!read) return { contents: [] };
  const mimeType = read.mimeType ?? "";
  if (!mimeType || !isMcpAppsUiReadResourceMimeAllowed(mimeType)) {
    throw new Error(`MCP App resource mimeType is not allowed: ${mimeType || "(missing)"}`);
  }
  return v4McpReadResourceResultSchema.parse({
    contents: [
      {
        uri: read.uri,
        ...(read.mimeType ? { mimeType: read.mimeType } : {}),
        ...(read.text !== undefined ? { text: read.text } : {}),
        ...(read.base64 !== undefined ? { blob: read.base64 } : {}),
      },
    ],
  });
}

async function readWithPort(
  mcpPort: McpPort,
  serverName: string,
  uri: string,
  logger: Logger | undefined,
): Promise<{ uri: string; mimeType?: string; text?: string; base64?: string } | undefined> {
  try {
    return await mcpPort.readResource!(serverName, uri, { timeoutMs: MCP_READ_RESOURCE_TIMEOUT_MS });
  } catch (error) {
    // 资源读取失败是插件侧事实（资源不存在、server 断开）：回空表让宿主显示不可用。
    (logger ?? noopLogger).warn("MCP App resource read failed", {
      error: error instanceof Error ? error.message : String(error),
      event: "mcp_app.resource.read.failed",
      mcpServerName: serverName,
      uri,
    });
    return undefined;
  }
}
