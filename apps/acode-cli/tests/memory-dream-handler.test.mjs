// Dream handler 集成（apps/acode-cli/specs/memory-dream.md §4 场景 6）：
// 门槛（<5 transcript 不跑）、时机 gate、锁竞争、touched paths → pendingMemoryUpdate +
// readFileState 失效、失败恢复锁。桩件约定沿 memory-injection-fail-closed.test.mjs。
// 本文件为 ACode 自撰测试，场景依据移植 spec；随 memory-dream 台账条目登记。
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

const { runProjectMemoryDream, consumePendingProjectMemoryUpdate } = await import(
  "../packages/core/src/runtime/helpers/project-memory-dream.ts"
);
const { initializeRuntimeSidecar } = await import(
  "../packages/core/src/runtime/runtime-sidecar.ts"
);
const { createReadFileStateKey } = await import("../packages/core/src/tool/read-file-state.ts");
const { acquireDreamLock } = await import("../packages/core/src/memory/dream.ts");
const { createNodeFileSystemAdapter } = await import("../packages/adapters/src/fs/index.ts");
const { registerBuiltInTools } = await import("../packages/core/src/tool/handlers/index.ts");
const { createToolRegistry } = await import("../packages/core/src/tool/registry.ts");

const tmpDirs = [];
async function temporaryDirectory() {
  const dir = await mkdtemp(join(tmpdir(), "acode-dream-handler-"));
  tmpDirs.push(dir);
  return dir;
}
after(async () => {
  await Promise.all(tmpDirs.map((dir) => rm(dir, { recursive: true, force: true })));
});

const HOUR = 60 * 60 * 1000;

/** 最小 runtime 桩：dream 链真正触到的面。modelCalls 计数证明 gate 路径零模型请求。 */
function createHarness(options = {}) {
  const modelCalls = [];
  const telemetryEvents = [];
  const executedTools = [];
  const telemetry = {
    finishCompleted: () => telemetryEvents.push({ kind: "completed" }),
    finishFailed: (operation, stage, error) => telemetryEvents.push({ kind: "failed", operation, stage, error }),
    setResultType: () => {},
    run: async (fn) => fn(),
  };
  const workspaceRoot = options.workspaceRoot ?? "/work/demo";
  const memoryRoot = options.memoryRoot ?? join(workspaceRoot, ".memory");
  const sessions = options.sessions ?? [];
  const transcriptMtimes = options.transcriptMtimes ?? {};
  const runtime = {
    agentTelemetry: {
      captureCausation: () => ({ cause: "test" }),
      detached: () => telemetry,
    },
    config: {
      memory: { enabled: true, cliStorageRoot: options.cliStorageRoot ?? "/store", use: true },
      midConversationSystem: undefined,
      taskType: "interactive",
    },
    executionPort: undefined,
    artifactStore: undefined,
    fileSystemPort: {
      stat: async ({ path }) => {
        const mtimeMs = transcriptMtimes[path];
        if (mtimeMs === undefined) throw new Error("ENOENT");
        return { path, kind: "file", sizeBytes: 10, mtimeMs };
      },
      listDirectory: async ({ path }) => ({ entries: [], path }),
    },
    getTools: () => [],
    isRemoteWorkspace: () => false,
    logger: { debug: () => {}, error: () => {}, info: () => {}, warn: () => {} },
    messageHistory: { borrowReadOnlyRuntimeEntries: () => [] },
    modelIoDir: options.modelIoDir ?? "/rollout",
    now: () => new Date(options.nowMs ?? Date.now()),
    readFileState: new Map(),
    registry: { get: () => undefined },
    sessionId: "sess-current",
    // getProjectPermission/getSession：executor 权限链加载项目规则（缺省 null = 无项目规则）。
    sessionStore: {
      listSessions: async () => sessions,
      getProjectPermission: async () => null,
      getSession: async () => undefined,
    },
    shuttingDown: false,
    workingDirectory: workspaceRoot,
    workspaceRoot,
    getSessionModelSelection: () => ({ providerId: "p", modelId: "m", options: {} }),
    // 模型桩：首轮写一个记忆文件（Write 工具调用），次轮收尾。
    _modelCalls: modelCalls,
    _executedTools: executedTools,
  };
  initializeRuntimeSidecar(runtime);
  return { runtime, modelCalls, telemetryEvents, executedTools, memoryRoot, workspaceRoot };
}

function session(id, overrides = {}) {
  return {
    id,
    projectID: "p",
    taskType: "interactive",
    slug: id,
    directory: "/work/demo",
    title: id,
    version: "1",
    time: { created: 1, updated: 1 },
    ...overrides,
  };
}

