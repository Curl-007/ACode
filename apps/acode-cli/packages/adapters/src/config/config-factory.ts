/* eslint-disable max-lines -- 存量基线豁免:初始导入即超限(根 lint 的 ignorePatterns 排除 apps/acode-cli,CLI turbo lint 门禁因此从未变绿)。先恢复门禁信号,拆分重构另行立项。 */
// Config Factory - Load and merge all config sources

import { resolve } from "node:path";
import { homedir } from "node:os";
import { readFile, realpath, stat } from "node:fs/promises";
import {
  resolveWorkspaceHookTrustIdentity,
  resolveManagedWorktreeRoot,
  parseManagedWorktreePath,
  type WorkspaceHookTrustIdentityFs,
} from "@acode/shared/managed-worktree";
import type {
  ConfigPort,
  HookConfigSource,
  LoggerFactory,
  McpServerConfig,
  RuntimeConfig,
  RuntimeConfigPatch,
  WorkspaceHookBundleSnapshot,
} from "@acode/contracts";
import {
  ConfigScope,
  DefaultRuntimeConfig,
  createWorkspaceHookBundleSnapshot,
} from "@acode/contracts";
import {
  buildWorkspaceHookBundleSnapshot,
  resolveWorkspaceHookRuntimeRoot,
  type WorkspaceHookRuntimeRoot,
} from "@acode/shared/workspace-hook-discovery";
import { createConfigPort } from "./index.js";
import { loadFileConfig, getDefaultConfigPath, type LoadedConfig } from "./file-config.adapter.js";
import { parseEnvConfig } from "./env-config.adapter.js";
import { mergeConfigs, createPrioritizedConfig } from "./config-merger.js";
import { loadManagedPolicyFloor } from "./managed-policy.js";
// per-server env 声明面拒绝门（subprocess-env-credential-allowlist R4 接线②收口）。
import { evaluateMcpServerEnvGate, type McpServerEnvRejection } from "./mcp-env-gate.js";
import type { ConfigDiagnostic } from "./schema.js";
import { createNodeLoggerFactory } from "../logging/index.js";
import {
  loadProjectConfigFile,
  loadProjectConfigs,
  summarizeProjectConfigs,
  type ProjectConfigDiscovery,
  type ProjectConfigFile,
} from "./project-config.adapter.js";

export interface ConfigFactoryOptions {
  /** Path to user config file (default: ~/.acode/cli/config.json) */
  userConfigPath?: string;
  /** Path to project config file */
  projectConfigPath?: string;
  /** Working directory used to discover project config files */
  workingDirectory?: string;
  /** Opaque workspace identity supplied by the existing Host resolver; local callers fall back to workspacePath. */
  workspaceIdentity?: string;
  /** Environment variables (default: process.env) */
  env?: Record<string, string | undefined>;
  /** CLI overrides (highest priority) */
  cliOverrides?: RuntimeConfigPatch;
  /** Skip loading user config file */
  skipUserConfig?: boolean;
  /** Optional logger factory for tests or embedding runtimes. Defaults to the node JSONL logger. */
  loggerFactory?: LoggerFactory;
  /**
   * 安全加固 P2：打包运行时标记（桌面 worker 经 ACODE_APP_IS_PACKAGED env 传入）。
   * 为 true 时托管策略地板忽略 ACODE_MANAGED_POLICY_FILE 等用户态 env 注入，
   * 只读 OS 托管路径——与 P1-7 更新源门禁同一哲学。
   */
  isPackaged?: boolean;
}

