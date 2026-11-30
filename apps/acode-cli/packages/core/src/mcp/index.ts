/* eslint-disable max-lines -- 存量基线豁免:该文件先于 CLI lint 门禁建立即超限(根 lint 的 ignorePatterns 排除 apps/acode-cli,turbo lint 因此从未变绿)。头注豁免以恢复门禁信号;拆分重构超出本批范围。 */
// MCP tool bridge - projects MCP descriptors into core tool entries

import {
  modelMessageContentToText,
  ACODE_MCP_ERROR_PRESENTATION_MESSAGE_ONLY,
  ACODE_MCP_ERROR_PRESENTATION_META_KEY,
  type JsonSchema,
  type McpPort,
  type McpToolCallResult,
  type McpToolDescriptor,
  type ModelMessageContent,
  type ModelMessageContentBlock,
  type ModelToolSideEffectScope,
  type PermissionCapabilityGroup,
  type RiskLevel,
} from "@acode/contracts";
import { ACODE_CUA_OFFICIAL_MCP_NAMESPACE_NAME as ACODE_CUA_OFFICIAL_MCP_SERVER_NAME } from "@acode/shared";
import { OFFICIAL_CUA_FRAME_MODEL_CONTENT_PROTECTION } from "@acode/acode-cua/frame-contract";
import type { ToolRegistry } from "../tool/registry.js";
import type { ToolEntry } from "../tool/types.js";
import { createToolRuleNameSet } from "../tool/tool-visibility.js";
import {
  auditMcpToolCall,
  deriveMcpToolIsWrite,
  warnUncoveredMcpWriteTools,
  type McpFirstPartyBasis,
} from "./call-audit.js";
import {
  asDataUrl,
  base64PayloadFromMcpImageData,
  normalizeMcpToolResultForModel,
} from "./image-normalization.js";
import { toMcpToolName, toModelVisibleMcpNamePart } from "./name.js";
import { createMcpProgressEvent } from "./tool-progress.js";

export { toMcpToolName } from "./name.js";

export {
  HOST_NODE_REPL_IMAGE_MAX_DIMENSION,
  MCP_IMAGE_INLINE_BASE64_BYTES,
  MCP_IMAGE_INLINE_RAW_BYTES,
} from "./image-normalization.js";

// 第一方写审计（specs/mcp-lifecycle-ttl-approval.md R3）：sink 注册点与推导纯函数
// 再导出，装配层（bootstrap）从 core 公开入口接线，不深入实现路径。
export {
  deriveMcpToolIsWrite,
  registerMcpCallAuditSink,
  setMcpCallAuditSink,
  type McpCallAuditEvent,
  type McpCallAuditSink,
  type McpToolCallAuditEntry,
  type McpUncoveredWriteToolsEntry,
} from "./call-audit.js";

const MCP_TOOL_TIMEOUT_MS = 30_000;
const OFFICIAL_CUA_PERMISSION_CAPABILITY_GROUP = "official_cua" satisfies PermissionCapabilityGroup;
const CUA_USER_TITLE_SCHEMA = {
  type: "string",
  minLength: 1,
  maxLength: 120,
  description:
    "Required short user-facing title in the user's language that describes why the app interface is being read without implementation terms such as CUA, MCP, or get_app_state",
} satisfies JsonSchema;
const ACODE_CUA_CANONICAL_MODEL_PREFIX = "mcp__computer-use__";
const ACODE_CUA_PROVIDER_SPELLING_ALIAS_PREFIX = "mcp__computer_use__";

export interface RegisterMcpToolsOptions {
  allowedTools?: readonly string[];
  disallowedTools?: readonly string[];
  /**
   * 注册上下文的会话身份：透传进「未覆盖写工具」告警条目，使其与 tool-call 审计
   * 一样能按 sessionId 路由到对应 App 的落盘 sink（call-audit 的 sessionAuditSinks）。
   * 缺席时告警回落进程级缺省 sink（stderr 兜底），不丢记录。
   */
  sessionId?: string;
  /**
   * 由 runtime 使用不可伪造的 product authority 凭据验明的官方 CUA server。
   * 名称本身不构成信任；省略时 fail-closed，所有 MCP 都按普通工具处理，
   * 不投影官方 CUA 规范名，也不挂载 provider 拼写别名。
   */
  officialCuaServerNames?: ReadonlySet<string>;
  /**
   * namespaced server 名（`plugin:<name>:<server>`）→ 插件稳定 id，来自会话冻结的
   * PluginReferenceCatalog。只用于 display.ui 的归属投影；缺失时该 server 的工具不投影 UI。
   */
  pluginIdByServerName?: ReadonlyMap<string, string>;
}

