// B2 项目侧栏 i18n（spec: apps/acode-cli/specs/project-sidebar-port.md）。
// 侧栏引用的每个 project.* / taskList.* / taskTimeline.* 键都必须在两种语言里同时存在，
// 且 project.* 两语言键集一致——缺失键会直接把 message id 渲染成界面文案。
import { test } from "node:test";
import assert from "node:assert/strict";
import zhCN from "../src/i18n/locales/zh-CN.js";
import enUS from "../src/i18n/locales/en-US.js";

const projectKeys = (messages: Record<string, string>) =>
  Object.keys(messages)
    .filter((key) => key.startsWith("project."))
    .sort();

test("project.* 在 zh-CN 与 en-US 键集完全一致", () => {
  assert.deepEqual(projectKeys(zhCN), projectKeys(enUS));
  assert.ok(projectKeys(zhCN).length >= 50, "项目侧栏键集不应退化");
});

test("项目侧栏用到的 taskList / taskTimeline 键两语言都存在", () => {
  const used = [
    "taskList.title",
    "taskList.noTasks",
    "taskList.noUnreadTasks",
    "taskList.pinnedSection",
    "taskList.showMore",
    "taskList.showLess",
    "taskGroup.view",
    "taskTimeline.today",
    "taskTimeline.yesterday",
    "taskTimeline.daysAgo",
    "taskTimeline.thisWeek",
    "taskTimeline.lastWeek",
    "taskTimeline.thisMonth",
    "taskTimeline.lastMonth",
    "taskTimeline.older",
  ];
  for (const key of used) {
    assert.equal(typeof zhCN[key], "string", `zh-CN 缺 ${key}`);
    assert.equal(typeof enUS[key], "string", `en-US 缺 ${key}`);
  }
});

test("项目侧栏关键文案非空且不是占位符", () => {
  const critical = [
    "project.projects",
    "project.tasks",
    "project.createTask",
    "project.addFolder",
    "project.delete",
    "project.offline",
    "project.viewByProject",
    "project.viewRecentlyUpdated",
    "project.viewUnread",
    "project.trustFoldersDescription",
  ];
  for (const key of critical) {
    for (const [locale, messages] of [
      ["zh-CN", zhCN],
      ["en-US", enUS],
    ] as const) {
      const value = messages[key];
      assert.ok(typeof value === "string" && value.trim().length > 0, `${locale} 的 ${key} 为空`);
      assert.ok(!value.includes("{"), `${locale} 的 ${key} 不应带占位参数`);
    }
  }
});
