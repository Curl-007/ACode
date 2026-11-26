// B5-b 插件 UI 宿主原语（spec: apps/acode-cli/specs/mcp-apps-sandbox-port.md §9）。
// 覆盖：样式变量兜底与 token 读取、hostContext 的唯一构造、能力声明与 handler 一一对应、
// 页面 owner 的任务/沙箱上限、会话动作按身份登记、沙箱登记中继的错误收口。
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildPluginUiStyleVariables,
  PLUGIN_UI_STYLE_VARIABLE_SOURCES,
} from "../src/plugin-ui/domain/pluginUiStyleVariables.js";
import { buildPluginUiHostContext } from "../src/plugin-ui/domain/buildPluginUiHostContext.js";
import { buildPluginUiHostCapabilities } from "../src/plugin-ui/domain/buildPluginUiHostCapabilities.js";
import {
  registerPluginUiSessionActions,
  getPluginUiSessionActions,
} from "../src/plugin-ui/adapters/pluginUiSessionActions.js";
import { buildPluginUiSessionKey } from "../src/plugin-ui/contract.js";
import { PluginUiPageManager } from "../src/plugin-ui/app/pluginUiPageManager.js";

test("样式变量：token 读不到时逐键落兜底，读到时原样透传", () => {
  const missing = buildPluginUiStyleVariables(() => undefined);
  assert.equal(Object.keys(missing).length, Object.keys(PLUGIN_UI_STYLE_VARIABLE_SOURCES).length);
  assert.equal(missing["--color-background-primary"], "#ffffff");

  const read = buildPluginUiStyleVariables((token) =>
    token === "--color-background" ? "  #123456  " : undefined,
  );
  assert.equal(read["--color-background-primary"], "#123456", "值要去空白");
  assert.equal(read["--color-text-primary"], "#404040", "其他键仍落兜底");
});

test("hostContext 是唯一构造点：内联尺寸、平台与设备能力固定", () => {
  const context = buildPluginUiHostContext({
    theme: "dark",
    locale: "zh-CN",
    displayMode: "inline",
    width: 640.4,
  });
  assert.equal(context.theme, "dark");
  assert.equal(context.platform, "desktop");
  assert.equal(context.userAgent, "acode");
  assert.deepEqual(context.containerDimensions, { width: 640, maxHeight: 1200 });
  assert.deepEqual(context.deviceCapabilities, { hover: true, touch: false });
  assert.deepEqual(context.availableDisplayModes, ["inline", "fullscreen"]);
  assert.equal(context.styles, undefined, "没给变量时不带 styles");
});

test("hostContext：给了变量与 titleBar 才带对应键", () => {
  const context = buildPluginUiHostContext({
    theme: "light",
    locale: "en-US",
    displayMode: "fullscreen",
    width: 0,
    styleVariables: { "--color-background-primary": "#fff" },
    titleBar: { height: 48, leftInset: 0, viewportLeftInset: 0 },
  });
  assert.deepEqual(context.styles, { variables: { "--color-background-primary": "#fff" } });
  assert.deepEqual(context.titleBar, { height: 48, leftInset: 0, viewportLeftInset: 0 });
  assert.equal(context.containerDimensions.width, 0);
});

test("能力声明：没有会话动作就不声明 message，没有 composer 就不声明 updateModelContext", () => {
  const minimal = buildPluginUiHostCapabilities({
    canSendFollowUpMessage: false,
    canUpdateModelContext: false,
    canSetWidgetState: false,
    canSubscribeResources: false,
    canDownloadFile: false,
  });
  assert.equal(minimal.message, undefined);
  assert.equal(minimal.updateModelContext, undefined);
  assert.deepEqual(minimal.openLinks, {});
  assert.deepEqual(minimal.experimental?.["acode/widgetState"], undefined);

  const full = buildPluginUiHostCapabilities({
    canSample: true,
    canSendFollowUpMessage: true,
    canUpdateModelContext: true,
    canSetWidgetState: true,
    canSubscribeResources: true,
    canDownloadFile: true,
  });
  assert.deepEqual(full.message, { text: {}, image: {} });
  assert.ok(full.updateModelContext);
  assert.ok(full.sampling);
  assert.ok(full.downloadFile);
  assert.deepEqual(full.experimental?.["acode/widgetState"], {});
  assert.deepEqual(full.experimental?.["acode/resourceSubscribe"], {});
});

test("会话动作按身份登记，注销后不再返回", () => {
  const target = { workspacePath: "/w", sessionId: "sess_1" };
  const actions = { sendFollowUp: async () => {} };
  const off = registerPluginUiSessionActions(target, actions);
  assert.equal(getPluginUiSessionActions(target), actions);
  off();
  assert.equal(getPluginUiSessionActions(target), null);
});

test("会话键按 identity 优先，identity 不同即不同键", () => {
  const base = { workspacePath: "/w", sessionId: "sess_1" };
  assert.notEqual(
    buildPluginUiSessionKey(base),
    buildPluginUiSessionKey({ ...base, workspaceIdentity: "ssh://h/w" }),
  );
  assert.equal(
    buildPluginUiSessionKey({ ...base, workspaceIdentity: "  ssh://h/w  " }),
    buildPluginUiSessionKey({ ...base, workspaceIdentity: "ssh://h/w" }),
    "identity 去空白后比较",
  );
});

function page(key: string, task: string) {
  return {
    key,
    task,
    visible: false,
    busy: () => false,
    running: () => false,
    suspend: () => {},
    destroy() {},
  };
}

test("页面 owner：同 key 重复登记报错，removeTask 连带销毁", async () => {
  const manager = new PluginUiPageManager<ReturnType<typeof page>>(
    () => () => {},
    () => {},
  );
  const first = page("k1", "t1");
  await manager.add(first);
  await assert.rejects(manager.add(page("k1", "t1")), /Duplicate/);
  manager.removeTask("t1");
  assert.equal(manager.get("k1"), undefined);
});

test("页面 owner：任务数超限时回收一个完全空闲的任务", async () => {
  const manager = new PluginUiPageManager<ReturnType<typeof page>>(
    () => () => {},
    () => {},
  );
  for (let index = 0; index < 30; index += 1) await manager.add(page(`k${index}`, `t${index}`));
  // 第 31 个任务：所有旧任务都不可见不忙，可以回收最早的。
  await manager.add(page("k-new", "t-new"));
  assert.equal(manager.get("k0"), undefined, "最早的任务被回收");
  assert.ok(manager.get("k-new"));
});

test("页面 owner：全部任务都在忙时拒绝新任务", async () => {
  const busyPage = (key: string, task: string) => ({
    ...page(key, task),
    busy: () => true,
  });
  const manager = new PluginUiPageManager<ReturnType<typeof page>>(
    () => () => {},
    () => {},
  );
  for (let index = 0; index < 30; index += 1) await manager.add(busyPage(`k${index}`, `t${index}`));
  await assert.rejects(manager.add(page("k-new", "t-new")), /task capacity/);
});
