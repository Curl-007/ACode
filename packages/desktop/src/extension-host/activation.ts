// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename（@acode/shared/extension-host、ACODE 前缀）；上游 ZCode 文案改 ACode。
import { mkdir } from "node:fs/promises";
import { isAbsolute, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { applySlotPatch, extensionGlobalId, type CommandCall,
  type ExtensionDeclaration, type ExtensionModule, type ExtensionRunState,
  type SlotScopeKey, type SlotValue, type ViewDefinition, type ViewServerFactory,
} from "@acode/shared/extension-host";
import type { CapabilityClient } from "./capabilityClient.js";
import { createExtensionContext, type ExtensionContextHandle } from "./extensionContext.js";
import { hostLog, runAsPlugin } from "./runtime.js";

// 激活事务（spec §6）：10s 预算内 import 扩展入口并跑 activate()；
// 期间的命令/视图/插槽值注册先进事务缓存，成功才提交。失败记入 failedReasons，本进程不再激活。
export const ACTIVATION_TIMEOUT_MS = 10_000;

export interface ExtensionRecord {
  decl: ExtensionDeclaration;
  /** 声明变更判断：整份声明。设置值不在声明里（经能力 settings.* 读），设置变化不重启扩展。 */
  declKey: string;
  activationEvents: Set<string>;
  state: ExtensionRunState;
  reason?: string;
  activation: Promise<void> | null;
  context: ExtensionContextHandle | null;
  module: ExtensionModule | null;
  commands: Map<string, (call: CommandCall) => unknown>;
  views: Map<string, ViewDefinition | ViewServerFactory>;
  /** 本扩展已声明的条目全局 id。 */
  itemIds: Set<string>;
}

/** 激活期间的注册先缓存，成功返回后一起生效。 */
export interface ActivationTransaction {
  commands: Map<string, (call: CommandCall) => unknown>;
  views: Map<string, ViewDefinition | ViewServerFactory>;
  values: Map<string, Map<SlotScopeKey, SlotValue | null>>;
}

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolvePromise, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolvePromise(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/**
 * 插件数据目录（docs/plugins/extension-host.md §18.1 H6）：激活前建好，扩展拿到时目录已存在。
 * 声明里没有它说明 plugins/list 来自不报告 dataPath 的旧 CLI。错误只带错误码：路径在用户目录下。
 */
async function ensureDataPath(dataPath: string | undefined): Promise<void> {
  if (!dataPath) throw new Error("the agent did not report the plugin data path; update ACode");
  try {
    await mkdir(dataPath, { recursive: true });
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | null)?.code;
    throw new Error(`could not create the plugin data directory (${code ?? "error"})`);
  }
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}


/** runActivation 的宿主回调：状态变更与快照推送由注册表执行。 */
export interface ActivationHost {
  pushSnapshot(reason: string): void;
  getValue(itemId: string, scopeKey: SlotScopeKey): SlotValue | undefined;
  setValue(itemId: string, scopeKey: SlotScopeKey, value: SlotValue | null): void;
  updateValueLive(itemId: string, patch: Parameters<typeof applySlotPatch>[1], scopeKey: SlotScopeKey): void;
  clearValues(record: ExtensionRecord): void;
  readonly failedReasons: Map<string, string>;
}

export async function runExtensionActivation(
  host: ActivationHost,
  capabilities: CapabilityClient,
  record: ExtensionRecord,
  main: string,
  event: string,
): Promise<void> {
  const { pluginId, rootPath } = record.decl;
  record.state = "activating";
  host.pushSnapshot(`activating ${pluginId}`);
  hostLog("info", `activating (${event})`, pluginId);
  const startedAt = Date.now();
  const tx: ActivationTransaction = { commands: new Map(), views: new Map(), values: new Map() };
  const handle = createExtensionContext(
    {
      pluginId,
      version: record.decl.version ?? "0.0.0",
      rootPath,
      dataPath: record.decl.dataPath ?? "",
      isCommandDeclared: (id) => record.decl.commands.includes(id),
      isSlotItemDeclared: (id) => record.itemIds.has(extensionGlobalId(pluginId, id)),
      isViewDeclared: (id) => record.decl.views.includes(id),
      registerView: (id, view) => {
        const target = record.state === "active" ? record.views : tx.views;
        target.set(id, view);
        return () => {
          if (record.views.get(id) === view) record.views.delete(id);
          if (tx.views.get(id) === view) tx.views.delete(id);
        };
      },
      registerCommand: (id, run) => {
        const target = record.state === "active" ? record.commands : tx.commands;
        target.set(id, run);
        return () => {
          if (record.commands.get(id) === run) record.commands.delete(id);
          if (tx.commands.get(id) === run) tx.commands.delete(id);
        };
      },
      updateSlot: (id, patch, scopeKey) => {
        const itemId = extensionGlobalId(pluginId, id);
        if (record.state === "active") host.updateValueLive(itemId, patch, scopeKey);
        else {
          const byScope = tx.values.get(itemId) ?? new Map<SlotScopeKey, SlotValue | null>();
          const current = byScope.has(scopeKey)
            ? (byScope.get(scopeKey) ?? undefined)
            : host.getValue(itemId, scopeKey);
          byScope.set(scopeKey, applySlotPatch(current, patch));
          tx.values.set(itemId, byScope);
        }
      },
    },
    capabilities,
  );
  record.context = handle;
  try {
    await ensureDataPath(record.decl.dataPath);
    const entry = resolve(rootPath, main);
    const rel = relative(rootPath, entry);
    if (rel.startsWith("..") || isAbsolute(rel))
      throw new Error("main resolves outside the plugin root");
    const loaded = (await runAsPlugin(pluginId, () => import(pathToFileURL(entry).href))) as
      | Partial<ExtensionModule>
      | { default?: Partial<ExtensionModule> };
    const module = (
      typeof (loaded as Partial<ExtensionModule>).activate === "function"
        ? loaded
        : (loaded as { default?: Partial<ExtensionModule> }).default
    ) as Partial<ExtensionModule> | undefined;
    if (!module || typeof module.activate !== "function") {
      throw new Error("entry does not export activate()");
    }
    record.module = module as ExtensionModule;
    await withTimeout(
      Promise.resolve(runAsPlugin(pluginId, () => module.activate!(handle.ctx))),
      ACTIVATION_TIMEOUT_MS,
      `activate() did not finish within ${ACTIVATION_TIMEOUT_MS / 1000}s`,
    );
    if (record.context !== handle) return; // 激活期间被移除
    // 提交事务：注册与动态值一起生效，随后推一份快照。
    for (const [id, run] of tx.commands) record.commands.set(id, run);
    for (const [id, view] of tx.views) record.views.set(id, view);
    for (const [itemId, byScope] of tx.values) {
      for (const [scopeKey, value] of byScope) host.setValue(itemId, scopeKey, value);
    }
    record.state = "active";
    record.activation = null;
    hostLog("info", `activated in ${Date.now() - startedAt}ms`, pluginId);
    host.pushSnapshot(`activated ${pluginId}`);
  } catch (error) {
    handle.dispose();
    if (record.context !== handle) return;
    record.context = null;
    record.commands.clear();
    record.views.clear();
    record.state = "failed";
    record.reason = describe(error);
    record.activation = null;
    host.failedReasons.set(pluginId, record.reason);
    host.clearValues(record);
    hostLog("error", `activation failed: ${record.reason}`, pluginId);
    host.pushSnapshot(`failed ${pluginId}`);
  }
}
