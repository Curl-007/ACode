// B1-d 插件项目与交互控制（spec: apps/acode-cli/specs/extension-host-port.md §17.4/§17.12）。
// 覆盖：插件项目按目录找、没有就建、同一插件并发只建一次、没有 dataPath 时不可用；
// 完全访问的三态、会话范围检查、交互选项校验、stale 不发命令、CAS 切换与 unchanged。
import { test } from "node:test";
import assert from "node:assert/strict";
import { normalize, join } from "node:path";
import { tmpdir } from "node:os";
import { createPluginProjects } from "../src/extensions/pluginProjects.js";
import { createSessionControls } from "../src/extensions/sessionControls.js";

const nullLogger = { info() {}, warn() {}, debug() {}, error() {} };
// dataPath 放 tmpdir 下：根级 /data 在 CI Linux 容器不可写（EACCES，run 48798305153 实测；
// Windows 本地把 /data 解析成当前盘符根目录恰好可写，掩盖了假设）。
const dataPath = join(tmpdir(), "acode-plugin-projects-test", "acme");
const workspace = normalize(`${dataPath}/workspace`);

function project(overrides = {}) {
  return {
    id: "proj-1",
    hostId: "local",
    name: "Acme",
    nameOverridden: false,
    roots: [{ rootPath: workspace, position: 0, isPrimary: true }],
    position: 0,
    pinned: false,
    deleted: false,
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  };
}

function projectsDeps(options = {}) {
  const saved = [];
  let stored = options.stored ?? [];
  const deps = {
    // 与生产装配一致：项目服务用 thunk 惰性取（对象引用会在装配期触发 const TDZ）。
    projects: () => ({
      readProjects: async () => stored,
      saveProject: async (input) => {
        saved.push(input);
        const created = project({ id: "proj-new", name: input.name });
        stored = [...stored, created];
        return created;
      },
    }),
    plugin: (pluginId) =>
      pluginId === "acme" ? { name: "Acme", dataPath } : null,
    sourceServerId: () => "local",
    logger: nullLogger,
  };
  return { deps, saved };
}

test("插件项目：已有目录匹配的项目直接复用，不新建", async () => {
  const { deps, saved } = projectsDeps({ stored: [project()] });
  const projects = createPluginProjects(deps);
  assert.deepEqual(await projects.ensure("acme"), {
    kind: "app",
    projectId: "proj-1",
    sourceServerId: "local",
  });
  assert.equal(saved.length, 0);
});

test("插件项目：没有项目时按插件名新建，目录就是 dataPath/workspace", async () => {
  const { deps, saved } = projectsDeps();
  const projects = createPluginProjects(deps);
  const ref = await projects.ensure("acme");
  assert.equal(ref.projectId, "proj-new");
  assert.equal(saved.length, 1);
  assert.deepEqual(saved[0], { name: "Acme", roots: [workspace], primaryRoot: workspace });
});

test("插件项目：同一插件并发 ensure 只新建一次", async () => {
  const { deps, saved } = projectsDeps();
  const projects = createPluginProjects(deps);
  const [a, b] = await Promise.all([projects.ensure("acme"), projects.ensure("acme")]);
  assert.equal(a.projectId, b.projectId);
  assert.equal(saved.length, 1);
});

test("插件项目：没有 dataPath 时 ensure 报 unavailable，projectIds 为空集合", async () => {
  const { deps } = projectsDeps();
  const projects = createPluginProjects({ ...deps, plugin: () => ({ name: "Acme" }) });
  await assert.rejects(projects.ensure("acme"), /data path is unavailable/);
  assert.equal((await projects.projectIds("acme")).size, 0);
});

test("插件项目：projectIds 只读不建，按目录匹配且排除已删除项目", async () => {
  const { deps, saved } = projectsDeps({
    stored: [project(), project({ id: "proj-del", deleted: true })],
  });
  const projects = createPluginProjects(deps);
  const ids = await projects.projectIds("acme");
  assert.deepEqual([...ids], ["proj-1"]);
  assert.equal(saved.length, 0);
});

