import { isAbsolute } from "node:path";

import type {
  ExecutionShellSelection,
  FileSystemPort,
  Logger,
  ModelInputMessage,
  ModelMessageContent,
  Model,
  ModelReasoningContentBlock,
  ModelRequest,
  ModelToolCall,
  ModelToolContract,
} from "@acode/contracts";

import { modelContentForToolResult, isErrorForToolResult } from "../runtime/helpers/tool-result.js";
import { projectMessagesForModelMediaPolicy } from "../runtime/helpers/media-budget.js";
import {
  analyzeBashCommand,
  isBashCommandPermissionSafe,
} from "../tool/handlers/bash-command-parser.js";
import { isRuntimeReadOnlyBashCommand } from "../tool/handlers/bash-semantics.js";
import {
  isCmdShellReadOnlyCommand,
  mayExecuteThroughCmd,
} from "../tool/handlers/bash-cmd-readonly-policy.js";
import type { ExecutableToolCall, ToolExecutionResult } from "../tool/types.js";
import { NO_SUCH_TOOL_MODEL_RESPONSE } from "../permission/auto-deny-reasons.js";
import { enforceMemoryAgentLoopLifecycle } from "./dedupe.js";
import { resolveContainedMemoryFilePath, resolveSafeMemoryFilePath } from "./memory-file-path.js";
import type { MemoryVeracity } from "./veracity.js";
import { auxiliaryModelOptions } from "../model/auxiliary-model-options.js";

/**
 * 写侧生命周期通道（specs/memory-semantic-recall.md R11/R13，oh-my-pi 移植）。
 * 缺省 undefined = 不启用（既有行为零变化）；Extraction 循环传 `extracted` 缺省档。
 */
export interface MemoryWriteLifecycleConfig {
  defaultVeracity: MemoryVeracity;
  fileSystem: FileSystemPort;
  logger?: Logger;
}

interface MemoryAgentLoopResult {
  /**
   * 到顶截断标记：true = 循环因 maxTurns 用尽而退出（模型最后一轮仍在索取工具），
   * false = 模型自然收尾（某轮不再索取工具）。
   *
   * 为什么必须显式带出：`turns` 单独**无法**区分两者——自然收尾在 break 前 `turns += 1`，
   * 到顶由循环头 `turns += 1`，两者都可以等于 maxTurns（maxTurns=5 时，第 5 轮自然收尾与
   * 第 5 轮到顶都返回 turns=5）。调用方据此分流，见
   * specs/command-terminal-state-audit.md §A。
   */
  capped: boolean;
  messages: ModelInputMessage[];
  turns: number;
}

interface MemoryAgentToolPolicyInput {
  bashShellSelection?: ExecutionShellSelection;
  rootDir: string;
  toolCall: ModelToolCall;
  tools: readonly ModelToolContract[];
  workingDirectory: string;
  workspaceRoot: string;
}

type MemoryAgentToolPolicyDecision = { allowed: true } | { allowed: false; reason: string };

const MEMORY_AGENT_READ_ONLY_TOOLS = new Set(["Read", "Grep", "Glob"]);

