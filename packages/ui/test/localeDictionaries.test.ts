// 五语词典（spec: docs/upstream-v4-feature-parity-2026-11-23.md §9.1 多语言）。
//
// ja/ko/ru 首版由上游 v4 词典按键移植（品牌名替换为 ACode），未命中的键暂用英文原文；
// 这里钉的是「完整、可插值、无上游品牌残留」，不是译文质量。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { SUPPORTED_LOCALES } from "@acode/shared";
import enUS from "../src/i18n/locales/en-US.js";
import zhCN from "../src/i18n/locales/zh-CN.js";
import jaJP from "../src/i18n/locales/ja-JP.js";
import koKR from "../src/i18n/locales/ko-KR.js";
import ruRU from "../src/i18n/locales/ru-RU.js";

const DICTIONARIES = { "zh-CN": zhCN, "en-US": enUS, "ja-JP": jaJP, "ko-KR": koKR, "ru-RU": ruRU };

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

function placeholders(text: string): string[] {
  return [...text.matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map((match) => match[1]!).sort();
}

test("五语齐全，且每种语言的键集与 en-US 完全一致", () => {
  assert.deepEqual([...SUPPORTED_LOCALES], Object.keys(DICTIONARIES));
  const enKeys = Object.keys(enUS).sort();
  for (const [locale, messages] of Object.entries(DICTIONARIES)) {
    assert.deepEqual(Object.keys(messages).sort(), enKeys, `${locale} 键集与 en-US 不一致`);
    for (const [key, value] of Object.entries(messages)) {
      assert.equal(typeof value, "string", `${locale} ${key} 不是字符串`);
      // 空串是合法的「这块上下文不需要这句话」（en-US 本身也有），只钉类型与键集。
    }
  }
});

test("插值占位符与 en-US 同集：译文不能弄丢 {count} 这类值", () => {
  for (const locale of ["zh-CN", "ja-JP", "ko-KR", "ru-RU"] as const) {
    const messages = DICTIONARIES[locale];
    for (const [key, value] of Object.entries(messages)) {
      assert.deepEqual(
        placeholders(value),
        placeholders(enUS[key]!),
        `${locale} ${key} 的占位符与 en-US 不一致`,
      );
    }
  }
});

test("移植词典没有残留上游品牌名", () => {
  for (const locale of ["ja-JP", "ko-KR", "ru-RU"] as const) {
    for (const [key, value] of Object.entries(DICTIONARIES[locale])) {
      assert.doesNotMatch(value, /ZCode|zcode|ZCODE/, `${locale} ${key} 仍含上游品牌名`);
    }
  }
});

test("接线：五份词典都有懒加载入口，语言切换与设置页都列出五种", () => {
  const loaders = read("../src/i18n/localeMessages.ts");
  for (const locale of SUPPORTED_LOCALES) {
    assert.match(loaders, new RegExp(`"${locale}": \\(\\) => import\\("\\./locales/${locale}\\.js"\\)`));
  }
  assert.match(read("../src/i18n/LocaleSwitcher.tsx"), /"ja-JP", "ko-KR", "ru-RU"/u);
  assert.match(read("../src/settingsPageHelpers.tsx"), /value="ja-JP"[\s\S]*value="ko-KR"[\s\S]*value="ru-RU"/u);
  assert.match(read("../src/WorkspaceSidebarFooter.tsx"), /value="ja-JP"[\s\S]*value="ko-KR"[\s\S]*value="ru-RU"/u);
});