export interface ConfigResult {
  configPort: ConfigPort;
  config: RuntimeConfig;
  sources: {
    user: {
      diagnostics: LoadedConfig["diagnostics"];
      path: string;
      loaded: boolean;
      hasMcpServers: boolean;
      hasUiLocale: boolean;
      hasUiTheme: boolean;
      mcpServerNames: string[];
    };
    project: {
      diagnostics: LoadedConfig["diagnostics"];
      path: string | undefined;
      paths: string[];
      loaded: boolean;
      hasUiLocale: boolean;
      hasUiTheme: boolean;
      hasMcpServers: boolean;
      mcpServerNames: string[];
      uiLocalePath: string | undefined;
      uiThemePath: string | undefined;
      workspaceHookSnapshot?: WorkspaceHookBundleSnapshot;
      /**
       * 审核请求与「审核中 toggle」曾各自推导 runtimeRoot（前者遍历
       * default/user/project/env/cli 全部层，后者只读单层 runtimeConfig.hooks），
       * 两者只要有一处不同就产生不同 bundleDigest，toggle 会被误判为
       * workspace_hooks_snapshot_mismatch。这里导出快照实际使用的 runtimeRoot，
       * 让下游复用同一个值，把一致性变成结构性约束而不是巧合。
       */
      workspaceHookRuntimeRoot?: WorkspaceHookRuntimeRoot;
    };
    plugins: PluginConfigSources;
    mcp: {
      serverSources: Record<string, McpServerConfigSource>;
    };
    env: boolean;
    cli: boolean;
  };
}

type OptionalPathLoadedConfig = Omit<LoadedConfig, "path"> & {
  path: string | undefined;
};

export type McpServerConfigSource = "system" | "project" | "user" | "env" | "cli";
export type PluginConfigScope = "user" | "workspace";

export interface PluginConfigSources {
  dirs: {
    user: string[];
    workspace: string[];
  };
  enabled: Record<string, PluginConfigScope>;
  marketplaces: Record<string, PluginConfigScope>;
  options: Record<string, Record<string, PluginConfigScope>>;
  paths: {
    user: string;
    workspace: string | undefined;
  };
}

/**
 * Create ConfigPort with all sources merged
 *
 * Priority (lowest to highest):
 * 1. System defaults
 * 2. User config file (~/.acode/cli/config.json)
 * 3. Project config files (root to cwd, then explicit projectConfigPath)
 * 4. Environment variables (ACODE_*)
 * 5. CLI overrides
 */
