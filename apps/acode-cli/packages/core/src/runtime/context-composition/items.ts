// 技能与指令文件的条目（名字与元数据大小）。类别大小按请求里公告的真实文本计，这里只出明细。
// 规格：apps/acode-cli/specs/context-composition-classifier.md §2。
// 来源：机制移植自 zai-org/ZCode v4.0.0（Apache-2.0，Copyright 2026 Z.AI Co., Ltd）。
// Modified by ACode: skill items keep the skillLoadOutcome-backed buildSkillUsageDetails
// (upstream currentSkillCatalog refactor is a separate batch, not ported).
import { join } from "node:path";
import { normalizedInstructionSources } from "../../context/sections/request-user-context.js";
import { estimateTokens } from "../../context/utils.js";
import {
  formatProjectMemoryIndexContent,
  MEMORY_INDEX_FILE_NAME,
} from "../../memory/index-content.js";
// MEMORY_INDEX_FILE_NAME 为本批在 index-content.ts 新增的导出（ACode 原无此常量）。
import type { AgentRuntimeInternal } from "../internal.js";
import type { ContextCompositionNamedSize } from "./classifier.js";

export function collectContextCompositionItems(runtime: AgentRuntimeInternal): {
  skillItems: ContextCompositionNamedSize[];
  instructionItems: ContextCompositionNamedSize[];
} {
  return {
    skillItems: runtime.buildSkillUsageDetails().map((skill) => ({
      name: skill.name,
      chars: skill.chars,
      tokens: skill.tokens,
    })),
    instructionItems: collectInstructionItems(runtime),
  };
}

function collectInstructionItems(runtime: AgentRuntimeInternal): ContextCompositionNamedSize[] {
  const instructions = runtime.contextSourceSnapshot?.userInstructions;
  const items: ContextCompositionNamedSize[] = instructions
    ? normalizedInstructionSources(instructions)
        .filter((source) => source.content.trim().length > 0)
        .map((source) => sizedItem(source.filePath || source.fileName, source.content))
    : [];
  if (runtime.memoryRoot && runtime.memoryIndexContent !== undefined) {
    const formatted = formatProjectMemoryIndexContent(runtime.memoryIndexContent);
    if (formatted)
      items.push(sizedItem(join(runtime.memoryRoot, MEMORY_INDEX_FILE_NAME), formatted));
  }
  return items;
}

function sizedItem(name: string, content: string): ContextCompositionNamedSize {
  return { name, chars: content.length, tokens: estimateTokens(content) };
}