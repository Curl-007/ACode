// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: 从 settingService 拆出（400 行门禁），语义逐字保留。
//
// 用户级自定义指令（设置页「个性化」）的读写实现。唯一事实源是 `~/.acode/AGENTS.md`：
// 与 CLI 读取面一致（apps/acode-cli/packages/adapters/src/context/index.ts 的
// findDefaultUserInstructionFile 只认这个路径），因此设置页不另存一份。
// spec: packages/ui/specs/settings-personalization.md
import { mkdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  USER_INSTRUCTIONS_MAX_BYTES,
  USER_INSTRUCTIONS_TOO_LARGE_ERROR_CODE,
} from "@acode/shared";
import { atomicWritePrivateTextFile } from "@acode/shared/node";
import { maybeThrowInjectedFsFault } from "#src/fs/fsFaultInjection.js";

export interface UserInstructionsDeps {
  /** 用户 home（含 ACODE_DESKTOP_HOME_DIR 覆盖），由调用方按现有解析顺序提供。 */
  resolveUserHomeDir(): string;
}

export function createUserInstructionsStore(deps: UserInstructionsDeps) {
  const filePath = () => join(deps.resolveUserHomeDir(), ".acode", "AGENTS.md");

  return {
    async read(): Promise<{ content: string; filePath: string }> {
      // 与上游同语义：文件不存在等价于「未配置」，不是错误；其它读失败照常上抛。
      const target = filePath();
      try {
        const content = await readFile(target, "utf8");
        return { content, filePath: target };
      } catch (error) {
        if ((error as { code?: string } | null)?.code === "ENOENT") {
          return { content: "", filePath: target };
        }
        throw error;
      }
    },

    async write(content: string): Promise<{ filePath: string }> {
      // 最终校验用与 CLI 读取一致的共享常量：Agent 只读前 100KB，
      // 超限保存会让用户误以为全部生效。
      if (Buffer.byteLength(content, "utf8") > USER_INSTRUCTIONS_MAX_BYTES) {
        const error = new Error(`user instructions exceed ${USER_INSTRUCTIONS_MAX_BYTES} bytes`);
        (error as Error & { code: string }).code = USER_INSTRUCTIONS_TOO_LARGE_ERROR_CODE;
        throw error;
      }
      const target = filePath();
      maybeThrowInjectedFsFault({ operation: "mkdir", path: dirname(target) });
      await mkdir(dirname(target), { recursive: true });
      // 0600 私有写入：AGENTS.md 可能含用户私有偏好，且 rename 换 inode 会把既有权限放宽为 umask 默认。
      await atomicWritePrivateTextFile(target, content);
      return { filePath: target };
    },
  };
}

export type UserInstructionsStore = ReturnType<typeof createUserInstructionsStore>;