export function createConfig(options: ConfigFactoryOptions = {}): ConfigResult {
  // 1. System defaults
  const configs: ReturnType<typeof createPrioritizedConfig>[] = [
    createPrioritizedConfig(DefaultRuntimeConfig, ConfigScope.System),
  ];

  // 2. User config file
  const userConfigResult: LoadedConfig = options.skipUserConfig
    ? { config: {}, diagnostics: [], path: getDefaultConfigPath(), loaded: false }
    : loadFileConfig(options.userConfigPath);

  if (userConfigResult.loaded) {
    configs.push(
      createPrioritizedConfig(
        withHookConfigSource(userConfigResult.config, {
          kind: "user",
          path: userConfigResult.path,
        }),
        ConfigScope.User,
      ),
    );
  }

  // 3. Project config files
  const discoveredProjectConfigs: ProjectConfigDiscovery = options.workingDirectory
    ? loadProjectConfigs(options.workingDirectory, options.projectConfigPath)
    : options.projectConfigPath
      ? summarizeProjectConfigs([
          loadProjectConfigFile(options.projectConfigPath, {
            discoveryOrder: 0,
            explicitProjectConfig: true,
          }),
        ])
      : summarizeProjectConfigs([]);
  // explicit 配置曾在 auto-discovery 之后手工追加并自行编号，绕过 shared
  // canonical-path dedup；同一文件会进入 snapshot 两次并使既有 Trust 全部 stale。
  // 修法：有 workspace 时由 loadProjectConfigs 统一走 discoverWorkspaceHookConfigPaths，
  // 去重、失败候选占位和 discoveryOrder 均与 Settings builder 同源。
  const projectConfigFiles = discoveredProjectConfigs.files;
  const projectSummary = discoveredProjectConfigs;
  const projectDiagnostics = discoveredProjectConfigs.diagnostics;
  // 配置 diagnostics 过去只返回给调用方，用户导出日志时看不到加载失败或被跳过的 MCP server。
  // 在汇总入口统一写 warn，保留具体文件路径和 JSON path，方便定位迁移配置问题。
  logConfigDiagnostics({
    env: options.env,
    loggerFactory: options.loggerFactory,
    projectDiagnostics,
    userDiagnostics: userConfigResult.diagnostics,
  });
  const projectConfigResult: OptionalPathLoadedConfig =
    summarizeOptionalProjectConfig(projectConfigFiles);
  const projectUiLocalePath = [...projectConfigFiles]
    .reverse()
    .find((file) => file.config.ui?.locale !== undefined)?.path;
  const projectUiThemePath = [...projectConfigFiles]
    .reverse()
    .find((file) => file.config.ui?.theme !== undefined)?.path;

  for (const projectConfig of projectConfigFiles) {
    configs.push(createPrioritizedConfig(projectConfig.config, ConfigScope.Project));
  }

  // 4. Environment variables
  const envConfig = parseEnvConfig(options.env ?? process.env);
  if (Object.keys(envConfig).length > 0) {
    configs.push(
      createPrioritizedConfig(
        withHookConfigSource(envConfig, { kind: "internal" }),
        ConfigScope.Env,
      ),
    );
  }

  // 5. CLI overrides (applied last = highest priority)
  if (options.cliOverrides) {
    configs.push(
      createPrioritizedConfig(
        withHookConfigSource(options.cliOverrides, { kind: "internal" }),
        ConfigScope.Cli,
      ),
    );
  }

  // 6. Managed policy floor（安全加固 P2）：优先级最高（Policy=60 > Cli=50），
  //    但合并语义是 strictest-wins——只携带 disallowedTools 并集与 policy 地板本身，
  //    永远不携带 mode/allowedTools 等放宽字段（加载器 schema 已拒绝 allow 类键）。
  const managedPolicy = loadManagedPolicyFloor({
    env: options.env ?? process.env,
    ...(options.isPackaged !== undefined ? { isPackaged: options.isPackaged } : {}),
  });
  if (managedPolicy.diagnostics.length > 0) {
    logManagedPolicyDiagnostics({
      diagnostics: managedPolicy.diagnostics,
      env: options.env,
      loggerFactory: options.loggerFactory,
    });
  }
  if (managedPolicy.floor) {
    configs.push(
      createPrioritizedConfig(
        {
          permission: {
            disallowedTools: [...managedPolicy.floor.disallowedTools],
            policy: managedPolicy.floor,
          },
        },
        ConfigScope.Policy,
      ),
    );
  }

  const workspaceHookRuntimeRoot = resolveWorkspaceHookRuntimeRoot([
    DefaultRuntimeConfig.hooks,
    userConfigResult.config.hooks,
    ...projectSummary.hookCandidates.map((candidate) => candidate.hooks),
    envConfig.hooks,
    options.cliOverrides?.hooks,
  ]);
  const workspacePath = resolve(options.workingDirectory ?? process.cwd());
  const workspaceHookSnapshotData = buildWorkspaceHookBundleSnapshot({
    workspaceIdentity: options.workspaceIdentity?.trim() || workspacePath,
    workspacePath,
    sources: projectSummary.hookCandidates,
    runtimeRoot: workspaceHookRuntimeRoot,
  });
  const workspaceHookSnapshot = workspaceHookSnapshotData
    ? createWorkspaceHookBundleSnapshot(workspaceHookSnapshotData)
    : undefined;

  // Project Hook events stay outside this executable merge. The snapshot above is the only
  // Phase 1 side-channel and cannot be consumed by configured-runner.
  const merged = mergeConfigs(...configs);
  const pluginConfigSources = resolvePluginConfigSources({
    projectConfig: projectConfigResult.config,
    projectPath: projectConfigResult.path,
    userConfig: userConfigResult.config,
    userPath: userConfigResult.path,
  });
  const mcpServerResolution = resolveEffectiveMcpServers({
    cliOverrides: options.cliOverrides,
    envConfig,
    projectConfig: projectConfigResult.config,
    userConfig: userConfigResult.config,
  });
  // 拒绝门可见性（mcp-env-gate.ts 头注裁决）：每个被拒 server 一条 warn，携带
  // 层来源与命中键名（只列键名不列值——值可能含秘密）。与 logConfigDiagnostics
  // 同一日志面，配置作者导出日志即可定位。
  if (mcpServerResolution.rejected.length > 0) {
    const gateLogger = (options.loggerFactory ?? createNodeLoggerFactory({ env: options.env }))
      .createLogger("acode")
      .child({ module: "adapters.config" });
    for (const rejection of mcpServerResolution.rejected) {
      gateLogger.warn(
        `MCP server "${rejection.serverName}" was rejected: its declared env contains reserved execution-hijack keys (${rejection.hijackKeys.join(", ")}); remove them from the ${rejection.source}-level configuration`,
        {
          configScope: rejection.source,
          envKeys: rejection.hijackKeys,
          event: "config.mcp_server_env_rejected",
          mcpServerName: rejection.serverName,
          severity: "warning",
        },
      );
    }
  }
  merged.mcp = {
    ...merged.mcp,
    servers: mcpServerResolution.servers,
  };

  // Create ConfigPort with merged config
  const configPort = createConfigPort(merged);

  return {
    configPort,
    config: configPort.getAll(),
    sources: {
      user: {
        diagnostics: userConfigResult.diagnostics,
        path: userConfigResult.path,
        loaded: userConfigResult.loaded,
        hasMcpServers: userConfigResult.config.mcp?.servers !== undefined,
        hasUiLocale: userConfigResult.config.ui?.locale !== undefined,
        hasUiTheme: userConfigResult.config.ui?.theme !== undefined,
        mcpServerNames: Object.keys(userConfigResult.config.mcp?.servers ?? {}),
      },
      project: {
        diagnostics: projectDiagnostics,
        path: projectConfigResult.path,
        paths: projectSummary.paths,
        loaded: projectConfigResult.loaded,
        hasUiLocale: projectConfigResult.config.ui?.locale !== undefined,
        hasUiTheme: projectConfigResult.config.ui?.theme !== undefined,
        hasMcpServers: projectConfigResult.config.mcp?.servers !== undefined,
        mcpServerNames: projectSummary.mcpServerNames,
        uiLocalePath: projectUiLocalePath,
        uiThemePath: projectUiThemePath,
        ...(workspaceHookSnapshot ? { workspaceHookSnapshot } : {}),
        workspaceHookRuntimeRoot,
      },
      plugins: pluginConfigSources,
      mcp: {
        serverSources: mcpServerResolution.sources,
      },
      env: Object.keys(envConfig).length > 0,
      cli: !!options.cliOverrides,
    },
  };
}