/** 给 harness 装一个会写记忆文件的模型（经 executeTool 桩记录触碰路径）。 */
function installWritingModel(harness, memoryRoot) {
  const targetPath = join(memoryRoot, "fact.md");
  // captureProjectMemoryAgentContext 经 createRuntimeModel 取模型；桩直接覆盖 getSessionModelSelection
  // 不够——model 由 modelFactory 创建。这里用最小 modelFactory 桩注入 generateText。
  const makeModel = () => ({
    providerId: "p",
    modelId: "m",
    properties: { inputFormat: "text", supportsToolCall: true },
    // auxiliaryModelOptions 读 reasoningLevel.values[0] 与 maxOutputTokens.max。
    optionSpecs: {
      reasoningLevel: { values: ["low"] },
      maxOutputTokens: { max: 1024 },
    },
    bind: () => makeModel(),
    generateText: async (request) => {
      harness.modelCalls.push(request);
      if (harness.modelCalls.length === 1) {
        return {
          reasoning: [],
          text: "",
          toolCalls: [{ id: "w1", name: "Write", input: { file_path: targetPath, content: "fact" } }],
        };
      }
      return { reasoning: [], text: "done", toolCalls: [] };
    },
  });
  // modelFactory 是函数（createRuntimeModel 直调），不是对象。
  harness.runtime.modelFactory = () => makeModel();
  return targetPath;
}

test("门槛：transcript 不足 5 个新于上次整理 → 不跑模型、不拿锁", async () => {
  const harness = createHarness({
    sessions: [session("s1"), session("s2"), session("s3")],
    transcriptMtimes: {
      "/rollout/model-io-s1.jsonl": Date.now(),
      "/rollout/model-io-s2.jsonl": Date.now(),
      "/rollout/model-io-s3.jsonl": Date.now(),
    },
  });
  installWritingModel(harness, harness.memoryRoot);
  await runProjectMemoryDream(harness.runtime, { traceContext: { traceId: "t", spanId: "s", attributes: {} } });
  assert.equal(harness.modelCalls.length, 0);
  assert.ok(harness.telemetryEvents.some((event) => event.kind === "completed"));
  assert.equal(consumePendingProjectMemoryUpdate(harness.runtime), undefined);
});

test("时机 gate：24h 内整理过 → skip，零模型请求", async () => {
  const memoryRoot = await temporaryDirectory();
  // 新鲜锁 = 上次整理在 1h 前。
  await acquireDreamLock({ memoryRoot, pid: process.pid });
  const harness = createHarness({
    memoryRoot,
    workspaceRoot: memoryRoot,
    sessions: Array.from({ length: 6 }, (_, index) => session(`s${index}`, { directory: memoryRoot })),
    transcriptMtimes: Object.fromEntries(
      Array.from({ length: 6 }, (_, index) => [`/rollout/model-io-s${index}.jsonl`, Date.now()]),
    ),
  });
  installWritingModel(harness, memoryRoot);
  await runProjectMemoryDream(harness.runtime, { traceContext: { traceId: "t", spanId: "s", attributes: {} } });
  assert.equal(harness.modelCalls.length, 0);
});

test("锁竞争：他人新鲜持锁 → 不跑模型", async () => {
  const memoryRoot = await temporaryDirectory();
  const workspaceRoot = await temporaryDirectory();
  // 把锁 mtime 拨到 25h 前（过时机 gate），但 pid 存活且 mtime 新鲜度由 acquire 内部用真实时间判——
  // 先拿锁（真实墙钟新鲜），再让 dream 的时机 gate 通过：lastConsolidatedAt 读的是锁 mtime，
  // 所以这里改为「锁新鲜 → 时机 gate 直接 skip」与上一用例重合；锁竞争路径用 nowMs 注入验证：
  // dream 用 runtime.now()，把 now 拨到 25h 后使 gate 通过，而锁 mtime 仍是真实新鲜 → acquire 拒。
  await acquireDreamLock({ memoryRoot, pid: process.pid });
  const harness = createHarness({
    memoryRoot,
    workspaceRoot,
    nowMs: Date.now() + 25 * HOUR,
    sessions: Array.from({ length: 6 }, (_, index) => session(`s${index}`, { directory: workspaceRoot })),
    transcriptMtimes: Object.fromEntries(
      Array.from({ length: 6 }, (_, index) => [`/rollout/model-io-s${index}.jsonl`, Date.now() + 25 * HOUR]),
    ),
  });
  installWritingModel(harness, memoryRoot);
  await runProjectMemoryDream(harness.runtime, { traceContext: { traceId: "t", spanId: "s", attributes: {} } });
  assert.equal(harness.modelCalls.length, 0);
  // 锁内容仍是原 pid（未被抢）。
  assert.equal((await readFile(join(memoryRoot, ".consolidate-lock"), "utf8")).trim(), String(process.pid));
});

