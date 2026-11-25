// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；B5-b Gen UI 服务契约。
import type { Event } from "@acode/rpc";
import type {
  GenUiDocument,
  GenUiScope,
  GenUiStateChange,
  GenUiStateEntry,
  GenUiStateTarget,
  GenUiWidgetState,
} from "@acode/shared/gen-ui";
import type { PluginSandboxHandle } from "@acode/shared/mcp-apps";
import { ServiceChannels } from "@acode/shared";
import { createServiceDescriptor } from "#src/descriptors.js";
import { requireSingleParamsObject } from "#src/rpc-argument-guards.js";

export interface GenUiPrepareParams extends GenUiStateTarget {
  html: string;
  ownerWebContentsId: number;
  instanceKey: string;
}

/** readDocument 跑在执行端 Host；state 与沙箱方法跑在桌面基础服务。 */
export interface IGenUiService {
  readDocument(target: GenUiStateTarget): Promise<GenUiDocument>;
  prepareSandbox(input: GenUiPrepareParams): Promise<PluginSandboxHandle>;
  getState(target: GenUiStateTarget): Promise<GenUiWidgetState | null>;
  setState(input: { target: GenUiStateTarget; state: GenUiWidgetState }): Promise<void>;
  listState(scope: GenUiScope): Promise<GenUiStateEntry[]>;
  onStateChanged: Event<GenUiStateChange>;
}

export const IGenUiService = createServiceDescriptor<IGenUiService>(ServiceChannels.GenUi, {
  allowedMethods: [
    "readDocument",
    "prepareSandbox",
    "getState",
    "setState",
    "listState",
    "onStateChanged",
  ],
  // ARCH-01：所有入参都是一个对象（onStateChanged 无参）。
  argumentValidators: {
    readDocument: requireSingleParamsObject,
    prepareSandbox: requireSingleParamsObject,
    getState: requireSingleParamsObject,
    setState: requireSingleParamsObject,
    listState: requireSingleParamsObject,
  },
});