function resolvePluginConfigSources(input: {
  projectConfig: RuntimeConfigPatch;
  projectPath: string | undefined;
  userConfig: RuntimeConfigPatch;
  userPath: string;
}): PluginConfigSources {
  const enabled: Record<string, PluginConfigScope> = {};
  const marketplaces: Record<string, PluginConfigScope> = {};
  const options: Record<string, Record<string, PluginConfigScope>> = {};

  for (const pluginId of Object.keys(input.userConfig.plugins?.enabledPlugins ?? {})) {
    enabled[pluginId] = "user";
  }
  for (const pluginId of Object.keys(input.projectConfig.plugins?.enabledPlugins ?? {})) {
    enabled[pluginId] = "workspace";
  }

  for (const marketplaceId of Object.keys(input.userConfig.plugins?.extraKnownMarketplaces ?? {})) {
    marketplaces[marketplaceId] = "user";
  }
  for (const [pluginId, pluginOptions] of Object.entries(input.userConfig.plugins?.options ?? {})) {
    options[pluginId] = {};
    for (const key of Object.keys(pluginOptions)) options[pluginId][key] = "user";
  }
  for (const [pluginId, pluginOptions] of Object.entries(
    input.projectConfig.plugins?.options ?? {},
  )) {
    const sourceByKey = (options[pluginId] ??= {});
    for (const key of Object.keys(pluginOptions)) sourceByKey[key] = "workspace";
  }

  return {
    dirs: {
      user: input.userConfig.plugins?.dirs ?? [],
      workspace: input.projectConfig.plugins?.dirs ?? [],
    },
    enabled,
    marketplaces,
    options,
    paths: {
      user: input.userPath,
      workspace: input.projectPath,
    },
  };
}