export function registerMcpTools(
  registry: ToolRegistry,
  mcpPort: McpPort,
  descriptors: readonly McpToolDescriptor[],
  options: RegisterMcpToolsOptions = {},
): string[] {
  const allowed = options.allowedTools ? new Set(options.allowedTools) : undefined;
  const disallowed = createToolRuleNameSet(options.disallowedTools);
  const registered: string[] = [];
  // R3「未覆盖写工具」告警面：第一方 server 的写工具被 allowedTools 显式放行 =
  // 默认审批门（needsApproval 恒真）被持久 allow 规则关掉。按 server 聚合，
  // 每次注册派发一次（runtime 保证一个 runtime 只注册一次，见
  // specs/runtime-mcp-lifecycle.md）。
  const uncoveredWriteTools = new Map<string, string[]>();

  for (const descriptor of descriptors) {
    const officialCuaAuthorityVerified =
      options.officialCuaServerNames?.has(descriptor.serverName) === true;
    const descriptorName = toMcpToolName(descriptor);
    const name = toRegisteredMcpToolName(descriptor, officialCuaAuthorityVerified);
    // 官方 CUA 投影模型主名后，如果只按新名检查规则，升级前保存的 namespaced
    // denylist 会静默失效并放行。新旧名称任一命中 deny 即拒绝，任一命中 allow 即接受。
    if (allowed && !allowed.has(name) && !allowed.has(descriptorName)) continue;
    if (disallowed?.has(name) || disallowed?.has(descriptorName)) continue;
    const firstPartyBasis = resolveMcpFirstPartyBasis(descriptor, officialCuaAuthorityVerified);
    if (firstPartyBasis && deriveMcpToolIsWrite(descriptor.annotations)) {
      // 走到这里且 allowed 存在 ⇒ 该工具被 allow 规则覆盖（上面的 continue 已过滤
      // 未列入的）；allowed 缺席 ⇒ 默认审批门仍然生效，无需告警。
      if (allowed) {
        const tools = uncoveredWriteTools.get(descriptor.serverName) ?? [];
        tools.push(descriptor.toolName);
        uncoveredWriteTools.set(descriptor.serverName, tools);
      }
    }
    registry.register(
      createMcpToolEntry(name, descriptor, mcpPort, officialCuaAuthorityVerified, firstPartyBasis, {
        pluginId: options.pluginIdByServerName?.get(descriptor.serverName),
      }),
    );
    registered.push(name);
  }

  for (const [serverName, toolNames] of uncoveredWriteTools) {
    warnUncoveredMcpWriteTools({
      kind: "uncovered-write-tools",
      serverName,
      toolNames: [...new Set(toolNames)],
      ...(options.sessionId ? { sessionId: options.sessionId } : {}),
    });
  }

  return registered;
}

/**
 * 内置/第一方 server 判定（spec R3）：官方 http server（宿主 origin 校验置位
 * descriptor.official）、宿主内置 node_repl、经不可伪造 authority 验明的官方 CUA。
 * 名称本身不构成第一方证据——第三方 server 起名 node_repl 也会命中内置判定，但
 * 该命名空间由宿主装配占用（与既有 isHostNodeReplExecution 判定同一口径）。
 */
function resolveMcpFirstPartyBasis(
  descriptor: Pick<McpToolDescriptor, "official" | "serverName">,
  officialCuaAuthorityVerified: boolean,
): McpFirstPartyBasis | undefined {
  if (officialCuaAuthorityVerified) return "official-cua";
  if (descriptor.serverName === "node_repl") return "builtin-node-repl";
  if (descriptor.official === true) return "official-http";
  return undefined;
}

