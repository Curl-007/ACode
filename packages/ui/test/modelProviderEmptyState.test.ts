// 模型设置空态（spec: packages/ui/specs/model-provider-empty-state.md）。
// 守护「无供应商时不再永久显示加载中」这条接线，以及空态文案两语言齐备。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import zhCN from "../src/i18n/locales/zh-CN.js";
import enUS from "../src/i18n/locales/en-US.js";

const sectionSource = readFileSync(
  new URL("../src/settings/ModelProviderSection.tsx", import.meta.url),
  "utf8",
);
const emptySource = readFileSync(
  new URL("../src/settings/model-provider-section/ModelProviderEmptyState.tsx", import.meta.url),
  "utf8",
);

test("接线守护：加载完成且无导航项时渲染空态，加载中仍走原有分支", () => {
  // 空态分支必须同时排除 loading/refreshing，否则首刷慢网时会把「正在加载」误判成空态。
  // 分支内允许夹注释（spec 指针），因此按「条件 … 组件」两段匹配。
  assert.match(
    sectionSource,
    /!presetLoading && !customLoading && navigationItems\.length === 0 \? \([\s\S]{0,400}?<ModelProviderEmptyState/u,
  );
  // 空态只提供入口，不自己建状态：按钮复用既有模板选择器开关。
  assert.match(
    sectionSource,
    /<ModelProviderEmptyState onAddProvider=\{\(\) => setTemplatePickerOpen\(true\)\} \/>/u,
  );
  // Detail 的 null 分支保持 loading：导航项存在但选中项为空属于切换瞬间，不是空态。
  const detailSource = readFileSync(
    new URL("../src/settings/model-provider-section/Detail.tsx", import.meta.url),
    "utf8",
  );
  assert.match(detailSource, /if \(!selectedNavItem\) \{\s*return <ModelProviderLoadingCard/u);
});

test("空态组件不自建状态：只读 intl 与外部回调", () => {
  assert.doesNotMatch(emptySource, /useState|useReducer|useEffect/u);
  assert.match(emptySource, /settings\.modelProvider\.empty\b/u);
  assert.match(emptySource, /settings\.modelProvider\.emptyDescription/u);
  assert.match(emptySource, /settings\.modelProvider\.addProviderAction/u);
});

test("空态文案两语言齐备", () => {
  for (const key of [
    "settings.modelProvider.empty",
    "settings.modelProvider.emptyDescription",
    "settings.modelProvider.addProviderAction",
  ]) {
    assert.equal(typeof zhCN[key], "string", `zh-CN 缺 ${key}`);
    assert.equal(typeof enUS[key], "string", `en-US 缺 ${key}`);
  }
});