function withHookConfigSource(
  config: RuntimeConfigPatch,
  source: HookConfigSource,
): RuntimeConfigPatch {
  if (!config.hooks?.events) return config;
  return {
    ...config,
    hooks: {
      ...config.hooks,
      events: Object.fromEntries(
        Object.entries(config.hooks.events).map(([eventName, matchers]) => [
          eventName,
          matchers?.map((matcher) => ({
            ...matcher,
            hooks: matcher.hooks.map((hook) => ({ ...hook, source: hook.source ?? source })),
          })),
        ]),
      ) as NonNullable<RuntimeConfigPatch["hooks"]>["events"],
    },
  };
}

export function resolveWorkspaceStorageDir(input: {
  env?: Record<string, string | undefined>;
  workingDirectory: string;
}): string {
  const baseStorageDir = createConfig({ env: input.env }).config.storage.dir;
  const projectConfig = loadProjectConfigs(input.workingDirectory);
  let projectStorageDir: string | undefined;
  for (const file of projectConfig.files) {
    projectStorageDir = file.config.storage?.dir ?? projectStorageDir;
  }
  const envStorageDir = parseEnvConfig(input.env ?? process.env).storage?.dir;
  return envStorageDir ?? projectStorageDir ?? baseStorageDir;
}

function resolveEffectiveMcpServers(input: {
  cliOverrides?: RuntimeConfigPatch;
  envConfig: RuntimeConfigPatch;
  projectConfig: RuntimeConfigPatch;
  userConfig: RuntimeConfigPatch;
}): {
  servers: Record<string, McpServerConfig>;
  sources: Record<string, McpServerConfigSource>;
  rejected: McpServerEnvRejection[];
} {
  const servers: Record<string, McpServerConfig> = {};
  const sources: Record<string, McpServerConfigSource> = {};
  const rejected: McpServerEnvRejection[] = [];
  const apply = (source: McpServerConfigSource, patch: RuntimeConfigPatch | undefined) => {
    for (const [name, server] of Object.entries(patch?.mcp?.servers ?? {})) {
      // per-server env 声明面拒绝门（specs/subprocess-env-credential-allowlist.md R4
      // 接线需求②收口）：user/project 层命中执行劫持闭集键 → 整 server 拒绝
      //（skip + 上层 warn 日志）；宿主注入层（system/env/cli）豁免，裁决见
      // mcp-env-gate.ts 头注。被拒 server 不落 sources——下游看不见它存在过。
      const verdict = evaluateMcpServerEnvGate(server, source);
      if (!verdict.accepted) {
        rejected.push({ serverName: name, source, hijackKeys: verdict.hijackKeys });
        continue;
      }
      servers[name] = server;
      sources[name] = source;
    }
  };

  apply("system", DefaultRuntimeConfig);
  // MCP server discovery has an extension-specific rule: user config shadows project config.
  // This does not change the global config precedence for model/permission/UI fields.
  apply("project", input.projectConfig);
  apply("user", input.userConfig);
  apply("env", input.envConfig);
  apply("cli", input.cliOverrides);
  return { servers, sources, rejected };
}

