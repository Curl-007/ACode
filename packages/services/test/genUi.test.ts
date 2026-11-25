// B5-b Gen UI 服务测试（spec: apps/acode-cli/specs/mcp-apps-sandbox-port.md）。
// 覆盖：片段校验（拒整页）、路径围栏与符号链接拒绝、widget 状态读写/列表/容量、
// 沙箱准备（gen-ui 内容归属、初始状态转义、静态域 CSP）。
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assertGenUiFragment, readGenUiDocument } from "../src/gen-ui/adapters/files.js";
import { createGenUiStateStorage } from "../src/gen-ui/adapters/stateStorage.js";
import {
  GEN_UI_INITIAL_STATE_ELEMENT_ID,
  createGenUiService,
} from "../src/gen-ui/adapters/service.js";

const workspacePath = "/w";

async function withTempDir<T>(run: (dir: string) => Promise<T>): Promise<T> {
  const dir = mkdtempSync(join(tmpdir(), "acode-genui-test-"));
  return run(dir).finally(() => rmSync(dir, { recursive: true, force: true }));
}

test("片段校验：整页 HTML 被拒，片段通过，超限被拒", () => {
  assert.throws(() => assertGenUiFragment("<!doctype html><p>x</p>"), /fragment/);
  assert.throws(() => assertGenUiFragment("<html><body>x</body></html>"), /fragment/);
  assert.doesNotThrow(() => assertGenUiFragment("<div>x</div>"));
  assert.throws(() => assertGenUiFragment("x".repeat(5_000_001)), /5 MB/);
});

test("文档读取：只读输出根内、拒绝符号链接与越界", async () => {
  await withTempDir(async (dir) => {
    const root = join(dir, "out");
    mkdirSync(root, { recursive: true });
    const file = join(root, "chart-1.html");
    writeFileSync(file, "<div>ok</div>");
    const target = { workspacePath, sessionId: "s1", path: file };
    const document = await readGenUiDocument(target, root);
    assert.equal(document.html, "<div>ok</div>");

    // 越界。
    await assert.rejects(
      readGenUiDocument({ ...target, path: join(dir, "outside-1.html") }, root),
      /outside the host output directory/,
    );
    // 符号链接：Windows 建链接需要开发者模式/管理员权限，建不出来时跳过这一条（其余围栏仍验证）。
    const link = join(root, "link-1.html");
    try {
      symlinkSync(file, link);
      await assert.rejects(readGenUiDocument({ ...target, path: link }, root), /symbolic links/);
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code !== "EPERM" && code !== "EACCES") throw error;
    }
    // 整页内容被拒。
    const page = join(root, "page-1.html");
    writeFileSync(page, "<html><body>x</body></html>");
    await assert.rejects(readGenUiDocument({ ...target, path: page }, root), /fragment/);
  });
});

test("状态存储：读写往返、列表按更新时间排序、作用域隔离", async () => {
  await withTempDir(async (dir) => {
    const storage = createGenUiStateStorage(dir);
    const target = { workspacePath, sessionId: "s1", path: join(dir, "a-1.html") };
    assert.equal(await storage.get(target), null);
    await storage.set(target, { modelContent: { n: 1 }, privateContent: null });
    assert.deepEqual(await storage.get(target), { modelContent: { n: 1 }, privateContent: null });

    const second = { ...target, path: join(dir, "b-1.html") };
    await storage.set(second, { modelContent: { n: 2 }, privateContent: null });
    const entries = await storage.list({ workspacePath, sessionId: "s1" });
    assert.equal(entries.length, 2);
    assert.equal(entries[0]!.path, second.path, "最新的排前面");
    // 别的作用域看不到。
    assert.deepEqual(await storage.list({ workspacePath, sessionId: "s2" }), []);
    storage.dispose();
  });
});

test("状态存储：变更通知按值去重", async () => {
  await withTempDir(async (dir) => {
    const storage = createGenUiStateStorage(dir);
    const target = { workspacePath, sessionId: "s1", path: join(dir, "c-1.html") };
    const seen: unknown[] = [];
    const subscription = storage.onChanged((change) => seen.push(change));
    await storage.set(target, { modelContent: 1, privateContent: null });
    await storage.set(target, { modelContent: 1, privateContent: null });
    await storage.set(target, { modelContent: 2, privateContent: null });
    // 同值第二次不推。
    assert.equal(seen.length, 2);
    subscription.dispose();
    storage.dispose();
  });
});

test("沙箱准备：gen-ui 归属、初始状态转义、静态域 CSP", async () => {
  await withTempDir(async (dir) => {
    const registered: Array<Record<string, unknown>> = [];
    const service = createGenUiService({
      stateRoot: join(dir, "state"),
      outputRoot: join(dir, "out"),
      registerSandbox: async (input) => {
        registered.push(input as never);
        return {
          instance: input.instance,
          sandboxId: "sb-1",
          initId: 1,
          shellUrl: "acode-sandbox://shell-x/instance/sb-1/",
          partition: "gen-ui-x",
        };
      },
    });
    const target = { workspacePath, sessionId: "s1", path: join(dir, "out", "d-1.html") };
    await service.setState({ target, state: { modelContent: { v: "</script>" }, privateContent: null } });
    const handle = await service.prepareSandbox({
      ...target,
      html: "<div>ok</div>",
      ownerWebContentsId: 3,
      instanceKey: "tool:c1",
    });
    assert.equal(handle.sandboxId, "sb-1");
    const input = registered[0]!;
    assert.equal(input.contentKind, "gen-ui");
    assert.equal(input.pluginId, undefined, "gen-ui 不得冒充插件");
    assert.equal(input.serverName, undefined);
    assert.equal(input.sessionId, "s1");
    const html = input.html as string;
    assert.match(html, new RegExp(GEN_UI_INITIAL_STATE_ELEMENT_ID));
    assert.doesNotMatch(html, /<\/script><\/script>/, "初始状态里的 </script> 必须被转义");
    assert.match(html, /\\u003c\/script>/);
    const csp = input.csp as { resourceDomains: string[] };
    assert.ok(csp.resourceDomains.length > 0, "静态域进 resourceDomains");
    assert.ok(csp.resourceDomains.every((domain) => domain.startsWith("https://")));
    service.dispose();
  });
});

test("沙箱准备：没有沙箱登记端口时明确报错，不伪造句柄", async () => {
  await withTempDir(async (dir) => {
    const service = createGenUiService({
      stateRoot: join(dir, "state"),
      outputRoot: join(dir, "out"),
    });
    await assert.rejects(
      service.prepareSandbox({
        workspacePath,
        sessionId: "s1",
        path: join(dir, "out", "e-1.html"),
        html: "<div>x</div>",
        ownerWebContentsId: 1,
        instanceKey: "tool:c1",
      }),
      /requires a desktop sandbox/,
    );
    service.dispose();
  });
});