export async function runMemoryAgentLoop(input: {
  abortSignal?: AbortSignal;
  /** 实际 shell 选择（specs/bash-cmd-readonly-policy.md）：cmd.exe 下 Bash AST 不能证明只读。 */
  bashShellSelection?: ExecutionShellSelection;
  executeTool: (
    toolCall: ExecutableToolCall,
    options: { abortSignal?: AbortSignal },
  ) => Promise<ToolExecutionResult>;
  /**
   * fail-closed scope guard（specs/memory-injection-fail-closed.md R9）：每轮模型请求**前**
   * 复查「这次循环绑定的记忆 scope 还是不是当前 scope」。返回 false 立即停轮，不再发模型请求、
   * 不再执行任何工具——否则最长 5 轮模型往返期间身份/工作区一旦变化（resume 会重写
   * config.memory.workspaceIdentity，runtime/methods/resume.ts:125-129），循环会继续把记忆
   * 写进一个已经不属于本会话的目录。
   *
   * 返回值形状刻意不变（仍是 capped/messages/turns，tests/subagent-maxturns-dangling.test.mjs
   * 逐字钉住这三个键）：scope 中止既不是「到顶」也不是「自然收尾」，不能污染 capped 语义
   * （specs/command-terminal-state-audit.md §A）。中止事实由调用方自己的闭包记录并优先消费。
   */
  isScopeStillCurrent?: () => boolean;
  maxTurns: number;
  /**
   * 写侧生命周期通道（R11/R13）：提供即启用——本循环内每个成功落盘的记忆文件在下一批
   * 模型请求前依序走「veracity 缺省补写 + 归一化哈希去重合并」。enforcement 失败只记
   * warn 不中断循环；缺省 undefined = 不启用（既有行为零变化）。
   */
  memoryWriteLifecycle?: MemoryWriteLifecycleConfig;
  messages: readonly ModelInputMessage[];
  model: Model;
  rootDir: string;
  tools: readonly ModelToolContract[];
  workingDirectory: string;
  workspaceRoot: string;
}): Promise<MemoryAgentLoopResult> {
  const messages = input.messages.map(cloneModelMessage);
  let turns = 0;
  // finishedNaturally 只在「模型某轮不再索取工具」时置真。循环因 maxTurns 用尽而退出时
  // 它保持 false，于是返回值的 capped（= !finishedNaturally）就是「被切断」而非「自然收尾」。
  let finishedNaturally = false;

  for (; turns < input.maxTurns; turns += 1) {
    input.abortSignal?.throwIfAborted();
    // scope 复查在模型请求之前：已经过期的 scope 不值得再花一次 provider 往返。
    // 中止时 messages 可能带悬空 tool_use（无对应 tool_result）——调用方整份丢弃
    // （Extraction 从不把它回灌主对话），因此不构成 provider 侧的配对违约。
    if (input.isScopeStillCurrent && !input.isScopeStillCurrent()) break;
    // 只在 Memory 初始快照投影会漏掉 Read 等工具后续产生的媒体；每一次
    // provider 请求都必须在 request-local 副本上执行同一套 capability + budget 策略。
    const mediaProjection = projectMessagesForModelMediaPolicy(
      messages.map(cloneModelMessage),
      input.model.properties.inputFormat,
    );
    const request: ModelRequest = {
      abortSignal: input.abortSignal,
      messages: mediaProjection.messages,
      options: auxiliaryModelOptions(input.model),
      // Memory agent 的 provider request 必须保留 Main 的真实工具目录；执行权限只在 tool-use 边界收窄。
      tools: input.tools as ModelToolContract[],
    };
    const response = await input.model.generateText(request);
    input.abortSignal?.throwIfAborted();

    const toolCalls = response.toolCalls ?? [];
    messages.push(createAssistantMessage(response.text, response.reasoning, toolCalls));
    if (toolCalls.length === 0) {
      turns += 1;
      finishedNaturally = true;
      break;
    }

    // Write/Edit 的落盘结果与路径留档：生命周期通道只处理「策略放行且执行成功」的
    // 记忆文件写入（被拒/失败的工具调用没有盘上事实，无事可做）。
    const lifecycleWrites: Array<{ ok: boolean; path?: string }> = [];
    const toolMessages = await Promise.all(
      toolCalls.map(async (toolCall): Promise<ModelInputMessage> => {
        const decision = evaluateMemoryAgentToolPolicy({
          bashShellSelection: input.bashShellSelection,
          rootDir: input.rootDir,
          toolCall,
          tools: input.tools,
          workingDirectory: input.workingDirectory,
          workspaceRoot: input.workspaceRoot,
        });
        if (!decision.allowed) {
          if (isMemoryMutationToolName(toolCall.name)) lifecycleWrites.push({ ok: false });
          return {
            content: decision.reason,
            isError: true,
            role: "tool",
            toolCallId: toolCall.id,
            toolName: toolCall.name,
          };
        }

        const result = await input.executeTool(
          { id: toolCall.id, input: toolCall.input, name: toolCall.name },
          { abortSignal: input.abortSignal },
        );
        if (isMemoryMutationToolName(toolCall.name)) {
          lifecycleWrites.push({
            ok: !isErrorForToolResult(result),
            path: stringProperty(toolCall.input, "file_path"),
          });
        }
        return {
          content: modelContentForToolResult(result),
          isError: isErrorForToolResult(result),
          role: "tool",
          toolCallId: toolCall.id,
          toolName: toolCall.name,
        };
      }),
    );
    messages.push(...toolMessages);

    // 写侧生命周期通道（R11/R13）：本批成功落盘的记忆文件在下一批模型请求前依序走
    // 「veracity 缺省补写 + 归一化哈希去重合并」（批量入口在 dedupe.ts，失败自吞不
    // 中断循环）。未配置通道时零行为变化。
    if (input.memoryWriteLifecycle) {
      await enforceMemoryAgentLoopLifecycle({
        config: input.memoryWriteLifecycle,
        rootDir: input.rootDir,
        signal: input.abortSignal,
        workingDirectory: input.workingDirectory,
        workspaceRoot: input.workspaceRoot,
        writes: lifecycleWrites,
      });
    }
  }

  return { capped: !finishedNaturally, messages, turns };
}

