// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename（zcode-sandbox → acode-sandbox、/__zcode__/ → /__acode__/）；
// B5-b 从 protocol.ts 拆出纯函数（400 行门禁），语义不变。
import {
  PLUGIN_SANDBOX_PLUGIN_HOST_PREFIX,
  PLUGIN_SANDBOX_SCHEME,
  PLUGIN_SANDBOX_SHELL_HOST_PREFIX,
} from "./contract.js";

/** 打包产物在 out/renderer 下的文件名（vite input 名 `plugin-sandbox`）。 */
export const PLUGIN_SANDBOX_SHELL_HTML_FILE = "plugin-sandbox.html";
/** 注入插件 HTML 顶部的 `window.acode` 别名脚本；同源加载，避免依赖 inline nonce。 */
export const PLUGIN_SANDBOX_ALIAS_SCRIPT_PATH = "/__acode__/alias.js";
export const PLUGIN_SANDBOX_ALIAS_SCRIPT_FILE = "plugin-sandbox-alias.js";

export interface PluginSandboxRequestTarget {
  kind: "shell" | "plugin";
  sandboxId: string;
  pathname: string;
}

/** 解析 acode-sandbox:// URL；host 不匹配前缀、带凭据或端口一律 null。 */
export function parsePluginSandboxUrl(rawUrl: string): PluginSandboxRequestTarget | null {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  if (url.protocol !== `${PLUGIN_SANDBOX_SCHEME}:` || url.port || url.username || url.password) {
    return null;
  }
  const host = url.hostname;
  if (host.startsWith(PLUGIN_SANDBOX_SHELL_HOST_PREFIX)) {
    const sandboxId = url.pathname.split("/")[2];
    if (!url.pathname.startsWith("/instance/")) return null;
    return sandboxId
      ? { kind: "shell", sandboxId, pathname: "/" + url.pathname.split("/").slice(3).join("/") }
      : null;
  }
  if (host.startsWith(PLUGIN_SANDBOX_PLUGIN_HOST_PREFIX)) {
    const sandboxId = url.pathname.split("/")[2];
    const pathname = "/" + url.pathname.split("/").slice(3).join("/");
    if (!url.pathname.startsWith("/instance/")) return null;
    return sandboxId ? { kind: "plugin", sandboxId, pathname } : null;
  }
  return null;
}

/** 在插件 HTML 的 `<head>` 顶部（或文档最前）注入别名脚本引用。 */
export function injectPluginSandboxAliasScript(html: string, sandboxId?: string): string {
  const tag = `<script src="${sandboxId ? `/instance/${sandboxId}` : ""}${PLUGIN_SANDBOX_ALIAS_SCRIPT_PATH}"></script>`;
  const headMatch = /<head[^>]*>/i.exec(html);
  if (headMatch) {
    const index = headMatch.index + headMatch[0].length;
    return `${html.slice(0, index)}${tag}${html.slice(index)}`;
  }
  return `${tag}${html}`;
}

export type PluginSandboxInitialTheme = "light" | "dark";

/**
 * 在插件 HTML 的 `<html>` 标签上预置 `data-theme`。
 *
 * bugfix（上游同因）：深色主题下打开应用插件面板会白闪一下——主题只随握手后的 hostContext 下发，
 * 插件样式默认浅色，握手完成前的首帧按浅色绘制。文档由 main 下发，这里在首帧前就带上当前主题；
 * 握手后插件仍按 hostContext 自行更新。只加属性、不写 `color-scheme`。
 *
 * 只认文档前导区（BOM、空白、注释、doctype）之后紧跟的根 `<html>` 标签：全文搜索首个 `<html` 会命中
 * 注释或内联脚本字符串里的文本，往脚本字符串里插入带引号的属性会让整段脚本语法错误。
 * 根标签已带 `data-theme`，或文档不以 `<html>` 标签开头（片段式 HTML）时原样返回。
 *
 * 文档来自第三方插件且在 main 同步处理，前导区必须线性扫描：曾用
 * `(?:\s|<!--[\s\S]*?-->|…)*` 一条正则匹配，惰性注释分支套在 `*` 里，n 条前导注释匹配失败时有
 * 2^(n-1) 种切分，几十条注释就能卡死 main。现在注释用 indexOf 找第一个结束符，其余分支首字符互斥，
 * 没有回溯歧义。
 */
export function injectPluginSandboxInitialTheme(
  html: string,
  theme: PluginSandboxInitialTheme,
): string {
  const trivia = /\s+|<!doctype[^>]*>/iy;
  let position = html.charCodeAt(0) === 0xfeff ? 1 : 0;
  for (;;) {
    if (html.startsWith("<!--", position)) {
      const end = html.indexOf("-->", position + 4);
      if (end < 0) return html;
      position = end + 3;
      continue;
    }
    trivia.lastIndex = position;
    if (!trivia.test(html)) break;
    position = trivia.lastIndex;
  }
  if (!/^<html[\s>]/i.test(html.slice(position, position + 6))) return html;
  // 逐字符找根标签的结束：引号内的 `>` 属于属性值，按 `[^>]*>` 截断会漏看后面的 data-theme。
  // 不用带分支的正则循环：根标签达到十几 MB 时 V8 回溯栈溢出抛 RangeError，文档请求直接失败。
  let end = position + "<html".length;
  let quote = "";
  for (; end < html.length; end += 1) {
    const char = html[end];
    if (quote) {
      if (char === quote) quote = "";
    } else if (char === '"' || char === "'") quote = char;
    else if (char === ">") break;
  }
  if (end >= html.length) return html;
  // 先去掉属性值再找属性名：值里的文本不算；`class="a"data-theme="x"` 这种属性间无空白的写法也算已有。
  const attributeNames = html.slice(position, end).replace(/"[^"]*"|'[^']*'/g, '""');
  if (/[\s"]data-theme(?=[\s=/]|$)/i.test(attributeNames)) return html;
  const index = position + "<html".length;
  return `${html.slice(0, index)} data-theme="${theme}"${html.slice(index)}`;
}
