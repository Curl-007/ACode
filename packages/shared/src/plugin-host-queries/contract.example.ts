// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename。
/**
 * plugin-host-queries 标准调用示例：App 校验 plugins/readUserOptions 的结果，
 * 或把失败的 data 按稳定码分支（不读错误文本）。
 */
import {
  ACODE_PLUGIN_READ_USER_OPTIONS_ERROR_CODES,
  acodePluginQueryErrorDataSchema,
  acodePluginsReadUserOptionsResultSchema,
  type ACodePluginsReadUserOptionsResult,
} from "./contract.js";

export function exampleReadUserOptionsResult(raw: unknown): ACodePluginsReadUserOptionsResult {
  // 值里可能有敏感值：只交给本插件的扩展，不打日志。
  return acodePluginsReadUserOptionsResultSchema.parse(raw);
}

export function exampleIsPluginNotFound(errorData: unknown): boolean {
  const parsed = acodePluginQueryErrorDataSchema.safeParse(errorData);
  return (
    parsed.success &&
    parsed.data.code === ACODE_PLUGIN_READ_USER_OPTIONS_ERROR_CODES.pluginNotFound
  );
}
