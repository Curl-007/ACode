// 设置页「个性化」接线与文案（spec: packages/ui/specs/settings-personalization.md）。
// 组件依赖 zustand/React 运行时，这里只做源码级接线守护 + 常量与文案校验。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { USER_INSTRUCTIONS_MAX_BYTES } from "@acode/shared";
import zhCN from "../src/i18n/locales/zh-CN.js";
import enUS from "../src/i18n/locales/en-US.js";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const sectionSource = read("../src/settings/PersonalizationSection.tsx");
const settingsPage = read("../src/SettingsPage.tsx");
const configSource = read("../src/settings/settingsPageConfig.ts");

test("上限常量与 CLI 读取截断一致（100KB）", () => {
  assert.equal(USER_INSTRUCTIONS_MAX_BYTES, 100 * 1024);
  const cliAdapter = read(
    "../../../apps/acode-cli/packages/adapters/src/context/index.ts",
  );
  assert.match(
    cliAdapter,
    /const DEFAULT_MAX_BYTES = 100 \* 1024;/u,
    "CLI 读取上限改了，shared 的 USER_INSTRUCTIONS_MAX_BYTES 必须同步",
  );
});

test("接线守护：分区注册、用本机 Host 服务、仅桌面可编辑", () => {
  assert.match(configSource, /id: "personalization",\s*icon: User,\s*titleId: "settings\.personalization\.title"/u);
  // 必须用 localHostServices：个性化写本机 ~/.acode/AGENTS.md，远端 Host 会写错机器。
  assert.match(
    settingsPage,
    /activeSection === "personalization" \? \([\s\S]{0,400}?<ServiceProvider services=\{localHostServices\}>[\s\S]{0,200}?settingService=\{localHostServices\.settingService\}[\s\S]{0,200}?isDesktop=\{Boolean\(isDesktop\)\}/u,
  );
});

test("组件语义：读写走 settingService，非桌面不发起读写", () => {
  assert.match(sectionSource, /settingService\.getUserInstructions\(\)/u);
  assert.match(sectionSource, /settingService\.saveUserInstructions\(draft\)/u);
  // 非桌面提前返回指引，不挂编辑器。
  assert.match(sectionSource, /if \(!isDesktop\) \{\s*return <LocalOnlyPersonalizationHint \/>;/u);
  // 超限错误码来自服务层，UI 据此给不同提示。
  assert.match(sectionSource, /user_instructions_too_large/u);
  // 草稿 owner 在模块级 store（保存中卸载不丢）。
  assert.match(sectionSource, /const usePersonalizationDraftStore = create<PersonalizationDraftState>/u);
});

test("文案两语言齐备", () => {
  const keys = [
    "settings.personalization.title",
    "settings.personalization.description",
    "settings.personalization.placeholder",
    "settings.personalization.editorLabel",
    "settings.personalization.saved",
    "settings.personalization.saveFailed",
    "settings.personalization.loadFailed",
    "settings.personalization.localOnly",
    "settings.personalization.unsaved",
    "settings.personalization.sizeCount",
    "settings.personalization.sizeOverLimit",
  ];
  for (const key of keys) {
    assert.equal(typeof zhCN[key], "string", `zh-CN 缺 ${key}`);
    assert.equal(typeof enUS[key], "string", `en-US 缺 ${key}`);
  }
});