function logConfigDiagnostics(input: {
  env?: Record<string, string | undefined>;
  loggerFactory?: LoggerFactory;
  projectDiagnostics: LoadedConfig["diagnostics"];
  userDiagnostics: LoadedConfig["diagnostics"];
}): void {
  const diagnostics = [
    ...input.userDiagnostics.map((diagnostic) => ({ ...diagnostic, configScope: "user" })),
    ...input.projectDiagnostics.map((diagnostic) => ({ ...diagnostic, configScope: "project" })),
  ];
  if (diagnostics.length === 0) return;

  const loggerFactory = input.loggerFactory ?? createNodeLoggerFactory({ env: input.env });
  const logger = loggerFactory.createLogger("acode").child({
    module: "adapters.config",
  });

  for (const diagnostic of diagnostics) {
    logger.warn(resolveConfigDiagnosticLogMessage(diagnostic.code), {
      configPath: diagnostic.filePath,
      configScope: diagnostic.configScope,
      diagnosticCode: diagnostic.code,
      diagnosticMessage: diagnostic.message,
      diagnosticPath: diagnostic.path,
      event: resolveConfigDiagnosticLogEvent(diagnostic.code),
      severity: diagnostic.severity,
    });
  }
}

function resolveConfigDiagnosticLogMessage(
  code: LoadedConfig["diagnostics"][number]["code"],
): string {
  if (code === "config_mcp_server_invalid") return "MCP server config skipped";
  if (code === "config_project_hooks_pending_trust") {
    return "Project hooks pending workspace trust";
  }
  if (code === "config_project_permission_restricted") {
    return "Project permission overrides ignored (only tightening allowed)";
  }
  if (code === "config_managed_policy_invalid") {
    return "Managed policy file invalid; bypass mode disabled";
  }
  return "Config file failed to load";
}

function resolveConfigDiagnosticLogEvent(
  code: LoadedConfig["diagnostics"][number]["code"],
): string {
  if (code === "config_mcp_server_invalid") return "config.mcp_server.skipped";
  if (code === "config_project_hooks_pending_trust") {
    return "config.project_hooks.pending_trust";
  }
  if (code === "config_project_permission_restricted") {
    return "config.project_permission.restricted";
  }
  if (code === "config_managed_policy_invalid") {
    return "config.managed_policy.invalid";
  }
  return "config.file.invalid";
}

/** 托管策略诊断单独走一条日志路径：策略层不属于 user/project 文件来源，scope 标记为 policy。 */
function logManagedPolicyDiagnostics(input: {
  diagnostics: readonly ConfigDiagnostic[];
  env?: Record<string, string | undefined>;
  loggerFactory?: LoggerFactory;
}): void {
  if (input.diagnostics.length === 0) return;
  const loggerFactory = input.loggerFactory ?? createNodeLoggerFactory({ env: input.env });
  const logger = loggerFactory.createLogger("acode").child({
    module: "adapters.config",
  });
  for (const diagnostic of input.diagnostics) {
    logger.warn(resolveConfigDiagnosticLogMessage(diagnostic.code), {
      configPath: diagnostic.filePath,
      configScope: "policy",
      diagnosticCode: diagnostic.code,
      diagnosticMessage: diagnostic.message,
      diagnosticPath: diagnostic.path,
      event: resolveConfigDiagnosticLogEvent(diagnostic.code),
      severity: diagnostic.severity,
    });
  }
}

function summarizeOptionalProjectConfig(files: ProjectConfigFile[]): OptionalPathLoadedConfig {
  if (files.length === 0) {
    return { config: {}, diagnostics: [], path: undefined, loaded: false };
  }

  const path = files[files.length - 1]?.path;
  const config = mergeConfigs(
    ...files.map((file) => createPrioritizedConfig(file.config, ConfigScope.Project)),
  );

  return {
    config,
    diagnostics: files.flatMap((file) => file.diagnostics),
    path,
    loaded: true,
  };
}

