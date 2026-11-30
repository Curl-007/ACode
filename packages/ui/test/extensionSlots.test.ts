// B1-b 插槽合入与选择器单测（上游 v4，spec: apps/acode-cli/specs/extension-host-port.md §9）。
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  reduceContributionsMessage,
  reduceStaticTable,
} from "../src/extension-slots/app/extensionSlotsStore.js";
import {
  selectComposerStatusEntries,
  selectLauncherViewItems,
  selectNavPrimaryItems,
  sortNavPrimaryItems,
  resolveLocalizedText,
  composerCommandScope,
  selectFileViewer,
  buildFileViewerTab,
} from "../src/extension-slots/domain/slotSelectors.js";
import type { ExtensionSlotsSources } from "../src/extension-slots/contract.js";

const table = {
  rev: 1,
  plugins: [
    {
      pluginId: "acme.tools",
      name: "Acme",
      extension: {
        state: "ok" as const,
        activationEvents: [],
        commands: [{ id: "acme.tools/hello", pluginId: "acme.tools", title: "Hello" }],
        views: [{ id: "acme.tools/panel", pluginId: "acme.tools", title: "Panel", icon: "bot" }],
      },
      slotItems: [
        {
          id: "acme.tools/s1",
          pluginId: "acme.tools",
          slot: "composer.status" as const,
          order: 0,
          target: { kind: "command" as const, id: "acme.tools/hello" },
        },
        {
          id: "acme.tools/v1",
          pluginId: "acme.tools",
          slot: "sidePane.launcher" as const,
          order: 0,
          target: { kind: "view" as const, id: "acme.tools/panel" },
        },
        {
          id: "acme.tools/n1",
          pluginId: "acme.tools",
          slot: "nav.primary" as const,
          order: 0,
          title: "Acme Nav",
          target: { kind: "view" as const, id: "acme.tools/panel" },
        },
        {
          id: "acme.tools/fv1",
          pluginId: "acme.tools",
          slot: "file.viewer" as const,
          order: 0,
          fileExtensions: [".md", ".markdown"],
          target: { kind: "view" as const, id: "acme.tools/panel" },
        },
      ],
      problems: [],
      ignored: [],
    },
  ],
};

const sources = (overrides: Partial<ExtensionSlotsSources> = {}): ExtensionSlotsSources => ({
  table,
  snapshot: {
    kind: "snapshot",
    gen: 1,
    rev: 1,
    extensions: [{ pluginId: "acme.tools", state: "active" }],
    values: { "acme.tools/s1": { app: { text: "42%" } } },
  },
  status: { state: "running", gen: 1 },
  ...overrides,
});

test("store：静态表首份替换，之后只接受更大 rev；detached 清空快照", () => {
  assert.equal(reduceStaticTable(null, table, true), table);
  assert.equal(reduceStaticTable(table, { ...table, rev: 0 }, false), undefined);
  assert.deepEqual(reduceStaticTable(table, { ...table, rev: 2 }, false), { ...table, rev: 2 });
  assert.equal(reduceContributionsMessage(sources().snapshot, { kind: "detached" }), null);
});

test("selectors：composer.status 只在有 text 时显示，停止的扩展进程清掉条目", () => {
  const items = selectComposerStatusEntries(sources(), { workspace: null, sessionId: null });
  assert.equal(items.length, 1);
  assert.equal(items[0]!.value.text, "42%");
  // 扩展进程停止：快照为 null 时没有动态值 → 不显示
  const stopped = selectComposerStatusEntries(sources({ snapshot: null, status: { state: "stopped", gen: 1 } }), {
    workspace: null,
    sessionId: null,
  });
  assert.equal(stopped.length, 0);
});

test("selectors：启动页条目取视图标题与图标；hostStopped 标记扩展进程停止", () => {
  const views = selectLauncherViewItems(sources(), { workspace: null, sessionId: null });
  assert.equal(views.length, 1);
  assert.equal(views[0]!.title, "Panel");
  assert.equal(views[0]!.icon, "bot");
  assert.equal(views[0]!.hostStopped, false);
  const stopped = selectLauncherViewItems(sources({ status: { state: "stopped", gen: 1 } }), {
    workspace: null,
    sessionId: null,
  });
  assert.equal(stopped[0]!.hostStopped, true);
});

test("selectors：nav.primary 按语言排序并带 badge；visible=false 过滤", () => {
  const withBadge = sources();
  withBadge.snapshot!.values["acme.tools/n1"] = { app: { badge: 3, tooltip: "tip" } };
  const items = sortNavPrimaryItems(selectNavPrimaryItems(withBadge), "zh-CN");
  assert.equal(items.length, 1);
  assert.equal(items[0]!.label, "Acme Nav");
  assert.equal(items[0]!.badge, 3);
  const hidden = sources();
  hidden.snapshot!.values["acme.tools/n1"] = { app: { visible: false } };
  assert.equal(selectNavPrimaryItems(hidden).length, 0);
});

test("selectors：LocalizedText 解析顺序（精确语言→主语言→en-US→首项）与命令作用域", () => {
  const text = { "en-US": "Hello", "zh-CN": "你好", fr: "Bonjour" };
  assert.equal(resolveLocalizedText(text, "zh-CN"), "你好");
  assert.equal(resolveLocalizedText(text, "zh-TW"), "你好");
  assert.equal(resolveLocalizedText(text, "de-DE"), "Hello");
  assert.equal(resolveLocalizedText("plain", "zh-CN"), "plain");
  const workspace = { workspacePath: "/repo" };
  assert.deepEqual(composerCommandScope(workspace, "s1"), {
    kind: "session",
    workspace,
    sessionId: "s1",
  });
  assert.deepEqual(composerCommandScope(workspace, null), { kind: "workspace", workspace });
  assert.deepEqual(composerCommandScope(null, null), { kind: "app" });
});

test("file.viewer：扩展名匹配返回查看器，标签带文件名标题与 file input", () => {
  const route = selectFileViewer(sources(), "notes.md", { workspacePath: "/repo" });
  assert.equal(route?.route.pluginId, "acme.tools");
  assert.equal(route?.route.target.id, "acme.tools/panel");
  assert.equal(route?.route.view?.id, "acme.tools/panel");
  assert.deepEqual(route?.others, []);
  // 不匹配的扩展名、只等于扩展名的文件名都不算匹配。
  assert.equal(selectFileViewer(sources(), "notes.txt", null), null);
  assert.equal(selectFileViewer(sources(), ".md", null), null);

  const tab = buildFileViewerTab(route!.route.view!, {
    path: "docs/notes.md",
    workspace: { workspacePath: "/repo" },
  });
  assert.equal(tab.id, "extension-view:acme.tools/panel:file:docs/notes.md");
  assert.equal(tab.title, "notes.md");
  assert.deepEqual(tab.input, {
    kind: "file",
    path: "docs/notes.md",
    workspace: { workspacePath: "/repo" },
  });
});
