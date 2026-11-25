// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；B5-b 沙箱 protocol handler（spec §6/§8）。
// ACode 差异：gen-ui 运行时资源（vendor/visualize/calendar）随 gen-ui 服务一起移植，
// 本批只服务 shell 静态资源、别名脚本与插件 HTML；gen-ui 文档缺资源时诚实 500 而不是半成品。
import { readFile } from "node:fs/promises";
import { extname, join, normalize, sep } from "node:path";
import type { PluginSandboxRegistryPort } from "./contract.js";
import { PLUGIN_SANDBOX_SCHEME, PLUGIN_SANDBOX_SHELL_HOST_PREFIX } from "./contract.js";
import { PLUGIN_SANDBOX_SHELL_CSP, buildPluginSandboxPermissionsPolicy } from "./csp.js";
import {
  PLUGIN_SANDBOX_ALIAS_SCRIPT_FILE,
  PLUGIN_SANDBOX_ALIAS_SCRIPT_PATH,
  PLUGIN_SANDBOX_SHELL_HTML_FILE,
  injectPluginSandboxAliasScript,
  injectPluginSandboxInitialTheme,
  parsePluginSandboxUrl,
  type PluginSandboxInitialTheme,
} from "./protocolUrl.js";

export type {
  PluginSandboxInitialTheme,
  PluginSandboxRequestTarget,
} from "./protocolUrl.js";
export {
  PLUGIN_SANDBOX_ALIAS_SCRIPT_FILE,
  PLUGIN_SANDBOX_ALIAS_SCRIPT_PATH,
  PLUGIN_SANDBOX_SHELL_HTML_FILE,
  injectPluginSandboxAliasScript,
  injectPluginSandboxInitialTheme,
  parsePluginSandboxUrl,
} from "./protocolUrl.js";

export interface PluginSandboxSchemeRegistrar {
  registerSchemesAsPrivileged(
    schemes: Array<{ scheme: string; privileges: Record<string, boolean> }>,
  ): void;
}

/** 与 acode-media 必须在同一次 registerSchemesAsPrivileged 调用里注册（第二次调用会覆盖第一次）。 */
export const PLUGIN_SANDBOX_PRIVILEGED_SCHEME = {
  scheme: PLUGIN_SANDBOX_SCHEME,
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: false },
} as const;

export interface PluginSandboxProtocolHost {
  handle(scheme: string, handler: (request: Request) => Promise<Response> | Response): void;
  unhandle(scheme: string): void;
  isProtocolHandled(scheme: string): boolean;
}

export interface PluginSandboxAssetSource {
  /** out/renderer 目录；shell HTML 与其 assets 从这里读。 */
  rendererDir: string;
  /** out/plugin-sandbox 目录；别名脚本从这里读（独立目录，避免被 vite emptyOutDir 清掉）。 */
  aliasDir: string;
  /**
   * 开发模式（vite dev）下 out/renderer 没有 shell 产物：shell 的 HTML、/src/*.ts、/@vite/* 全部
   * 从 renderer dev server 代理（ELECTRON_RENDERER_URL）。打包版缺省，走 rendererDir。
   */
  devServerUrl?: string;
}

const MIME_BY_EXTENSION: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".json": "application/json; charset=utf-8",
};