function toRegisteredMcpToolName(
  descriptor: McpToolDescriptor,
  officialCuaAuthorityVerified: boolean,
): string {
  if (
    officialCuaAuthorityVerified &&
    descriptor.serverName === ACODE_CUA_OFFICIAL_MCP_SERVER_NAME
  ) {
    // adapter 会把官方插件 serverName 命名空间化，descriptor.name 因而是
    // mcp__plugin_acode-cua_computer-use__*；直接沿用它会让 provider 约定的 computer-use
    // 工具永远不存在。可信门成立后仅投影模型可见名称，handler 仍用 descriptor 的原路由。
    return `${ACODE_CUA_CANONICAL_MODEL_PREFIX}${toModelVisibleMcpNamePart(descriptor.toolName)}`;
  }
  return toMcpToolName(descriptor);
}

function createMcpToolEntry(
  name: string,
  descriptor: McpToolDescriptor,
  mcpPort: McpPort,
  officialCuaAuthorityVerified: boolean,
  firstPartyBasis?: McpFirstPartyBasis,
  presentation: { pluginId?: string } = {},
): ToolEntry {
  const readOnly = descriptor.annotations?.readOnlyHint === true;
  const destructive = descriptor.annotations?.destructiveHint === true;
  // MCP App：visibility 不含 "model" 的工具只供插件页面回调（页面 tools/call），仍进 registry
  // 以复用元数据与 handler，但不进 provider 工具表（registry.toContracts 已过滤 providerVisible=false）。
  const providerVisible =
    descriptor.ui === undefined ||
    (descriptor.ui.visibility ?? ["model", "app"]).includes("model");
  // R3 审计口径的 is_write（fail-closed：hint 缺席按写对待）；与上面的权限投影
  // （readOnly/riskLevel）同源于 annotations，但各自推导、互不覆写。
  const isWrite = deriveMcpToolIsWrite(descriptor.annotations);
  const isHostNodeReplExecution =
    descriptor.serverName === "node_repl" && descriptor.toolName === "js";
  const isCuaAppObservation = isACodeCuaGetAppState(descriptor);
  // 宿主 node_repl 的 js 能执行本机 Node 代码，不能沿用普通未知 MCP 的 medium/network
  // 默认值；否则权限 UI 会把文件/进程级能力错误描述成普通网络调用。
  const sideEffectScope: ModelToolSideEffectScope = isHostNodeReplExecution ? "system" : "network";
  const riskLevel: RiskLevel = isHostNodeReplExecution
    ? "high"
    : destructive
      ? "high"
      : readOnly
        ? "low"
        : "medium";
  const needsApproval = true;
  const timeoutMs = descriptor.timeoutMs ?? MCP_TOOL_TIMEOUT_MS;
  const resultBudget = officialCuaAuthorityVerified
    ? {
        // 图片 block 的 base64 不计入模型文本预算，但树文本仍可能超过普通 MCP 的
        // 50 KiB。这里给官方 CUA 足够的有界文本空间，避免通用截断把结构化
        // image/image_ref 退化成纯字符串或改变相邻顺序。
        maxInlineBytes: 256 * 1024,
        maxModelBytes: 256 * 1024,
        strategy: "truncate" as const,
        preview: { direction: "head" as const },
      }
    : isHostNodeReplExecution
      ? {
          maxInlineBytes: 1_000_000,
          maxModelBytes: 64 * 1024,
          strategy: "artifact" as const,
          preview: { direction: "tail" as const, maxBytes: 64 * 1024 },
          artifact: { enabled: true, retention: "session" as const },
        }
      : {
          maxInlineBytes: 100_000,
          maxModelBytes: 50_000,
          strategy: "truncate" as const,
          preview: { direction: "head" as const },
        };

  return {

    // 因精确查找直接返回 Tool not found。只在不可伪造的官方 authority 门成立且内部
    // serverName 仍是官方 namespaced 名时挂单向别名；provider 继续只看规范名称。
    aliases: officialCuaProviderSpellingAliases(name, descriptor, officialCuaAuthorityVerified),
    capability: `MCP tool exposed by ${descriptor.serverName}: ${descriptor.toolName}`,
    // 项目级 CUA 授权只能复用不可伪造的 official authority gate。
    // server/tool 名可以被第三方仿冒，因此绝不能用名称 wildcard 表达这一权限。
    ...(officialCuaAuthorityVerified
      ? {
          permissionCapabilityGroup: OFFICIAL_CUA_PERMISSION_CAPABILITY_GROUP,
          // 最终栅格和紧随其后的 image_ref 共同定义模型唯一可用的像素坐标系。
          // modelContentProtection 是唯一 Host authority；通用 resultBudget / hook
          // 投影据此不能截断、丢弃或重排这组块，避免并行 boolean 漂移。
          modelContentProtection: OFFICIAL_CUA_FRAME_MODEL_CONTENT_PROTECTION,
        }
      : {}),
    inputSchema: createModelFacingMcpInputSchema(descriptor, isCuaAppObservation),
    outputSchema: McpToolOutputJsonSchema,
    metadata: {
      concurrentSafe: readOnly || descriptor.annotations?.idempotentHint === true,
      destructive,
      // 必须把 MCP tool 的 description 透传到 metadata，让 registry 把它带进模型输入，
      // 否则模型侧只看到 name + inputSchema，调用 MCP 工具时缺乏判断依据。
      description: descriptor.description,
      name,
      mcpPresentation: {
        serverName: descriptor.serverName,
        toolName: descriptor.toolName,
        ...(descriptor.description ? { description: descriptor.description } : {}),
        // 只有官方 MCP 的结果才允许携带被客户端信任的结构化标识（额度耗尽 / 无套餐）。
        ...(descriptor.official ? { official: true } : {}),
        ...(presentation.pluginId ? { pluginId: presentation.pluginId } : {}),
        ...(descriptor.ui ? { ui: descriptor.ui } : {}),
      },
      needsApproval,
      ...(providerVisible ? {} : { providerVisible: false }),
      readOnly,
      riskLevel,
      sideEffectScope,
      timeoutMs,
    },
    permission: {
      permission: "mcp",
      reason: `MCP tool ${descriptor.serverName}/${descriptor.toolName} executes through an external server`,
      riskLevel,
      sideEffectScope,
      needsApproval,
      patternSources: ["toolName", "input", "network"],
      denyPriority: "beforeAsk",
    },
    resultBudget,
    timeout: {
      defaultMs: timeoutMs,
      allowCallOverride: false,
    },
    cancellation: {
      supported: true,
      cleanup: "bestEffort",
      userVisibleMessage: `MCP tool ${name} was cancelled`,
    },
    trace: {
      required: true,
      propagateToAdapters: true,
      recordInput: "summary",
      recordOutput: "summary",
    },
    handler: async (input, context) => {
      // R3：第一方 server 的每次工具调用记审计（server/tool/is_write/耗时/状态）。
      // 计时覆盖整个 callTool（含懒重连等待），status 区分 in-band isError
      // （tool-error）与传输级异常（failed）；异常照常冒泡，审计只是旁路。
      const auditStartedAt = Date.now();
      const auditBase = firstPartyBasis
        ? ({
            kind: "tool-call",
            serverName: descriptor.serverName,
            toolName: descriptor.toolName,
            registeredName: name,
            isWrite,
            firstPartyBasis,
            ...(context.sessionId ? { sessionId: context.sessionId } : {}),
          } as const)
        : undefined;
      let result: McpToolCallResult;
      try {
        result = await mcpPort.callTool(
          {
            serverName: descriptor.serverName,
            toolName: descriptor.toolName,
            arguments: toMcpRuntimeArguments(input, isCuaAppObservation),
            trace: {
              traceId: context.traceId,
              spanId: context.spanId,
              parentSpanId: context.parentSpanId,
              sessionId: context.sessionId,
              turnId: context.turnId,
            },
            runtimeScope: context.runtimeScope ?? "main",
            workspacePath: context.workingDirectory,
            ...(context.remoteSessionId ? { remoteSessionId: context.remoteSessionId } : {}),
            ...(context.workspaceIdentity?.trim()
              ? {
                  workspaceIdentity: context.workspaceIdentity.trim(),
                  workspaceKey: context.workspaceIdentity.trim(),
                }
              : { workspaceKey: context.workingDirectory }),
            ...(context.turnId ? { turnId: context.turnId } : {}),
            clientMode: context.clientMode ?? "desktop-continuous",
            deliveryKind: context.deliveryKind ?? "desktop-continuous",
          },
          {
            signal: context.abortSignal,
            timeoutMs,
            // MCP 进度通知 → ToolCallProgress：与 Bash 输出进度同一事件类型，
            // UI 走已有的工具行进度路径（spec: apps/acode-cli/specs/mcp-tool-progress.md）。
            ...(context.emitEvent
              ? {
                  onProgress: (progress) => {
                    void context.emitEvent?.(
                      createMcpProgressEvent(context, name, auditStartedAt, progress),
                    );
                  },
                }
              : {}),
          },
        );
      } catch (error) {
        if (auditBase) {
          auditMcpToolCall({
            ...auditBase,
            durationMs: Date.now() - auditStartedAt,
            status: "failed",
          });
        }
        throw error;
      }
      if (auditBase) {
        auditMcpToolCall({
          ...auditBase,
          durationMs: Date.now() - auditStartedAt,
          status: result.isError ? "tool-error" : "completed",
        });
      }
      // MCP server 会返回大 base64 图片；resultBudget 只看到图片占位文本，
      // 必须在 handler 阶段保存副本并替换模型可见内容，避免 provider 请求体被打爆。
      return normalizeMcpToolResultForModel({
        compressOversizedImages: isHostNodeReplExecution,
        context,
        descriptor,
        preserveOfficialCuaFrames: officialCuaAuthorityVerified,
        result,
        toolName: name,
      });
    },
    formatModelContent: (output) => formatMcpToolResult(output),
  };
}

