// 扩展日志纯函数单测（上游 v4，spec: apps/acode-cli/specs/extension-host-port.md §16.8）。
import { test } from "node:test";
import assert from "node:assert/strict";
import type { ExtensionLogEntry } from "@acode/shared/extension-host";
import {
  appendExtensionLogs,
  filterExtensionLogs,
  formatExtensionLogTime,
  formatExtensionLogsForCopy,
  listExtensionLogPlugins,
} from "../src/extension-slots/domain/logSelectors.js";

function entry(seq: number, level: ExtensionLogEntry["level"], pluginId?: string): ExtensionLogEntry {
  return {
    seq,
    ts: Date.UTC(2026, 0, 2, 3, 4, 5, 6),
    level,
    message: `line ${seq}`,
    gen: 3,
    ...(pluginId ? { pluginId } : {}),
  };
}

const entries = [
  entry(1, "info"),
  entry(2, "warn", "acme.tools"),
  entry(3, "error", "acme.tools"),
  entry(4, "info", "other.plugin"),
];

test("appendExtensionLogs 按顺序追加，超过上限时只留最近的", () => {
  assert.deepEqual(
    appendExtensionLogs([entry(1, "info")], [entry(2, "warn")]).map((item) => item.seq),
    [1, 2],
  );
  assert.deepEqual(
    appendExtensionLogs([entry(1, "info"), entry(2, "warn")], [entry(3, "error")], 2).map(
      (item) => item.seq,
    ),
    [2, 3],
  );
  assert.deepEqual(appendExtensionLogs([], []), []);
});

test("filterExtensionLogs 按来源过滤：host 只留无插件 id 的行，plugin: 只留该插件", () => {
  assert.deepEqual(
    filterExtensionLogs(entries, "host", "all").map((item) => item.seq),
    [1],
  );
  assert.deepEqual(
    filterExtensionLogs(entries, "plugin:acme.tools", "all").map((item) => item.seq),
    [2, 3],
  );
  assert.deepEqual(
    filterExtensionLogs(entries, "all", "all").map((item) => item.seq),
    [1, 2, 3, 4],
  );
});

test("filterExtensionLogs 的级别过滤是阈值语义：warn 含 error", () => {
  assert.deepEqual(
    filterExtensionLogs(entries, "all", "warn").map((item) => item.seq),
    [2, 3],
  );
  assert.deepEqual(
    filterExtensionLogs(entries, "all", "error").map((item) => item.seq),
    [3],
  );
});

test("listExtensionLogPlugins 去重并按字典序", () => {
  assert.deepEqual(listExtensionLogPlugins(entries), ["acme.tools", "other.plugin"]);
  assert.deepEqual(listExtensionLogPlugins([]), []);
});

test("formatExtensionLogTime 固定 HH:MM:SS.mmm 宽度", () => {
  const time = formatExtensionLogTime(new Date(2026, 0, 2, 3, 4, 5, 6).getTime());
  assert.match(time, /^\d{2}:\d{2}:\d{2}\.\d{3}$/);
  assert.equal(formatExtensionLogTime(new Date(2026, 0, 2, 0, 0, 0, 0).getTime()).endsWith(".000"), true);
});

test("formatExtensionLogsForCopy 每行带来源；host 行注明代际", () => {
  const text = formatExtensionLogsForCopy(entries.slice(0, 2), "Host");
  const lines = text.split("\n");
  assert.equal(lines.length, 2);
  assert.match(lines[0]!, /^\d{2}:\d{2}:\d{2}\.\d{3} INFO \[Host gen=3\] line 1$/);
  assert.match(lines[1]!, /^\d{2}:\d{2}:\d{2}\.\d{3} WARN \[acme\.tools\] line 2$/);
});
