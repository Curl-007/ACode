// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename（运行时常量、占位符与初始状态元素 id）；B5-b Gen UI 服务装配。
import { createHash, randomUUID } from "node:crypto";
import { join } from "node:path";
import { z } from "zod";
import {
  GEN_UI_STATIC_DOMAINS,
  buildGenUiScopeKey,
  genUiStateTargetSchema,
} from "@acode/shared/gen-ui";
import type { PluginSandboxHandle, PluginSandboxRegisterInput } from "@acode/shared/mcp-apps";
import type { IGenUiService } from "#src/gen-ui/contract.js";
import { getAppConfigDir } from "#src/paths.js";
import { assertGenUiFragment, readGenUiDocument } from "#src/gen-ui/adapters/files.js";
import { createGenUiStateStorage } from "#src/gen-ui/adapters/stateStorage.js";

/** Gen UI 生成文档的固定输出目录名（相对应用配置目录）。 */
export const GEN_UI_OUTPUT_DIRECTORY = "gen-ui";

/** 文档模板里的运行时占位符（protocol handler 用 sandboxId 路径替换）。 */
export const GEN_UI_RUNTIME_PLACEHOLDER = "__ACODE_GEN_UI_RUNTIME__";
export const GEN_UI_STYLES_PLACEHOLDER = "<!--__ACODE_GEN_UI_STYLES__-->";
export const GEN_UI_INNER_KIT_PLACEHOLDER = "<!--__ACODE_GEN_UI_INNER_KIT__-->";
/** 初始 widget 状态元素 id（relay 运行时按它取首帧状态）。 */
export const GEN_UI_INITIAL_STATE_ELEMENT_ID = "acode-gen-ui-initial-state";

const prepareSchema = genUiStateTargetSchema.extend({
  html: z.string(),
  ownerWebContentsId: z.number().int().positive(),
  instanceKey: z.string().min(1).max(1024),
});

export function createGenUiService(
  options: {
    stateRoot?: string;
    outputRoot?: string;
    registerSandbox?: (input: PluginSandboxRegisterInput) => Promise<PluginSandboxHandle>;
  } = {},
): IGenUiService & { dispose(): void } {
  const storage = createGenUiStateStorage(
    options.stateRoot ?? join(getAppConfigDir(), "gen-ui-state"),
  );
  const runtimeId = `gen-ui:${randomUUID()}`;
  const outputRoot = options.outputRoot ?? join(getAppConfigDir(), GEN_UI_OUTPUT_DIRECTORY);
  return {
    readDocument: (target) => readGenUiDocument(target, outputRoot),
    onStateChanged: storage.onChanged,
    getState: (target) => storage.get(target),
    setState: ({ target, state }) => storage.set(target, state),
    listState: (scope) => storage.list(scope),
    dispose: () => storage.dispose(),
    async prepareSandbox(raw) {
      if (!options.registerSandbox) throw new Error("Gen UI requires a desktop sandbox");
      const input = prepareSchema.parse(raw);
      assertGenUiFragment(input.html);
      const appIdentity = createHash("sha256")
        .update(JSON.stringify(["gen-ui", buildGenUiScopeKey(input), input.path]))
        .digest("hex");
      const state = await storage.get({
        workspacePath: input.workspacePath,
        workspaceIdentity: input.workspaceIdentity,
        sessionId: input.sessionId,
        path: input.path,
      });
      // 初始状态嵌进文档：转义 `<` 防止 `</script>` 提前闭合。
      const initial = JSON.stringify(state).replaceAll("<", "\\u003c");
      return options.registerSandbox({
        contentKind: "gen-ui",
        instance: { appIdentity, runtimeId, generation: 1, token: randomUUID() },
        ownerWebContentsId: input.ownerWebContentsId,
        workspacePath: input.workspacePath,
        workspaceIdentity: input.workspaceIdentity,
        sessionId: input.sessionId,
        scopeId: input.instanceKey,
        html: `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${GEN_UI_STYLES_PLACEHOLDER}<script type="application/json" id="${GEN_UI_INITIAL_STATE_ELEMENT_ID}">${initial}</script><script src="${GEN_UI_RUNTIME_PLACEHOLDER}"></script></head><body>${input.html}${GEN_UI_INNER_KIT_PLACEHOLDER}</body></html>`,
        csp: {
          connectDomains: [],
          resourceDomains: GEN_UI_STATIC_DOMAINS.map((host) => `https://${host}`),
          frameDomains: [],
          baseUriDomains: [],
        },
      });
    },
  };
}
