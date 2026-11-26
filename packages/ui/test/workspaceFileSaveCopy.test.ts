// 「保存副本」读取纪律（packages/ui/src/workspace-file-tree/saveFileCopy.ts，
// 移植自上游 ui/src/file-menu）：读前读后 stat 核对尺寸/修改时间、50 MiB 上限、
// 按 size 推进分块。远程 Host 旧实现可能不给 size/mtime，按缺失降级但仍受字节上限约束。
import assert from "node:assert/strict";
import test from "node:test";
import {
  FILE_COPY_CHUNK_BYTES,
  MAX_FILE_COPY_BYTES,
  readFileBytesForCopy,
  type SaveCopyFileService,
} from "../src/workspace-file-tree/saveFileCopy.js";

function makeService(
  content: Uint8Array,
  overrides: {
    size?: number | undefined;
    mtimeMs?: number | undefined;
    afterSize?: number | undefined;
    afterMtimeMs?: number | undefined;
    type?: "file" | "directory";
  } = {},
) {
  // `in` 判定：显式传 undefined 表示「该字段缺失」，不能被 ?? 兜底吞掉。
  const beforeMtime = "mtimeMs" in overrides ? overrides.mtimeMs : 1000;
  const afterMtime = "afterMtimeMs" in overrides ? overrides.afterMtimeMs : beforeMtime;
  const stats = [
    {
      path: "/w/a.bin",
      type: overrides.type ?? ("file" as const),
      size: overrides.size,
      mtimeMs: beforeMtime,
    },
    {
      path: "/w/a.bin",
      type: overrides.type ?? ("file" as const),
      size: overrides.afterSize !== undefined ? overrides.afterSize : (overrides.size ?? content.byteLength),
      mtimeMs: afterMtime,
    },
  ];
  const calls: Array<{ offset: number; length: number }> = [];
  const service: SaveCopyFileService = {
    stat: async () => {
      const next = stats.shift();
      return next ?? { path: "/w/a.bin", type: "file", size: content.byteLength, mtimeMs: 1000 };
    },
    readFileRange: async ({ offset, length }) => {
      calls.push({ offset, length });
      return content.slice(offset, Math.min(offset + length, content.byteLength));
    },
  };
  return { service, calls };
}

test("按 stat.size 分块读取并逐字节还原，块大小不超过 1 MiB", async () => {
  const content = new Uint8Array(FILE_COPY_CHUNK_BYTES * 2 + 512).map((_, index) => index % 251);
  const { service, calls } = makeService(content, { size: content.byteLength });
  const result = await readFileBytesForCopy(service, "/w/a.bin");
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.bytes.byteLength, content.byteLength);
    assert.deepEqual(Array.from(result.bytes.slice(-4)), Array.from(content.slice(-4)));
  }
  assert.deepEqual(
    calls.map((call) => call.offset),
    [0, FILE_COPY_CHUNK_BYTES, FILE_COPY_CHUNK_BYTES * 2],
  );
  assert.ok(calls.every((call) => call.length <= FILE_COPY_CHUNK_BYTES));
});

test("size 超上限：直接拒绝，不发任何读取", async () => {
  const { service, calls } = makeService(new Uint8Array(4), {
    size: MAX_FILE_COPY_BYTES + 1,
    afterSize: MAX_FILE_COPY_BYTES + 1,
  });
  const result = await readFileBytesForCopy(service, "/w/a.bin");
  assert.deepEqual(result, { ok: false, reason: "too-large" });
  assert.equal(calls.length, 0);
});

test("size 缺失（老远端）：读到短块为止，实际字节超上限即拒绝", async () => {
  const small = new Uint8Array(700).fill(7);
  const first = makeService(small, { size: undefined, afterSize: undefined });
  const okResult = await readFileBytesForCopy(first.service, "/w/a.bin");
  assert.equal(okResult.ok, true);
  if (okResult.ok) assert.equal(okResult.bytes.byteLength, 700);

  // 上限压到 1.5 个块：第二块读完即超限。
  const big = makeService(new Uint8Array(FILE_COPY_CHUNK_BYTES * 2).fill(1), {
    size: undefined,
    afterSize: undefined,
  });
  const tooLarge = await readFileBytesForCopy(big.service, "/w/a.bin", FILE_COPY_CHUNK_BYTES + 10);
  assert.deepEqual(tooLarge, { ok: false, reason: "too-large" });
});

test("读后尺寸变化判 changed（读取期间被改写）", async () => {
  const { service } = makeService(new Uint8Array(100).fill(3), {
    size: 100,
    afterSize: 101,
  });
  assert.deepEqual(await readFileBytesForCopy(service, "/w/a.bin"), {
    ok: false,
    reason: "changed",
  });
});

test("读后修改时间变化判 changed；两处缺失时不做该比较", async () => {
  const changed = makeService(new Uint8Array(10).fill(2), { size: 10, afterMtimeMs: 2000 });
  assert.deepEqual(await readFileBytesForCopy(changed.service, "/w/a.bin"), {
    ok: false,
    reason: "changed",
  });
  const noMtime = makeService(new Uint8Array(10).fill(2), {
    size: 10,
    mtimeMs: undefined,
    afterMtimeMs: undefined,
  });
  const result = await readFileBytesForCopy(noMtime.service, "/w/a.bin");
  assert.equal(result.ok, true);
});

test("目录目标拒绝：不是文件不读字节", async () => {
  const { service, calls } = makeService(new Uint8Array(0), { type: "directory", size: 0 });
  assert.deepEqual(await readFileBytesForCopy(service, "/w/a.bin"), {
    ok: false,
    reason: "not-a-file",
  });
  assert.equal(calls.length, 0);
});