// ── Hook Trust identity（上游 v4 A1 移植，docs/specs/workspace-hook-trust.md D23）──
// 唯一 resolver 在 @acode/shared/managed-worktree；这里只提供 Node 只读文件端口与数据根目录。

const ACODE_DATA_BASE_DIR_ENV_KEY = "ACODE_DATA_BASE_DIR";

/** 与 Host getDataBaseDir 同规则：ACODE_DATA_BASE_DIR 优先，空值回落 homedir。 */
export function resolveACodeDataBaseDir(
  env: Record<string, string | undefined> = process.env,
): string {
  return env[ACODE_DATA_BASE_DIR_ENV_KEY]?.trim() || homedir();
}

const nodeTrustIdentityFs: WorkspaceHookTrustIdentityFs = {
  readFile: (path) => readFile(path, "utf8"),
  realpath: (path) => realpath(path),
  stat: async (path) => {
    try {
      const info = await stat(path);
      return { isFile: info.isFile(), isDirectory: info.isDirectory() };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  },
};

/**
 * 计算 workspace 的 Hook Trust identity。远程 identity 保留 host 命名空间、路径取执行目录；
 * 本地受管 worktree 严格校验通过后归一为源仓库对应路径；其余返回 workspacePath。
 */
export function resolveWorkspaceHookTrustIdentityForWorkspace(input: {
  workspacePath: string;
  workspaceIdentity?: string;
  env?: Record<string, string | undefined>;
}): Promise<string> {
  return resolveWorkspaceHookTrustIdentity(
    {
      workspacePath: input.workspacePath,
      ...(input.workspaceIdentity ? { workspaceIdentity: input.workspaceIdentity } : {}),
      dataBaseDir: resolveACodeDataBaseDir(input.env),
    },
    nodeTrustIdentityFs,
  );
}

/** 本地会话目录相对 workspace 目录的文件系统关系，见 classifyLocalSessionDirectory。 */
export type LocalSessionDirectoryRelation = "same" | "worktree" | "removed-worktree" | "other";

/**
 * 本地会话目录与 workspace 目录的文件系统关系（上游 v4 A1，docs/git/worktree.md §9.3）：
 * same = 同一真实目录；worktree = 受管 worktree 严格映射回该目录；removed-worktree =
 * 位于受管布局内但已不存在；other = 不属于。只做文件系统判定，不使用 projectID
 * （有损 slug 不能作为会执行代码的冷恢复/激活路径的归属证明）。
 */
export async function classifyLocalSessionDirectory(input: {
  directory: string;
  workspacePath: string;
  env?: Record<string, string | undefined>;
}): Promise<LocalSessionDirectoryRelation> {
  const directory = resolve(input.directory);
  const workspacePath = resolve(input.workspacePath);
  if (directory === workspacePath) return "same";
  const [realDirectory, realWorkspace] = await Promise.all([
    realpathOrNull(directory),
    realpathOrNull(workspacePath),
  ]);
  if (realDirectory !== null && realDirectory === realWorkspace) return "same";
  const dataBaseDir = resolveACodeDataBaseDir(input.env);
  if (realDirectory === null) {
    const managedRoot = resolveManagedWorktreeRoot(dataBaseDir);
    const realManagedRoot = (await realpathOrNull(managedRoot)) ?? managedRoot;
    return parseManagedWorktreePath(realManagedRoot, directory) ||
      parseManagedWorktreePath(managedRoot, directory)
      ? "removed-worktree"
      : "other";
  }
  if (realWorkspace === null) return "other";
  const mapped = await resolveWorkspaceHookTrustIdentity(
    { workspacePath: directory, dataBaseDir },
    nodeTrustIdentityFs,
  );
  if (mapped === directory) return "other";
  return (await realpathOrNull(mapped)) === realWorkspace ? "worktree" : "other";
}

async function realpathOrNull(path: string): Promise<string | null> {
  try {
    return await realpath(path);
  } catch {
    return null;
  }
}