function isMemoryMutationToolName(toolName: string): boolean {
  return toolName === "Write" || toolName === "Edit";
}

function evaluateMemoryAgentToolPolicy(
  input: MemoryAgentToolPolicyInput,
): MemoryAgentToolPolicyDecision {
  const contract = input.tools.find((tool) => tool.name === input.toolCall.name);
  // catalog miss 被合并进 Memory 权限拒绝会让未注册工具没有先走
  // No such tool 错误处理。此分支只闭合原 call id，不进入工具执行面。
  if (!contract) return denyUnavailableMemoryAgentTool();

  if (
    input.toolCall.name === "Agent" ||
    input.toolCall.name.startsWith("mcp__") ||
    contract.sideEffectScope === "network"
  )
    return denyMemoryAgentTool(input.rootDir);

  if (input.toolCall.name === "Write" || input.toolCall.name === "Edit") {
    return isContainedMarkdownMutation(input)
      ? { allowed: true }
      : denyMemoryAgentTool(input.rootDir);
  }

  if (input.toolCall.name === "Bash") {
    const command = stringProperty(input.toolCall.input, "command");
    // Memory Agent 直接复用既有只读分类器，避免在此处二次收窄安全 env、redirect 和后台执行。
    // cmd.exe 下 Bash AST 不能代表 CMD 语法，改按 CMD 保守判定（specs/bash-cmd-readonly-policy.md）。
    if (
      command &&
      (isReadOnlyMemoryBash(command, input) || isContainedMarkdownBashRemoval(command, input))
    ) {
      return { allowed: true };
    }
    return denyMemoryAgentBash(input.rootDir);
  }

  if (MEMORY_AGENT_READ_ONLY_TOOLS.has(input.toolCall.name)) {
    return { allowed: true };
  }

  return denyMemoryAgentTool(input.rootDir);
}

function isContainedMarkdownMutation(input: MemoryAgentToolPolicyInput): boolean {
  const filePath = stringProperty(input.toolCall.input, "file_path");
  if (!filePath?.endsWith(".md")) return false;
  try {
    return (
      resolveSafeMemoryFilePath({
        filePath,
        rootDir: input.rootDir,
        workingDirectory: input.workingDirectory,
        workspaceRoot: input.workspaceRoot,
      }) !== undefined
    );
  } catch {
    return false;
  }
}

function isReadOnlyMemoryBash(command: string, input: MemoryAgentToolPolicyInput): boolean {
  const context = {
    bashShellSelection: input.bashShellSelection,
    workingDirectory: input.workingDirectory,
    workspaceRoot: input.workspaceRoot,
  };
  return mayExecuteThroughCmd(input.bashShellSelection)
    ? isCmdShellReadOnlyCommand(command, context)
    : isRuntimeReadOnlyBashCommand(command, context);
}