function officialCuaProviderSpellingAliases(
  name: string,
  descriptor: McpToolDescriptor,
  officialCuaAuthorityVerified: boolean,
): readonly string[] | undefined {
  if (
    !officialCuaAuthorityVerified ||
    descriptor.serverName !== ACODE_CUA_OFFICIAL_MCP_SERVER_NAME ||
    !name.startsWith(ACODE_CUA_CANONICAL_MODEL_PREFIX)
  ) {
    return undefined;
  }
  const toolName = name.slice(ACODE_CUA_CANONICAL_MODEL_PREFIX.length);
  return toolName.length > 0
    ? [`${ACODE_CUA_PROVIDER_SPELLING_ALIAS_PREFIX}${toolName}`]
    : undefined;
}

export const McpToolOutputJsonSchema = {
  type: "object",
  required: ["content"],
  properties: {
    content: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: true,
      },
    },
    structuredContent: {},
    isError: {
      type: "boolean",
    },
    _meta: {
      type: "object",
      additionalProperties: true,
    },
  },
  additionalProperties: false,
} satisfies JsonSchema;

function normalizeInputSchema(schema: JsonSchema | undefined): JsonSchema {
  if (!schema || typeof schema !== "object") {
    return {
      type: "object",
      properties: {},
      additionalProperties: true,
    };
  }

  return {
    ...schema,
    type: "object",
    properties:
      schema.properties &&
      typeof schema.properties === "object" &&
      !Array.isArray(schema.properties)
        ? schema.properties
        : {},
  };
}