// ── 交互控制 ──

const interaction = {
  interactionId: "int-1",
  kind: "permission",
  payload: {
    kind: "permission",
    options: [
      { optionId: "allow", kind: "allowOnce" },
      { optionId: "deny", kind: "deny" },
    ],
    fullAccessOption: { optionId: "fullAccess" },
  },
};

function controlsDeps(options = {}) {
  const commands = [];
  const ack = options.ack ?? { commandId: "c", status: "accepted", revisionAtDecision: 1 };
  const deps = {
    agent: {
      sendConversationCommandV4: async () => {
        commands.push("sent");
        return ack;
      },
    },
    reads: {
      readInteractions: async () => ({
        target: { workspacePath: "/w", sessionId: "sess_1" },
        event: {
          sessionId: "sess_1",
          logEpoch: "e",
          revision: 1,
          mode: options.mode ?? "build",
          interactions: options.interactions ?? [interaction],
        },
      }),
    },
    sessions: {
      run: async (_call, _capability, invoke) =>
        invoke({ callerId: "extension:acme" }, { createSession: async () => ({}) }),
    },
    pluginProjects: { projectIds: async () => new Set(["proj-1"]) },
    fullAccess: () => options.fullAccess ?? "granted",
    logger: nullLogger,
  };
  return { deps, commands };
}

const call = { pluginId: "acme", gen: 1 };

test("交互：会话不在插件项目里时 forbidden", async () => {
  const { deps } = controlsDeps();
  const controls = createSessionControls({ ...deps, pluginProjects: { projectIds: async () => new Set() } });
  await assert.rejects(controls.assertScope("acme", { project: { projectId: "other" } }), /only available/);
});

test("完全访问三态：没声明报 not-declared，没授予报 not-granted", () => {
  const { deps } = controlsDeps({ fullAccess: "not-declared" });
  assert.throws(() => createSessionControls(deps).assertFullAccess("acme"), /declare it/);
  const granted = createSessionControls({ ...controlsDeps({ fullAccess: "not-granted" }).deps });
  assert.throws(() => granted.assertFullAccess("acme"), /not granted/);
  assert.doesNotThrow(() => createSessionControls(deps2()).assertFullAccess("acme"));
});

function deps2() {
  return controlsDeps().deps;
}

test("交互：交互不在当前快照里返回 stale，不发命令", async () => {
  const { deps, commands } = controlsDeps({ interactions: [] });
  const controls = createSessionControls(deps);
  assert.deepEqual(
    await controls.resolveInteraction(call, { sessionId: "sess_1", interactionId: "gone", answer: {} }),
    { status: "stale" },
  );
  assert.equal(commands.length, 0);
});

test("交互：optionId 不属于该交互时 invalid-input", async () => {
  const { deps } = controlsDeps();
  const controls = createSessionControls(deps);
  await assert.rejects(
    controls.resolveInteraction(call, {
      sessionId: "sess_1",
      interactionId: "int-1",
      answer: { optionId: "nope" },
    }),
    /must be one of the interaction's options/,
  );
});

test("交互：合法选项发命令并返回 accepted", async () => {
  const { deps, commands } = controlsDeps();
  const controls = createSessionControls(deps);
  assert.deepEqual(
    await controls.resolveInteraction(call, {
      sessionId: "sess_1",
      interactionId: "int-1",
      answer: { optionId: "allow" },
    }),
    { status: "accepted" },
  );
  assert.equal(commands.length, 1);
});

test("切换模式：当前已是目标值返回 unchanged，不发命令", async () => {
  const { deps, commands } = controlsDeps({ mode: "guarded" });
  const controls = createSessionControls(deps);
  assert.deepEqual(
    await controls.setPermissionMode(call, { sessionId: "sess_1", mode: "guarded" }),
    { status: "unchanged" },
  );
  assert.equal(commands.length, 0);
});