test("memory 停用 / 远程 / 端口缺失 → 直接返回，零副作用", async () => {
  const disabled = createHarness();
  disabled.runtime.config.memory.enabled = false;
  installWritingModel(disabled, disabled.memoryRoot);
  await runProjectMemoryDream(disabled.runtime, { traceContext: { traceId: "t", spanId: "s", attributes: {} } });
  assert.equal(disabled.modelCalls.length, 0);

  const remote = createHarness();
  remote.runtime.isRemoteWorkspace = () => true;
  installWritingModel(remote, remote.memoryRoot);
  await runProjectMemoryDream(remote.runtime, { traceContext: { traceId: "t", spanId: "s", attributes: {} } });
  assert.equal(remote.modelCalls.length, 0);

  const noStore = createHarness();
  noStore.runtime.sessionStore = undefined;
  installWritingModel(noStore, noStore.memoryRoot);
  await runProjectMemoryDream(noStore.runtime, { traceContext: { traceId: "t", spanId: "s", attributes: {} } });
  assert.equal(noStore.modelCalls.length, 0);
});
test("成功路径：≥5 新 transcript + 过 gate → 跑循环、Write 触碰 → pendingMemoryUpdate + readFileState 失效", async () => {
  const workspaceRoot = await temporaryDirectory();
  const cliStorageRoot = await temporaryDirectory();
  const modelIoDir = await temporaryDirectory();
  // resolveEnabledProjectMemoryRoot 按 cliStorageRoot + workspaceIdentity 派生 memoryRoot；
  // 用真实目录让 Write 工具能落盘。
  const identity = "dream-success";
  const sessions = Array.from({ length: 6 }, (_, index) =>
    session(`s${index}`, { directory: workspaceRoot, workspaceID: identity }),
  );
  const nowMs = Date.now();
  const transcriptMtimes = Object.fromEntries(
    sessions.map((item) => [join(modelIoDir, `model-io-${item.id}.jsonl`), nowMs]),
  );
  // 真实 transcript 文件（stat 走真实 fs）。
  for (const item of sessions) {
    await writeFile(join(modelIoDir, `model-io-${item.id}.jsonl`), "{}\n", "utf8");
  }
  const registry = createToolRegistry();
  registerBuiltInTools(registry, {});
  const harness = createHarness({
    cliStorageRoot,
    workspaceRoot,
    modelIoDir,
    nowMs,
    sessions,
    transcriptMtimes,
  });
  harness.runtime.config.memory.workspaceIdentity = identity;
  harness.runtime.fileSystemPort = createNodeFileSystemAdapter();
  harness.runtime.registry = registry;
  // memory 策略 gate 按 tools catalog 判定（catalog miss 即拒）；getTools 必须返回真实目录。
  harness.runtime.getTools = () =>
    registry.list().map((name) => {
      const entry = registry.get(name);
      return {
        name,
        description: entry?.metadata?.description ?? "",
        inputSchema: entry?.inputSchema ?? { type: "object" },
        ...(entry?.metadata?.sideEffectScope
          ? { sideEffectScope: entry.metadata.sideEffectScope }
          : {}),
      };
    });
  // memoryRoot 由 resolveEnabledProjectMemoryRoot 派生；先算出来再装模型。
  const { resolveProjectMemoryRoot } = await import("../packages/core/src/memory/project-root.ts");
  const memoryRoot = resolveProjectMemoryRoot({ cliStorageRoot, workspaceIdentity: identity, workspacePath: workspaceRoot });
  await mkdir(memoryRoot, { recursive: true });
  const targetPath = installWritingModel(harness, memoryRoot);
  // 预置 Read 状态：dream 改盘后应被失效。
  harness.runtime.readFileState.set(createReadFileStateKey(targetPath, undefined, undefined), {
    path: targetPath,
    content: "old",
    mtimeMs: 1,
    offset: 1,
    readAt: new Date(1),
  });
  await runProjectMemoryDream(harness.runtime, { traceContext: { traceId: "t", spanId: "s", attributes: {} } });
  assert.ok(harness.modelCalls.length >= 1, "应至少一次模型请求");
  const failed = harness.telemetryEvents.find((event) => event.kind === "failed");
  assert.equal(failed, undefined, failed ? `dream 失败：${String(failed.error?.stack ?? failed.error).slice(0, 400)}` : "");
  // pendingMemoryUpdate 是 runtime 只读 getter（sidecar owner），port 只暴露 take/set。
  const update = harness.runtime.pendingMemoryUpdate;
  assert.ok(update, "Write 触碰应产生 pendingMemoryUpdate");
  assert.ok(update.paths.includes(targetPath));
  assert.equal(update.source, "dream");
  // readFileState 对应条目已失效。
  assert.equal(harness.runtime.readFileState.has(createReadFileStateKey(targetPath, undefined, undefined)), false);
  // 消费后清空。
  const entry = consumePendingProjectMemoryUpdate(harness.runtime);
  assert.ok(entry.content.includes("consolidated"));
  assert.equal(consumePendingProjectMemoryUpdate(harness.runtime), undefined);
});