function createModelFacingMcpInputSchema(
  descriptor: McpToolDescriptor,
  isCuaAppObservation: boolean,
): JsonSchema {
  const schema = normalizeInputSchema(descriptor.inputSchema);
  if (!isCuaAppObservation) return schema;

  const properties = schema.properties as Record<string, unknown>;
  const required = Array.isArray(schema.required)
    ? schema.required.filter((value): value is string => typeof value === "string")
    : [];

  // 原因：title 是 ACode 给用户看的意图摘要，不属于上游 acode-cua 参数。只在模型 contract
  // 叠加必填字段，runtime dispatch 再剥离，既让模型稳定生成可读标题，也保持上游严格 schema 兼容。
  return {
    ...schema,
    properties: {
      ...properties,
      title: CUA_USER_TITLE_SCHEMA,
    },
    required: [...new Set([...required, "title"])],
  };
}

function isACodeCuaGetAppState(
  descriptor: Pick<McpToolDescriptor, "serverName" | "toolName">,
): boolean {
  if (descriptor.toolName.trim().toLowerCase().replace(/-/g, "_") !== "get_app_state") {
    return false;
  }

  const serverName = descriptor.serverName.trim().toLowerCase().replace(/_/g, "-");
  return (
    descriptor.serverName === ACODE_CUA_OFFICIAL_MCP_SERVER_NAME ||
    serverName === "acode-cua" ||
    serverName === "computer-use" ||
    (serverName.includes("acode-cua") && serverName.includes("computer-use"))
  );
}

