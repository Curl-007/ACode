// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename. Spec: extension-host-port.md.
// 扩展错误码。判断一律用 code，不依赖错误文本。

export const EXTENSION_ERROR_CODES = [
  "not-declared",
  "invalid-input",
  "disposed",
  "host-unavailable",
  "internal",
  // P3（随 B3）：需要授权的能力与会话 facade。
  "not-granted",
  "incompatible",
  "forbidden",
  "unavailable",
  "conflict",
  "cancelled",
  "limit-exceeded",
] as const;
export type ExtensionErrorCode = (typeof EXTENSION_ERROR_CODES)[number];

export class ExtensionError extends Error {
  readonly code: ExtensionErrorCode;

  constructor(code: ExtensionErrorCode, message: string) {
    super(message);
    this.name = "ExtensionError";
    this.code = code;
  }
}

/** 跨 RPC 后类实例会丢失，只剩 name 与 code。按字段判断。 */
export function isExtensionError(
  error: unknown,
): error is { code: ExtensionErrorCode; message: string } {
  if (!error || typeof error !== "object") return false;
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" && (EXTENSION_ERROR_CODES as readonly string[]).includes(code);
}