export function createPluginSandboxProtocolHandler(options: {
  registry: PluginSandboxRegistryPort;
  assets: PluginSandboxAssetSource;
  readAsset?: (absolutePath: string) => Promise<Uint8Array>;
  /** 下发插件文档时的应用主题；缺省不预置。 */
  resolveInitialTheme?: () => PluginSandboxInitialTheme;
  logger?: { warn: (...args: unknown[]) => void; info?: (...args: unknown[]) => void };
}): (request: Request) => Promise<Response> {
  const readAsset = options.readAsset ?? ((path: string) => readFile(path));
  const notFound = () => new Response(null, { status: 404 });

  const serveAsset = async (
    baseDir: string,
    relativePath: string,
    headers: Record<string, string>,
  ) => {
    // 防路径穿越：规范化后必须仍在 baseDir 内。
    const absolute = normalize(join(baseDir, relativePath));
    const root = normalize(baseDir + sep);
    if (!absolute.startsWith(root)) return notFound();
    try {
      const body = await readAsset(absolute);
      return new Response(new Uint8Array(body), {
        status: 200,
        headers: {
          "Content-Type": MIME_BY_EXTENSION[extname(absolute)] ?? "application/octet-stream",
          "X-Content-Type-Options": "nosniff",
          ...headers,
        },
      });
    } catch {
      return notFound();
    }
  };

  const handle = async (request: Request): Promise<Response> => {
    if (request.method !== "GET") return new Response(null, { status: 405 });
    const target = parsePluginSandboxUrl(request.url);
    if (!target) return notFound();
    const record = options.registry.get(target.sandboxId);
    if (!record) return notFound();
    // 归属校验：host 必须是本实例的 appIdentity，且 kind 与登记一致。
    if (new URL(request.url).hostname !== `${target.kind}-${record.instance.appIdentity}`)
      return notFound();

    if (target.kind === "shell") {
      const shellHeaders = {
        "Content-Security-Policy": PLUGIN_SANDBOX_SHELL_CSP,
        "Permissions-Policy": buildPluginSandboxPermissionsPolicy(record.permissions, "shell"),
      };
      if (options.assets.devServerUrl) {
        // dev：同源代理整个 shell 路径空间，vite 的模块脚本才能在 acode-sandbox://shell-<id> 下解析。
        const upstreamPath =
          target.pathname === "/" || target.pathname === "/index.html"
            ? `/${PLUGIN_SANDBOX_SHELL_HTML_FILE}`
            : target.pathname;
        const search = new URL(request.url).search;
        try {
          const upstream = await fetch(`${options.assets.devServerUrl}${upstreamPath}${search}`);
          if (!upstream.ok) return new Response(null, { status: upstream.status });
          return new Response(await upstream.arrayBuffer(), {
            status: 200,
            headers: {
              "Content-Type": upstream.headers.get("content-type") ?? "application/octet-stream",
              ...shellHeaders,
            },
          });
        } catch {
          return new Response(null, { status: 502 });
        }
      }
      if (target.pathname === "/" || target.pathname === "/index.html") {
        return serveAsset(options.assets.rendererDir, PLUGIN_SANDBOX_SHELL_HTML_FILE, shellHeaders);
      }
      if (target.pathname.startsWith("/assets/")) {
        return serveAsset(options.assets.rendererDir, target.pathname.slice(1), shellHeaders);
      }
      return notFound();
    }

    if (record.contentKind === "gen-ui") {
      // gen-ui 运行时资源随 gen-ui 服务移植；缺资源时诚实失败，不返回半成品文档。
      options.logger?.warn("[plugin-sandbox] Gen UI runtime resources are not available in this build");
      return new Response(null, { status: 500 });
    }
    if (target.pathname === PLUGIN_SANDBOX_ALIAS_SCRIPT_PATH) {
      return serveAsset(options.assets.aliasDir, PLUGIN_SANDBOX_ALIAS_SCRIPT_FILE, {
        "Content-Security-Policy": record.cspHeader,
      });
    }
    if (target.pathname === "/" || target.pathname === "/index.html") {
      // 主题注入必须作用在原始文档上：没有 <head> 的文档别名脚本会加在最前，之后根标签就不在文档开头了。
      const themed = options.resolveInitialTheme
        ? injectPluginSandboxInitialTheme(record.html, options.resolveInitialTheme())
        : record.html;
      const html = injectPluginSandboxAliasScript(themed, record.sandboxId);
      return new Response(html, {
        status: 200,
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Content-Security-Policy": record.cspHeader,
          "Permissions-Policy": buildPluginSandboxPermissionsPolicy(record.permissions, "plugin"),
          "X-Content-Type-Options": "nosniff",
        },
      });
    }
    return notFound();
  };

  return async (request) => {
    const response = await handle(request);
    // 稳定 origin 会共享 Chromium 资源缓存；只禁止 HTML 缓存仍会让已载入脚本
    // 绕过后续 guest 归属检查。全部实例响应禁用缓存。
    response.headers.set("Cache-Control", "no-store");
    // 插件文档与别名脚本的请求记 info（shell 静态资源不记），沙箱空白页可据此区分 404 与脚本未跑。
    const isShellAsset = request.url.includes(`://${PLUGIN_SANDBOX_SHELL_HOST_PREFIX}`);
    if (!isShellAsset || response.status >= 400) {
      const line = `[plugin-sandbox] ${request.method} ${request.url} -> ${response.status} type=${response.headers.get("Content-Type") ?? ""} csp=${response.headers.get("Content-Security-Policy") ?? ""}`;
      if (response.status >= 400) options.logger?.warn(line);
      else options.logger?.info?.(line);
    }
    return response;
  };
}

const installedProtocols = new WeakSet<PluginSandboxProtocolHost>();

export function installPluginSandboxProtocol(
  protocol: PluginSandboxProtocolHost,
  handler: (request: Request) => Promise<Response>,
): void {
  if (installedProtocols.has(protocol)) return;
  protocol.handle(PLUGIN_SANDBOX_SCHEME, handler);
  installedProtocols.add(protocol);
}

export function uninstallPluginSandboxProtocol(protocol: PluginSandboxProtocolHost): void {
  if (!installedProtocols.has(protocol)) return;
  if (protocol.isProtocolHandled(PLUGIN_SANDBOX_SCHEME)) protocol.unhandle(PLUGIN_SANDBOX_SCHEME);
  installedProtocols.delete(protocol);
}