function hasInformativeStructuredContent(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === "object") return Object.keys(value).length > 0;
  return true;
}

function formatMcpToolResult(output: unknown): ModelMessageContent {
  if (!isMcpToolCallResult(output)) {
    return stringify(output);
  }

  const blocks = output.content.flatMap(formatContentBlock);
  // 生产 adapter 会保留 structuredContent 的空键；undefined、null、空对象和
  // 空数组都没有模型信息，不能追加伪造的 "Structured content" 块。有内容的错误详情
  // 仍需保留，权限引导依赖这条结构化通道。
  if (hasInformativeStructuredContent(output.structuredContent)) {
    blocks.push({
      type: "text",
      text: `Structured content:\n${stringify(output.structuredContent)}`,
    });
  }

  const content = blocks.length > 0 ? collapseModelBlocks(blocks) : stringify(output);
  if (!output.isError) return content;
  // 展示策略由 MCP result 显式声明；通用 bridge 不应识别具体 server，
  // 也不应通过解析错误字符串来猜测哪些内容属于堆栈。
  const errorPresentation = output._meta?.[ACODE_MCP_ERROR_PRESENTATION_META_KEY];
  return typeof errorPresentation === "string" &&
    errorPresentation === ACODE_MCP_ERROR_PRESENTATION_MESSAGE_ONLY
    ? content
    : `MCP tool returned an error:\n${modelMessageContentToText(content)}`;
}

function formatContentBlock(block: Record<string, unknown>): ModelMessageContentBlock[] {
  if (block.type === "text" && typeof block.text === "string") {
    return block.text.length > 0 ? [{ type: "text", text: block.text }] : [];
  }
  if (block.type === "image") {
    const mimeType = typeof block.mimeType === "string" ? block.mimeType : "unknown";
    if (typeof block.data === "string" && typeof block.mimeType === "string") {
      return [
        {
          type: "image",
          mediaType: block.mimeType,
          dataUrl: asDataUrl(block.data, block.mimeType),
          source: {
            id: "mcp-image",
            kind: "inline",
            mimeType: block.mimeType,
            placeholder: "MCP image",
            sizeBytes: estimateBase64Bytes(block.data),
          },
        },
      ];
    }
    return [{ type: "text", text: `[MCP image content omitted: ${mimeType}]` }];
  }
  if (block.type === "audio") {
    const mimeType = typeof block.mimeType === "string" ? block.mimeType : "unknown";
    return [{ type: "text", text: `[MCP audio content omitted: ${mimeType}]` }];
  }
  if (block.type === "resource") {
    return [{ type: "text", text: `MCP resource content:\n${stringify(block.resource ?? block)}` }];
  }
  return [{ type: "text", text: stringify(block) }];
}

function collapseModelBlocks(blocks: ModelMessageContentBlock[]): ModelMessageContent {
  if (blocks.every((block) => block.type === "text")) {
    return blocks.map((block) => (block.type === "text" ? block.text : "")).join("\n\n");
  }
  return blocks;
}

function estimateBase64Bytes(value: string): number | undefined {
  const data = base64PayloadFromMcpImageData(value);
  if (data.length === 0) return undefined;
  return Math.floor((data.replace(/=+$/, "").length * 3) / 4);
}

function isMcpToolCallResult(value: unknown): value is McpToolCallResult {
  return (
    typeof value === "object" &&
    value !== null &&
    Array.isArray((value as McpToolCallResult).content)
  );
}

function toRecordInput(input: unknown): Record<string, unknown> {
  if (input && typeof input === "object" && !Array.isArray(input)) {
    return input as Record<string, unknown>;
  }
  return {};
}

function toMcpRuntimeArguments(
  input: unknown,
  stripCuaUserTitle: boolean,
): Record<string, unknown> {
  const argumentsRecord = toRecordInput(input);
  if (!stripCuaUserTitle || !("title" in argumentsRecord)) return argumentsRecord;

  const runtimeArguments = { ...argumentsRecord };
  delete runtimeArguments.title;
  return runtimeArguments;
}

function stringify(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2) ?? "";
  } catch {
    return String(value);
  }
}
