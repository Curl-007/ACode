// 用户自定义指令读写（spec: packages/ui/specs/settings-personalization.md）。
// 服务层语义：文件不存在等价未配置、超限拒绝并带错误码、写入 0600 私有文件。
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { USER_INSTRUCTIONS_MAX_BYTES } from "@acode/shared";
import { createSettingService } from "../src/setting/settingService.js";

/** 隔离 home：服务在调用期读 ACODE_DESKTOP_HOME_DIR，测试结束后还原。 */
function withIsolatedHome(run: (homeDir: string) => Promise<void>) {
  return async () => {
    const homeDir = mkdtempSync(join(tmpdir(), "acode-user-instructions-"));
    const previous = process.env.ACODE_DESKTOP_HOME_DIR;
    process.env.ACODE_DESKTOP_HOME_DIR = homeDir;
    try {
      await run(homeDir);
    } finally {
      if (previous === undefined) delete process.env.ACODE_DESKTOP_HOME_DIR;
      else process.env.ACODE_DESKTOP_HOME_DIR = previous;
      rmSync(homeDir, { recursive: true, force: true });
    }
  };
}

test(
  "文件不存在时返回空内容与路径，不报错",
  withIsolatedHome(async (homeDir) => {
    const service = createSettingService();
    const result = await service.getUserInstructions();
    assert.equal(result.content, "");
    assert.equal(result.filePath, join(homeDir, ".acode", "AGENTS.md"));
  }),
);

test(
  "保存后可读回，且写入的是 0600 私有文件",
  withIsolatedHome(async (homeDir) => {
    const service = createSettingService();
    const content = "# 我的偏好\n\n- 回复用中文\n";
    const saved = await service.saveUserInstructions(content);
    const filePath = join(homeDir, ".acode", "AGENTS.md");
    assert.equal(saved.filePath, filePath);
    assert.equal(readFileSync(filePath, "utf8"), content);
    assert.deepEqual(await service.getUserInstructions(), { content, filePath });
    if (process.platform !== "win32") {
      // rename 换 inode 会把既有权限放宽成 umask 默认，因此必须显式 0600。
      assert.equal(statSync(filePath).mode & 0o777, 0o600);
    }
  }),
);

test(
  "空内容可保存（清空自定义指令是合法操作）",
  withIsolatedHome(async (homeDir) => {
    const service = createSettingService();
    await service.saveUserInstructions("有内容");
    await service.saveUserInstructions("");
    assert.equal((await service.getUserInstructions()).content, "");
    assert.equal(readFileSync(join(homeDir, ".acode", "AGENTS.md"), "utf8"), "");
  }),
);

test(
  "超过 100KB 时拒绝保存并带稳定错误码，原文件不变",
  withIsolatedHome(async (homeDir) => {
    const service = createSettingService();
    await service.saveUserInstructions("baseline");
    const oversized = "x".repeat(USER_INSTRUCTIONS_MAX_BYTES + 1);
    await assert.rejects(service.saveUserInstructions(oversized), (error: unknown) => {
      const code = (error as { code?: string }).code;
      assert.equal(code, "user_instructions_too_large");
      return true;
    });
    assert.equal(readFileSync(join(homeDir, ".acode", "AGENTS.md"), "utf8"), "baseline");
  }),
);
