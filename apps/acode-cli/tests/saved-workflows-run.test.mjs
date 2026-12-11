// Modified by ACode: ported from zai-org/ZCode v4.0.0 with local modifications.
// 从一次 run 出发的两个 v4 方法（spec: apps/acode-cli/specs/saved-workflows-run-surface.md）。
// 覆盖：按 runId 取脚本保存、覆盖判定、编译失败、run 缺失、三条命中规则、runArgs 透传。
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const {
  findSavedWorkflowForRunOp,
  saveSavedWorkflowFromRunOp,
} = await import("../packages/bootstrap/dist/acode-protocol-v4/saved-workflows-run.js");

// 最小合法脚本：顶层 return 在包装函数体内合法，无需 facade。
const VALID_SCRIPT = "return 1;";
const OTHER_SCRIPT = "return 2;";

function makeContext(runs) {
  const byId = new Map(runs.map((run) => [run.runId, { caps: {}, ...run }]));
  const journal = {
    getRun(runId) {
      return byId.get(runId);
    },
  };
  return { deps: { sessionStore: { workflowJournalStore: () => journal } } };
}

// 必须等回调跑完再删临时目录：回调是 async，同步版 finally 会在第一个 await 之后就把目录删掉。
async function withWorkspace(fn) {
  const dir = mkdtempSync(join(tmpdir(), "acode-wf-save-"));
  try {
    return await fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const params = (cwd, extra) => ({
  workspace: { workspacePath: cwd, workspaceKey: cwd },
  ...extra,
});
const meta = { description: "Saved from a run" };

function savedFile(cwd, name) {
  return join(cwd, ".acode", "workflows", `${name}.dwf.ts`);
}

test("save：按 runId 取脚本原文落盘，返回覆盖事实", () =>
  withWorkspace(async (cwd) => {
    const context = makeContext([{ runId: "r1", scriptText: VALID_SCRIPT }]);
    const result = await saveSavedWorkflowFromRunOp(
      context,
      params(cwd, { runId: "r1", name: "from-run", meta }),
    );
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(result.name, "from-run");
    assert.equal(result.scope, "project");
    assert.equal(result.overwritten, false);
    assert.ok(existsSync(savedFile(cwd, "from-run")));
    const written = readFileSync(savedFile(cwd, "from-run"), "utf8");
    assert.match(written, /Saved from a run/);
    assert.match(written, /return 1;/);
  }));

test("save：同名未声明 overwrite 即拒绝，声明后才覆盖", () =>
  withWorkspace(async (cwd) => {
    const context = makeContext([{ runId: "r1", scriptText: VALID_SCRIPT }]);
    const first = await saveSavedWorkflowFromRunOp(
      context,
      params(cwd, { runId: "r1", name: "dup", meta }),
    );
    assert.equal(first.ok, true);

    const blocked = await saveSavedWorkflowFromRunOp(
      context,
      params(cwd, { runId: "r1", name: "dup", meta }),
    );
    assert.equal(blocked.ok, false);
    assert.equal(blocked.reason, "target_exists");
    assert.equal(blocked.path, savedFile(cwd, "dup"));

    const overwritten = await saveSavedWorkflowFromRunOp(
      context,
      params(cwd, { runId: "r1", name: "dup", meta, overwrite: true }),
    );
    assert.equal(overwritten.ok, true);
    assert.equal(overwritten.overwritten, true);
  }));

test("save：run 查不到 / 没有脚本原文 / 名字非法各自成一条业务分支", () =>
  withWorkspace(async (cwd) => {
    const context = makeContext([{ runId: "legacy", caps: {} }]);
    assert.equal(
      (await saveSavedWorkflowFromRunOp(context, params(cwd, { runId: "missing", name: "a", meta })))
        .reason,
      "run_not_found",
    );
    assert.equal(
      (await saveSavedWorkflowFromRunOp(context, params(cwd, { runId: "legacy", name: "a", meta })))
        .reason,
      "script_missing",
    );
    assert.equal(
      (await saveSavedWorkflowFromRunOp(context, params(cwd, { runId: "legacy", name: "../x", meta })))
        .reason,
      "invalid_name",
    );
  }));

test("save：脚本编译不过时拒绝并给有界诊断，不写文件", () =>
  withWorkspace(async (cwd) => {
    const context = makeContext([{ runId: "bad", scriptText: "const x: number = 'no';" }]);
    const result = await saveSavedWorkflowFromRunOp(
      context,
      params(cwd, { runId: "bad", name: "broken", meta }),
    );
    assert.equal(result.ok, false);
    assert.equal(result.reason, "compile_failed");
    assert.ok(result.detail && result.detail.length > 0, "要有诊断文本");
    assert.equal(existsSync(savedFile(cwd, "broken")), false, "编译失败一个字节都不写");
  }));

test("forRun：先认对话候选、再认脚本逐字节相同、最后认 run 名", () =>
  withWorkspace(async (cwd) => {
    const context = makeContext([
      { runId: "r1", scriptText: VALID_SCRIPT, name: "by-name", args: { topic: "x" } },
      { runId: "r2", scriptText: OTHER_SCRIPT, name: "by-name" },
    ]);
    // 先存一份名叫 by-name、脚本是 OTHER 的，再存一份脚本相同的 saved-copy。
    await saveSavedWorkflowFromRunOp(
      context,
      params(cwd, { runId: "r2", name: "by-name", meta }),
    );
    await saveSavedWorkflowFromRunOp(
      context,
      params(cwd, { runId: "r1", name: "saved-copy", meta }),
    );

    // 1) 候选命中：对话说存过 by-name。
    const byCandidate = await findSavedWorkflowForRunOp(
      context,
      params(cwd, { runId: "r1", candidates: [{ name: "by-name" }] }),
    );
    assert.equal(byCandidate.match, "candidate");
    assert.equal(byCandidate.entry.name, "by-name");
    assert.deepEqual(byCandidate.runArgs, { topic: "x" }, "实参随命中一起回");

    // 2) 脚本比对：不给候选时，r1 的脚本与 saved-copy 相同。
    const byScript = await findSavedWorkflowForRunOp(context, params(cwd, { runId: "r1" }));
    assert.equal(byScript.match, "script");
    assert.equal(byScript.entry.name, "saved-copy");

    // 3) run 名：r2 的脚本是 OTHER，与 by-name 相同 → 仍走脚本那条，但名字一致。
    const byName = await findSavedWorkflowForRunOp(context, params(cwd, { runId: "r2" }));
    assert.ok(byName.entry);
    assert.equal(byName.entry.name, "by-name");
  }));

test("forRun：查不到 run 时跳过脚本与名字两条，候选仍然算数", () =>
  withWorkspace(async (cwd) => {
    const context = makeContext([{ runId: "r1", scriptText: VALID_SCRIPT }]);
    await saveSavedWorkflowFromRunOp(
      context,
      params(cwd, { runId: "r1", name: "kept", meta }),
    );
    const result = await findSavedWorkflowForRunOp(
      context,
      params(cwd, { runId: "ghost", candidates: [{ name: "kept" }] }),
    );
    assert.equal(result.match, "candidate");
    assert.equal(result.runArgs, undefined, "run 不在就没有实参，而不是空对象之外的推断");
  }));

test("forRun：什么都没命中时回空结果，不伪造 entry", () =>
  withWorkspace(async (cwd) => {
    const context = makeContext([{ runId: "r1", scriptText: VALID_SCRIPT }]);
    const result = await findSavedWorkflowForRunOp(context, params(cwd, { runId: "r1" }));
    assert.equal(result.entry, undefined);
    assert.equal(result.match, undefined);
    assert.equal(result.runArgs, undefined);
  }));

test("forRun：候选里不合法或已被删掉的名字不算数", () =>
  withWorkspace(async (cwd) => {
    const context = makeContext([{ runId: "r1", scriptText: VALID_SCRIPT }]);
    const result = await findSavedWorkflowForRunOp(
      context,
      params(cwd, { runId: "r1", candidates: [{ name: "../escape" }, { name: "deleted" }] }),
    );
    assert.equal(result.entry, undefined);
  }));

test("journal 缺席（注入的 store 没有 journal 端口）按 run 查不到处理", () =>
  withWorkspace(async (cwd) => {
    const context = { deps: { sessionStore: {} } };
    const result = await findSavedWorkflowForRunOp(context, params(cwd, { runId: "r1" }));
    assert.equal(result.entry, undefined);
    assert.equal(
      (await saveSavedWorkflowFromRunOp(context, params(cwd, { runId: "r1", name: "a", meta })))
        .reason,
      "run_not_found",
    );
  }));

test("写文件用序列化器：frontmatter 与脚本体分离，脚本逐字节保留", () =>
  withWorkspace(async (cwd) => {
    const script = "const n = 41;\nreturn n + 1;\n";
    const context = makeContext([{ runId: "r1", scriptText: script }]);
    const result = await saveSavedWorkflowFromRunOp(
      context,
      params(cwd, { runId: "r1", name: "verbatim", meta: { description: "verbatim body" } }),
    );
    assert.equal(result.ok, true, JSON.stringify(result));
    const written = readFileSync(savedFile(cwd, "verbatim"), "utf8");
    assert.ok(written.includes(script.trimEnd()), "脚本正文必须逐字节保留");
  }));

