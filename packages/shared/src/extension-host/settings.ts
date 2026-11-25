// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename. Spec: extension-host-port.md §6.
// 插件设置：能力 settings.get / settings.onDidChange 的形状。
// 只给调用方自己的插件：网关注入插件 id，入参里没有插件 id。
import { z } from "zod";

export const extensionSettingValueSchema = z.union([z.string(), z.number(), z.boolean()]);

export const extensionSettingsSchema = z.strictObject({
  values: z.record(z.string(), extensionSettingValueSchema),
});
export type ExtensionSettings = z.infer<typeof extensionSettingsSchema>;

// —— settings.update（P4 随对应批次）——

/** 一次最多写或清的键数、键名与字符串值的长度上限：只防异常入参撑大 RPC 与配置文件。 */
export const EXTENSION_SETTINGS_UPDATE_MAX_KEYS = 64;
export const EXTENSION_SETTINGS_KEY_MAX_LENGTH = 128;
export const EXTENSION_SETTINGS_STRING_MAX_LENGTH = 16384;

const settingKeySchema = z.string().min(1).max(EXTENSION_SETTINGS_KEY_MAX_LENGTH);

/** `values` 写入（空字符串也是值），`clear` 删除。至少一项，同一键不能既写又清。 */
export const extensionSettingsUpdateSchema = z
  .strictObject({
    values: z
      .record(
        settingKeySchema,
        z.union([
          z.string().max(EXTENSION_SETTINGS_STRING_MAX_LENGTH),
          z.number(),
          z.boolean(),
        ]),
      )
      .refine((values) => Object.keys(values).length <= EXTENSION_SETTINGS_UPDATE_MAX_KEYS, {
        message: `at most ${EXTENSION_SETTINGS_UPDATE_MAX_KEYS} keys`,
      })
      .optional(),
    clear: z.array(settingKeySchema).max(EXTENSION_SETTINGS_UPDATE_MAX_KEYS).optional(),
  })
  .refine((input) => Object.keys(input.values ?? {}).length > 0 || (input.clear?.length ?? 0) > 0, {
    message: "settings.update needs values or clear",
  })
  .refine((input) => !(input.clear ?? []).some((key) => Object.hasOwn(input.values ?? {}, key)), {
    message: "a key cannot be both written and cleared",
  });
export type ExtensionSettingsUpdate = z.infer<typeof extensionSettingsUpdateSchema>;