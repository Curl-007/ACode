// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: B1-a 内联 HTML 挑选与资源 meta 最小实现（与上游 pickHtmlResource 同规则），
// B5 MCP Apps 沙箱落地后改引 shared/mcp-apps 的归一化并删除重复（spec: extension-host-port.md §10）。
import { ExtensionError } from "@acode/shared/extension-host";

// MCP App 页面资源的 HTML 挑选：只认 HTML 文本项（白名单 mime、16 MiB 上限）；
// 资源级 _meta 读 CSP 与 prefersBorder，原样交给调用方（沙箱登记时透传）。
const MCP_APPS_HTML_MIME_TYPES = ["text/html;profile=mcp-app", "text/html"] as const;
const MCP_APPS_HTML_MAX_BYTES = 16 * 1024 * 1024;

export interface ViewResourceContent {
  uri?: unknown;
  mimeType?: unknown;
  text?: unknown;
  blob?: unknown;
  _meta?: unknown;
}

export interface ViewResourceMeta {
  csp?: Record<string, unknown>;
  prefersBorder?: boolean;
}

function normalizeMimeType(value: string | undefined): string | null {
  if (!value) return null;
  // 去掉 charset 等次要参数，但保留 profile=mcp-app 以匹配白名单。
  const parts = value
    .split(";")
    .map((part) => part.trim().toLowerCase())
    .filter((part) => part && !part.startsWith("charset="));
  return parts.join(";");
}

function readMeta(meta: unknown): ViewResourceMeta | null {
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) return null;
  const ui = (meta as Record<string, unknown>).ui;
  if (!ui || typeof ui !== "object" || Array.isArray(ui)) return null;
  const result: ViewResourceMeta = {};
  const csp = (ui as Record<string, unknown>).csp;
  if (csp && typeof csp === "object" && !Array.isArray(csp)) {
    result.csp = csp as Record<string, unknown>;
  }
  const prefersBorder = (ui as Record<string, unknown>).prefersBorder;
  if (typeof prefersBorder === "boolean") result.prefersBorder = prefersBorder;
  return Object.keys(result).length > 0 ? result : null;
}

export function pickViewHtmlResource(
  contents: readonly ViewResourceContent[],
  uri: string,
): { html: string; meta: ViewResourceMeta | null } {
  if (contents.length === 0) {
    throw new ExtensionError("internal", `view resource has no contents: ${uri}`);
  }
  const isHtml = (mimeType: unknown) => {
    const normalized = normalizeMimeType(typeof mimeType === "string" ? mimeType : undefined);
    return normalized !== null && (MCP_APPS_HTML_MIME_TYPES as readonly string[]).includes(normalized);
  };
  const content =
    contents.find((item) => item.uri === uri && isHtml(item.mimeType)) ??
    contents.find((item) => isHtml(item.mimeType));
  if (!content) {
    const first = contents[0]!;
    throw new ExtensionError(
      "internal",
      `view resource mimeType is not HTML: ${typeof first.mimeType === "string" ? first.mimeType : "(missing)"}`,
    );
  }
  if (typeof content.text !== "string") {
    throw new ExtensionError("internal", "view resource must return HTML as text, blob is not accepted");
  }
  if (Buffer.byteLength(content.text, "utf8") > MCP_APPS_HTML_MAX_BYTES) {
    throw new ExtensionError("internal", `view resource exceeds ${MCP_APPS_HTML_MAX_BYTES} bytes`);
  }
  return { html: content.text, meta: readMeta(content._meta) };
}