function isContainedMarkdownBashRemoval(
  command: string,
  input: MemoryAgentToolPolicyInput,
): boolean {
  // Bash AST 证明不了 cmd.exe 下的 rm 单命令（`rm a.md # & python x.py` 只解析出 rm，
  // 却会执行 & 后面的命令），经 cmd 执行时不放行（specs/bash-cmd-readonly-policy.md）。
  if (mayExecuteThroughCmd(input.bashShellSelection)) return false;
  const analysis = analyzeBashCommand(command);
  if (!isBashCommandPermissionSafe(analysis) || analysis.commands.length !== 1) return false;
  const invocation = analysis.commands[0];
  if (!invocation || invocation.argv[0] !== "rm") return false;
  if (invocation.redirects.length > 0 || invocation.envAssignments.length > 0) return false;

  let afterOptions = false;
  let pathCount = 0;
  for (const argument of invocation.argv.slice(1)) {
    if (!afterOptions) {
      if (argument === "--") {
        afterOptions = true;
        continue;
      }
      if (argument.startsWith("-")) {
        if (argument === "--recursive" || /^-[a-zA-Z]*[rR]/u.test(argument)) return false;
        continue;
      }
    }
    if (/[*?[]/u.test(argument)) return false;
    if (!isAbsolute(argument) || !argument.endsWith(".md")) return false;
    if (resolveContainedPath(argument, input) === undefined) return false;
    pathCount += 1;
  }
  return pathCount > 0;
}

function resolveContainedPath(
  filePath: string,
  input: Pick<MemoryAgentToolPolicyInput, "rootDir" | "workingDirectory" | "workspaceRoot">,
): string | undefined {
  try {
    return resolveContainedMemoryFilePath({
      filePath,
      rootDir: input.rootDir,
      workingDirectory: input.workingDirectory,
      workspaceRoot: input.workspaceRoot,
    });
  } catch {
    return undefined;
  }
}

function createAssistantMessage(
  text: string,
  reasoning: readonly ModelReasoningContentBlock[] | undefined,
  toolCalls: readonly ModelToolCall[],
): ModelInputMessage {
  return {
    content: assistantContent(text, reasoning),
    role: "assistant",
    toolCalls: toolCalls.map((call) => ({ ...call })),
  };
}

function assistantContent(
  text: string,
  reasoning: readonly ModelReasoningContentBlock[] | undefined,
): ModelMessageContent {
  if (!reasoning?.length) return text;
  return [
    ...reasoning.map((block) => ({
      ...block,
      providerOptions: block.providerOptions ? { ...block.providerOptions } : undefined,
    })),
    ...(text ? [{ text, type: "text" as const }] : []),
  ];
}

function cloneModelMessage(message: ModelInputMessage): ModelInputMessage {
  return {
    ...message,
    cacheControl: message.cacheControl ? { ...message.cacheControl } : undefined,
    content: Array.isArray(message.content)
      ? message.content.map((block) => ({ ...block }))
      : message.content,
    toolCalls: message.toolCalls?.map((call) => ({ ...call })),
  };
}

function stringProperty(value: unknown, property: string): string | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const propertyValue = (value as Record<string, unknown>)[property];
  return typeof propertyValue === "string" ? propertyValue : undefined;
}

// 拒绝结果会进入下一轮 provider request，需按基线区分 Bash 与其他工具的固定文案。
function denyMemoryAgentBash(rootDir: string): MemoryAgentToolPolicyDecision {
  return {
    allowed: false,
    reason: `Only read-only shell commands and rm with all paths inside ${rootDir} are permitted in this context (ls, find, grep, cat, stat, wc, head, tail, and similar)`,
  };
}

function denyMemoryAgentTool(rootDir: string): MemoryAgentToolPolicyDecision {
  return {
    allowed: false,
    reason: `only Read, Grep, Glob, read-only Bash, and Edit/Write within ${rootDir} are allowed`,
  };
}

function denyUnavailableMemoryAgentTool(): MemoryAgentToolPolicyDecision {
  // 防伪纪律（specs/permission-auto-deny-reasons.md R3）：拒绝文案不回显请求名——
  // 回显外部可控字符串进模型可见回执与持久轨迹，构成命名猜测确认信道；
  // 统一使用 dispatch 面同一常量，不区分「拼错 vs 伪造」。
  return {
    allowed: false,
    reason: NO_SUCH_TOOL_MODEL_RESPONSE,
  };
}
