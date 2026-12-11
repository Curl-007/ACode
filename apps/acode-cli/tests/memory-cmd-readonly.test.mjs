// Memory agent loop 的 cmd.exe 只读分流（apps/acode-cli/specs/bash-cmd-readonly-policy.md §3 场景 6/7）。
// 驱动真实 runMemoryAgentLoop + evaluateMemoryAgentToolPolicy；host 注入模拟 win32。
// 本文件为 ACode 自撰测试，场景依据移植 spec；随 bash-cmd-readonly-policy 台账条目登记。
import assert from "node:assert/strict";
import { test } from "node:test";

const { runMemoryAgentLoop } = await import("../packages/core/src/memory/memory-agent-loop.ts");
const { setCmdReadonlyHostForTest } = await import(
  "../packages/core/src/tool/handlers/bash-cmd-readonly-policy.ts"
);

const CMD_PATH = String.raw`C:\Windows\System32\cmd.exe`;
const SYSTEM_ROOT = String.raw`C:\Windows`;
const FAKE_REALPATHS = new Map(
  [
    [SYSTEM_ROOT, SYSTEM_ROOT],
    [CMD_PATH, CMD_PATH],
  ].map(([p, r]) => [p.toLowerCase(), r]),
);
const WINDOWS_HOST = {
  platform: "win32",
  env: {
    ComSpec: CMD_PATH,
    SystemRoot: SYSTEM_ROOT,
    PATH: String.raw`C:\Windows\System32`,
    PATHEXT: ".COM;.EXE;.BAT;.CMD",
  },
  realpath: (path) => FAKE_REALPATHS.get(path.toLowerCase()),
};
const CMD_SELECTION = { dialect: "cmd", display: { name: "CMD" }, id: "cmd", path: CMD_PATH, source: "user-config" };

/** 最小模型桩：首轮发一个 Bash 调用，次轮收尾；executeTool 记录被执行的命令。 */
async function runWithBash(command, bashShellSelection, paths = {}) {
  const executed = [];
  let calls = 0;
  const model = {
    providerId: "p",
    modelId: "m",
    properties: { inputFormat: "text", supportsToolCall: true },
    optionSpecs: { reasoningLevel: { values: ["low"] }, maxOutputTokens: { max: 1024 } },
    bind: function () { return this; },
    generateText: async () => {
      calls++;
      if (calls === 1) return { reasoning: [], text: "", toolCalls: [{ id: "b1", name: "Bash", input: { command } }] };
      return { reasoning: [], text: "done", toolCalls: [] };
    },
  };
  const result = await runMemoryAgentLoop({
    bashShellSelection,
    executeTool: async (toolCall) => {
      executed.push(toolCall.input?.command);
      return { content: [{ text: "ok", type: "text" }], isError: false };
    },
    maxTurns: 3,
    messages: [{ role: "user", content: "run" }],
    model,
    rootDir: paths.rootDir ?? String.raw`C:\ws\memory`,
    tools: [{ name: "Bash", description: "shell", inputSchema: { type: "object" } }],
    workingDirectory: paths.workingDirectory ?? String.raw`C:\ws`,
    workspaceRoot: paths.workspaceRoot ?? String.raw`C:\ws`,
  });
  return { executed, result };
}

test("cmd 下只读白名单（dir）放行执行", async () => {
  setCmdReadonlyHostForTest(WINDOWS_HOST);
  try {
    const { executed } = await runWithBash("dir", CMD_SELECTION);
    assert.deepEqual(executed, ["dir"]);
  } finally {
    setCmdReadonlyHostForTest(undefined);
  }
});

test("cmd 下 `type # & python x.py` 拒绝执行（Bash AST 会误放）", async () => {
  setCmdReadonlyHostForTest(WINDOWS_HOST);
  try {
    const { executed } = await runWithBash(String.raw`type # & python x.py`, CMD_SELECTION);
    assert.deepEqual(executed, []);
  } finally {
    setCmdReadonlyHostForTest(undefined);
  }
});

test("cmd 下 rm .md 拒绝（Bash AST 证明不了 cmd 单命令）", async () => {
  setCmdReadonlyHostForTest(WINDOWS_HOST);
  try {
    const { executed } = await runWithBash(String.raw`rm C:\ws\memory\fact.md`, CMD_SELECTION);
    assert.deepEqual(executed, []);
  } finally {
    setCmdReadonlyHostForTest(undefined);
  }
});

test("POSIX legacy-shell 维持 Bash AST 判定（rm .md 在记忆目录内放行）", async () => {
  setCmdReadonlyHostForTest({ platform: "linux", env: { PATH: "/usr/bin:/bin" } });
  try {
    const legacy = { dialect: "legacy-shell", display: { name: "system shell" }, source: "legacy-fallback" };
    // POSIX 场景的路径参数必须与命令同语义（绝对 POSIX 路径）：mixed 场景（POSIX host +
    // Windows rootDir）在 Linux 的 posix 路径解析下 rootDir 是相对路径，containment 必然
    // 失败——此前本地 Windows 全量测试凑巧走 win32 resolve 通过，CI Linux 暴露
    // （run 48776814826）。
    const { executed } = await runWithBash("rm /ws/memory/fact.md", legacy, {
      rootDir: "/ws/memory",
      workingDirectory: "/ws",
      workspaceRoot: "/ws",
    });
    assert.deepEqual(executed, ["rm /ws/memory/fact.md"]);
  } finally {
    setCmdReadonlyHostForTest(undefined);
  }
});