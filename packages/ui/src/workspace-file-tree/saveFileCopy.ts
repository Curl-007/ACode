// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: 上游在 ui/src/file-menu（FileSaveAsMenuItem + useFileApplications）里实现
// 「保存副本」；ACode 的文件菜单在文件树行上下文菜单，只搬读取纪律这一块——
// 读前读后各 stat 一次核对尺寸与修改时间（远程 Host 的旧实现可能不给 size/mtime，按缺失跳过），
// 上限 50 MiB，读到多少字节由 stat.size 决定而不是「读到 EOF 为止」。
// 保存动作本身走 IPlatformService.saveFile（本机对话框）；远端路径只经 Host 读字节，
// 不把路径交给本机应用（与上游同一红线）。

export const MAX_FILE_COPY_BYTES = 50 * 1024 * 1024;
export const FILE_COPY_CHUNK_BYTES = 1024 * 1024;

/** 只依赖用到的两个方法，便于单测注入假服务；与 IFileService 结构兼容。 */
export interface SaveCopyFileService {
  stat(params: { path: string }): Promise<{
    path: string;
    type: "file" | "directory";
    size?: number;
    mtimeMs?: number;
  }>;
  readFileRange(params: { path: string; offset: number; length: number }): Promise<Uint8Array>;
}

export type ReadFileCopyResult =
  | { ok: true; bytes: Uint8Array }
  | { ok: false; reason: "not-a-file" | "too-large" | "changed" };

/**
 * 读取文件原始字节供「保存副本」使用。
 *
 * 读取前后的 (size, mtimeMs) 必须一致；两次 stat 任一字段缺失时跳过该项比较（老远端服务），
 * 此时靠 MAX_FILE_COPY_BYTES 的真实字节计数兜底——超限立即放弃，不无限读。
 */
export async function readFileBytesForCopy(
  service: SaveCopyFileService,
  path: string,
  maxBytes: number = MAX_FILE_COPY_BYTES,
): Promise<ReadFileCopyResult> {
  const before = await service.stat({ path });
  if (before.type !== "file") return { ok: false, reason: "not-a-file" };
  if (before.size !== undefined && before.size > maxBytes) return { ok: false, reason: "too-large" };
  const expected = before.size;
  const chunks: Uint8Array[] = [];
  let total = 0;
  // 有 size 时按 size 推进；缺失时按短块（< chunk）判 EOF。
  for (;;) {
    const want =
      expected === undefined
        ? FILE_COPY_CHUNK_BYTES
        : Math.min(FILE_COPY_CHUNK_BYTES, expected - total);
    if (want <= 0) break;
    const chunk = await service.readFileRange({ path, offset: total, length: want });
    if (chunk.byteLength === 0) break;
    total += chunk.byteLength;
    if (total > maxBytes) return { ok: false, reason: "too-large" };
    chunks.push(chunk);
    if (expected === undefined && chunk.byteLength < FILE_COPY_CHUNK_BYTES) break;
  }
  const after = await service.stat({ path });
  if (
    expected !== undefined &&
    after.size !== undefined &&
    after.size !== expected
  ) {
    return { ok: false, reason: "changed" };
  }
  if (
    before.mtimeMs !== undefined &&
    after.mtimeMs !== undefined &&
    after.mtimeMs !== before.mtimeMs
  ) {
    return { ok: false, reason: "changed" };
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, bytes };
}
