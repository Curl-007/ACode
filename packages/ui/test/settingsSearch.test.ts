// 设置搜索（移植自上游 settings-search，spec: docs/upstream-v4-feature-parity-2026-11-23.md §6）。
// 索引完整性 + 匹配算法（拼音首字母/顺序字符/归一化）。索引里的每个键都必须两语言存在，
// 否则搜索结果会把 message id 原样渲染成文本。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import zhCN from "../src/i18n/locales/zh-CN.js";
import enUS from "../src/i18n/locales/en-US.js";
import {
  matchesSettingsNavigation,
  settingsNavigationSearchKeys,
} from "../src/settings-search/settingsNavigationSearch.js";
import { SETTINGS_SEARCH_ITEMS } from "../src/settings-search/settingsSearchIndex.js";
import { SETTINGS_SECTIONS } from "../src/settings/settingsPageConfig.js";

const sectionIds = new Set(SETTINGS_SECTIONS.map((section) => section.id));

test("索引条目：键在两语言存在、分区真实存在、id 唯一", () => {
  const seen = new Set<string>();
  for (const item of SETTINGS_SEARCH_ITEMS) {
    assert.ok(!seen.has(item.id), `重复的搜索 id：${item.id}`);
    seen.add(item.id);
    assert.ok(sectionIds.has(item.section), `${item.id} 的分区 ${item.section} 不在设置分区表里`);
    assert.equal(typeof zhCN[item.id], "string", `zh-CN 缺 ${item.id}`);
    assert.equal(typeof enUS[item.id], "string", `en-US 缺 ${item.id}`);
    assert.equal(typeof zhCN[item.description], "string", `zh-CN 缺 ${item.description}`);
    assert.equal(typeof enUS[item.description], "string", `en-US 缺 ${item.description}`);
  }
});

test("匹配：顺序字符子序列命中，跨词不要求连续", () => {
  const keys = settingsNavigationSearchKeys(["界面语言"]);
  assert.equal(matchesSettingsNavigation("界面", keys), true);
  assert.equal(matchesSettingsNavigation("言", keys), true);
  assert.equal(matchesSettingsNavigation("语言", keys), true);
  assert.equal(matchesSettingsNavigation("语言界面", keys), false);
});

test("匹配：拼音全拼与首字母都能命中中文，大小写与空白归一", () => {
  const keys = settingsNavigationSearchKeys(["界面语言"]);
  assert.equal(matchesSettingsNavigation("jiemian", keys), true);
  assert.equal(matchesSettingsNavigation("JMYY", keys), true);
  assert.equal(matchesSettingsNavigation(" jie mian ", keys), true);
});

test("匹配：英文标签大小写不敏感；空查询全命中", () => {
  const keys = settingsNavigationSearchKeys(["Theme mode"]);
  assert.equal(matchesSettingsNavigation("theme", keys), true);
  assert.equal(matchesSettingsNavigation("THEME MODE", keys), true);
  assert.equal(matchesSettingsNavigation("", keys), true);
});

test("接线守护：设置页渲染搜索入口并提供定位上下文；行按 searchId 消费目标", () => {
  const page = readFileSync(new URL("../src/SettingsPage.tsx", import.meta.url), "utf8");
  assert.match(page, /<SettingsSearch[\s\S]*?onSelect=\{handleSettingsSearchSelect\}/u);
  // 搜索入口必须包在与导航同缩进的容器里：漏掉时按钮 w-full 会顶到 aside 边缘并横向溢出
  //（实测 268px > aside 264px，spec: apps/acode-cli/specs/settings-search-port.md §3）。
  assert.match(page, /<div className="px-2 pb-3">\s*<SettingsSearch/u);
  assert.match(page, /<SettingsSearchTargetContext\.Provider value=\{settingsSearchTarget\}>/u);
  const parts = readFileSync(
    new URL("../src/settings/SettingsPageParts.tsx", import.meta.url),
    "utf8",
  );
  assert.match(parts, /const \{ ref, highlighted \} = useSettingsSearchTarget\(searchId\);/u);
  assert.match(parts, /data-settings-search-id=\{searchId\}/u);
});
