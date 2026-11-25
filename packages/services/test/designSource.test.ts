import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { readDesignSource, writeDesignSource } from "../src/file/designSource.js";

// 设计工具源码读写（packages/ui/specs/browser-design-mode-port.md §2）：
// .html 限定、4MB 上限、严格 UTF-8、expectedContent 校验、同文件并发串行。

async function withTempDir(run: (dir: string) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "acode-design-source-"));
  try {
    await run(dir);
  } finally {
    await rm(dir, { force: true, recursive: true });
  }
}

test("readDesignSource：整份读出（含 BOM 无损）；非 .html 拒读", async () => {
  await withTempDir(async (dir) => {
    const path = join(dir, "page.html");
    await writeFile(path, "﻿<html><body>你好</body></html>", "utf-8");
    const content = await readDesignSource(path);
    assert.ok(content.includes("你好"));
    const txt = join(dir, "page.txt");
    await writeFile(txt, "x", "utf-8");
    await assert.rejects(() => readDesignSource(txt), /HTML file/u);
  });
});

test("readDesignSource：非 UTF-8（GBK 字节）严格解码失败，不产生 U+FFFD", async () => {
  await withTempDir(async (dir) => {
    const path = join(dir, "gbk.html");
    // "你好" 的 GBK 编码字节：C4 E3 BA C3（非法 UTF-8 序列）
    await writeFile(path, Buffer.from([0x3c, 0x68, 0x31, 0x3e, 0xc4, 0xe3, 0xba, 0xc3]));
    await assert.rejects(() => readDesignSource(path), /not valid UTF-8/u);
  });
});

test("readDesignSource：超过 4MB 拒读", async () => {
  await withTempDir(async (dir) => {
    const path = join(dir, "big.html");
    await writeFile(path, "x".repeat(4 * 1024 * 1024 + 1), "utf-8");
    await assert.rejects(() => readDesignSource(path), /not a readable HTML file/u);
  });
});

test("writeDesignSource：expectedContent 相符才写；不符返回 written:false 且文件不动", async () => {
  await withTempDir(async (dir) => {
    const path = join(dir, "page.html");
    await writeFile(path, "before", "utf-8");
    assert.deepEqual(await writeDesignSource({ path, expectedContent: "before", content: "after" }), {
      written: true,
    });
    assert.equal(await readDesignSource(path), "after");
    assert.deepEqual(
      await writeDesignSource({ path, expectedContent: "before", content: "stale" }),
      { written: false },
    );
    assert.equal(await readDesignSource(path), "after");
  });
});

test("同文件并发提交串行：两个 tab 同时按同一 expected 写，只有一个成功", async () => {
  await withTempDir(async (dir) => {
    const path = join(dir, "page.html");
    await writeFile(path, "base", "utf-8");
    const [first, second] = await Promise.all([
      writeDesignSource({ path, expectedContent: "base", content: "tab-1" }),
      writeDesignSource({ path, expectedContent: "base", content: "tab-2" }),
    ]);
    // 锁前 realpath/stat 是并发的，哪个先入锁不定；不变量是恰一个成功、文件等于成功那次
    assert.deepEqual([first.written, second.written].sort(), [false, true]);
    assert.equal(await readDesignSource(path), first.written ? "tab-1" : "tab-2");
  });
});