// Dream 时机/锁/触碰路径/会话选择/更新消费（apps/acode-cli/specs/memory-dream.md §4）。
// 来源：测试场景移植自 zai-org/ZCode v4.0.0（Apache-2.0），vitest→node:test 改写；
// 集成执行用例按 ACode 桩件约定重写（无 createTestAgentRuntime 基建）。
// Modified by ACode: test runner rewritten to node:test; lock/timing/path tests use real tmp dirs.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, stat, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import {
  acquireDreamLock,
  buildMemoryDreamPrompt,
  collectDreamTouchedPaths,
  evaluateAutoDreamTiming,
  readDreamLastConsolidatedAt,
  restoreDreamLockAfterFailure,
} from "../src/memory/dream.js";
import {
  consumePendingProjectMemoryUpdate,
  selectProjectDreamSessions,
} from "../src/runtime/helpers/project-memory-dream.js";
import { initializeRuntimeSidecar, getRuntimeSidecarPort } from "../src/runtime/runtime-sidecar.js";
import type { SessionInfo } from "@acode/contracts";

const NOW = 1_700_000_000_000;
const HOUR = 60 * 60 * 1000;
const WORKSPACE = join(tmpdir(), "dream-workspace");

const tmpDirs: string[] = [];
async function temporaryDirectory(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "acode-dream-test-"));
  tmpDirs.push(dir);
  return dir;
}
after(async () => {
  await Promise.all(tmpDirs.map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("evaluateAutoDreamTiming", () => {
  it("24h 内 skip(minimum-interval)；扫描 10min 节流；过期 scan", () => {
    assert.deepEqual(
      evaluateAutoDreamTiming({ lastConsolidatedAtMs: NOW - HOUR, lastScanAtMs: 0, nowMs: NOW }),
      { decision: "skip", reason: "minimum-interval" },
    );
    assert.deepEqual(
      evaluateAutoDreamTiming({
        lastConsolidatedAtMs: NOW - 25 * HOUR,
        lastScanAtMs: NOW - 5 * 60 * 1000,
        nowMs: NOW,
      }),
      { decision: "skip", reason: "scan-throttled" },
    );
    assert.deepEqual(
      evaluateAutoDreamTiming({
        lastConsolidatedAtMs: NOW - 25 * HOUR,
        lastScanAtMs: NOW - 11 * 60 * 1000,
        nowMs: NOW,
      }),
      { decision: "scan" },
    );
  });
});

describe("dream lock", () => {
  it("无锁时拿锁返回 0；新鲜 + 活 pid 拒；过期可抢", async () => {
    const memoryRoot = await temporaryDirectory();
    assert.equal(await readDreamLastConsolidatedAt(memoryRoot), 0);
    const first = await acquireDreamLock({ memoryRoot, nowMs: NOW, pid: process.pid });
    assert.equal(first, 0);
    // 新鲜且 pid 存活 → 他人持有（锁 mtime 是真实墙钟，nowMs 用真实时间比较）。
    const realNow = Date.now();
    assert.equal(await acquireDreamLock({ memoryRoot, nowMs: realNow + 1000, pid: process.pid + 1 }), null);
    // 过期（>1h）→ 可抢，返回先前 mtime。把锁 mtime 拨到 2h 前模拟过期。
    const lockPath = join(memoryRoot, ".consolidate-lock");
    const staleSeconds = (realNow - 2 * HOUR) / 1000;
    await utimes(lockPath, staleSeconds, staleSeconds);
    const prior = await readDreamLastConsolidatedAt(memoryRoot);
    const stolen = await acquireDreamLock({ memoryRoot, nowMs: realNow, pid: process.pid });
    assert.ok(stolen !== null);
    assert.ok(Math.abs(stolen! - prior) < 2000);
  });

  it("write-readback 定所有权：读回 pid 不符即放弃", async () => {
    const memoryRoot = await temporaryDirectory();
    // 模拟竞争：拿锁后立即把锁内容改成别的 pid，再拿锁应读到他人 pid（新鲜+活）拒绝。
    await acquireDreamLock({ memoryRoot, nowMs: NOW, pid: process.pid });
    // 他人 pid 必须确定存活：spawn 短命子进程取真实 pid。不能假设 process.pid + 2
    // 恰好是活进程——isLiveProcess 用 kill(pid, 0) 探活，CI Linux 容器 pid 空间稀疏时
    // pid+2 常无人持有 → 走「死主可抢」分支返回 priorMtimeMs，断言 null 失败
    // （run 48786771450 实测；Windows 本地凑巧 pid+2 活，掩盖了假设）。
    const other = spawn(process.execPath, ["-e", "setTimeout(() => {}, 10000)"], { stdio: "ignore" });
    try {
      await writeFile(join(memoryRoot, ".consolidate-lock"), String(other.pid), "utf8");
      const now = Date.now();
      await utimes(join(memoryRoot, ".consolidate-lock"), now / 1000, now / 1000);
      assert.equal(await acquireDreamLock({ memoryRoot, pid: process.pid }), null);
    } finally {
      other.kill();
    }
  });

  it("失败恢复：priorMtime=0 删锁；否则回拨 mtime", async () => {
    const memoryRoot = await temporaryDirectory();
    await acquireDreamLock({ memoryRoot, nowMs: NOW, pid: process.pid });
    await restoreDreamLockAfterFailure({ memoryRoot, priorMtimeMs: 0 });
    await assert.rejects(stat(join(memoryRoot, ".consolidate-lock")));

    const priorMs = NOW - 3 * HOUR;
    await acquireDreamLock({ memoryRoot, nowMs: NOW, pid: process.pid });
    await restoreDreamLockAfterFailure({ memoryRoot, priorMtimeMs: priorMs });
    const restored = await stat(join(memoryRoot, ".consolidate-lock"));
    assert.ok(Math.abs(restored.mtimeMs - priorMs) < 2000);
    assert.equal((await readFile(join(memoryRoot, ".consolidate-lock"), "utf8")).trim(), "");
  });
});

describe("collectDreamTouchedPaths", () => {
  const memoryRoot = join(WORKSPACE, "memory");
  const base = { rootDir: memoryRoot, workingDirectory: WORKSPACE, workspaceRoot: WORKSPACE };

  it("Write/Edit 的记忆目录内 .md 计入；目录外与非 .md 拒", () => {
    const paths = new Set<string>();
    collectDreamTouchedPaths(paths, {
      ...base,
      toolCall: { id: "1", name: "Write", input: { file_path: join(memoryRoot, "fact.md") } },
    });
    collectDreamTouchedPaths(paths, {
      ...base,
      toolCall: { id: "2", name: "Edit", input: { file_path: join(memoryRoot, "sub", "x.md") } },
    });
    collectDreamTouchedPaths(paths, {
      ...base,
      toolCall: { id: "3", name: "Write", input: { file_path: join(WORKSPACE, "outside.md") } },
    });
    collectDreamTouchedPaths(paths, {
      ...base,
      toolCall: { id: "4", name: "Write", input: { file_path: join(memoryRoot, "code.ts") } },
    });
    assert.deepEqual([...paths].sort(), [join(memoryRoot, "fact.md"), join(memoryRoot, "sub", "x.md")].sort());
  });

  it("Bash rm 的记忆目录内 .md 计入；旗标与其它命令忽略", () => {
    const paths = new Set<string>();
    collectDreamTouchedPaths(paths, {
      ...base,
      toolCall: {
        id: "5",
        name: "Bash",
        input: { command: `rm -- ${join(memoryRoot, "old.md")} -f ${join(memoryRoot, "gone.md")}` },
      },
    });
    collectDreamTouchedPaths(paths, {
      ...base,
      toolCall: { id: "6", name: "Bash", input: { command: `ls ${memoryRoot}` } },
    });
    assert.deepEqual([...paths].sort(), [join(memoryRoot, "old.md"), join(memoryRoot, "gone.md")].sort());
  });
});

describe("selectProjectDreamSessions", () => {
  function session(id: string, overrides: Partial<SessionInfo> = {}): SessionInfo {
    return {
      id,
      projectID: "p",
      taskType: "interactive",
      slug: id,
      directory: WORKSPACE,
      title: id,
      version: "1",
      time: { created: NOW, updated: NOW },
      ...overrides,
    } as SessionInfo;
  }

  it("identity 路：同 workspaceID、Main 等价 taskType、排除当前；recency 留给 transcript mtime", () => {
    const identity = "remote:opaque";
    const sessions = [
      session("one", { workspaceID: identity }),
      session("two", { taskType: "fork", workspaceID: identity }),
      session("child", { taskType: "subagent_child", workspaceID: identity }),
      session("other", { workspaceID: "remote:other" }),
      session("old", { workspaceID: identity }),
      session("current", { workspaceID: identity }),
    ];
    assert.deepEqual(
      selectProjectDreamSessions({
        currentSessionId: "current" as SessionInfo["id"],
        sessions,
        workspacePath: WORKSPACE,
        workspaceIdentity: identity,
      }).map((item) => item.id),
      ["one", "two", "old"],
    );
  });

  it("目录路：无 identity 按 resolve(directory) 匹配", () => {
    const sessions = [
      session("here", { directory: WORKSPACE }),
      session("elsewhere", { directory: join(tmpdir(), "other-workspace") }),
    ];
    assert.deepEqual(
      selectProjectDreamSessions({
        currentSessionId: "current" as SessionInfo["id"],
        sessions,
        workspacePath: WORKSPACE,
      }).map((item) => item.id),
      ["here"],
    );
  });
});

describe("pendingMemoryUpdate 消费", () => {
  it("取出即消费；reminder 正文含 stale 提示与 ambient 指引", () => {
    const runtime = {} as never;
    initializeRuntimeSidecar(runtime);
    const sidecar = getRuntimeSidecarPort(runtime);
    assert.equal(consumePendingProjectMemoryUpdate(runtime), undefined);
    sidecar.setPendingMemoryUpdate({
      inContextPaths: ["/memory/MEMORY.md"],
      paths: ["/memory/MEMORY.md", "/memory/fact.md"],
      source: "dream",
      summary: "consolidated 2 memory files",
    });
    const entry = consumePendingProjectMemoryUpdate(runtime)!;
    assert.equal(entry.kind, "attachment");
    assert.ok(entry.content.includes("Background memory consolidation updated"));
    assert.ok(entry.content.includes("now stale relative to disk"));
    assert.ok(entry.content.includes("ambient context"));
    assert.equal(entry.metadata?.source, "memory_update");
    // 第二次消费为空。
    assert.equal(consumePendingProjectMemoryUpdate(runtime), undefined);
  });

  it("setPendingMemoryUpdate 覆盖旧值（同 turn 保留新的）", () => {
    const runtime = {} as never;
    initializeRuntimeSidecar(runtime);
    const sidecar = getRuntimeSidecarPort(runtime);
    sidecar.setPendingMemoryUpdate({ inContextPaths: [], paths: ["/a.md"], source: "dream", summary: "old" });
    sidecar.setPendingMemoryUpdate({ inContextPaths: [], paths: ["/b.md"], source: "dream", summary: "new" });
    const entry = consumePendingProjectMemoryUpdate(runtime)!;
    assert.ok(entry.content.includes("new"));
    assert.ok(!entry.content.includes("old"));
  });
});

describe("buildMemoryDreamPrompt", () => {
  it("四阶段与工具约束在场；会话清单逐条列出；无上游 logs//CLAUDE.md 段（ACode 适配）", () => {
    const prompt = buildMemoryDreamPrompt({
      memoryRoot: "/memory",
      sessionIds: ["s1", "s2"],
      transcriptRoot: "/rollout",
    });
    for (const marker of ["Phase 1", "Phase 2", "Phase 3", "Phase 4", "Tool constraints", "- s1", "- s2"]) {
      assert.ok(prompt.includes(marker), marker);
    }
    assert.ok(!prompt.includes("CLAUDE.md"));
    assert.ok(!prompt.includes("logs/"));
  });
});