// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；env 构造拆到 extensionHostEnv.ts（400 行门）。
// Main 侧的扩展进程监管器（spec: extension-host-port.md §5）：gen 代际、崩溃预算、存活探测、
// 环境变量白名单、计划重启与重新加载、牵线一个 Window Host；日志环形缓冲的唯一 owner。
import { MessageChannelMain, utilityProcess as electronUtilityProcess } from "electron";
import type { UtilityProcess as ElectronUtilityProcess } from "electron";
import {
  extensionHostToMainMessageSchema,
  extensionWindowToMainMessageSchema,
  type ExtensionHostStatus,
  type ExtensionHostNetworkSettings,
  type MainToExtensionHostMessage,
  type MainToExtensionWindowMessage,
} from "@acode/shared/extension-host";
import type { UtilityProcess } from "electron";

/** 监管器依赖（spec §5）：日志与设置页网络出口读取。 */
export interface ExtensionHostSupervisorDeps {
  logger: {
    info: (...args: unknown[]) => void;
    warn: (...args: unknown[]) => void;
    error: (...args: unknown[]) => void;
  };
  /** 读设置页的网络出口；缺省时只用 Main 环境里的白名单变量。 */
  readNetworkSettings?: () => Promise<ExtensionHostNetworkSettings>;
}

export interface ExtensionHostSupervisor {
  /**
   * 登记一个 Window Host。收到它的 window-ready 后才牵线；首个就绪的 Window Host 拉起扩展进程。
   * 同一时刻只给一个 Window Host 牵线；它退出后给下一个就绪的 Window Host 牵线。
   */
  trackWindowHost(host: UtilityProcess): void;
  /** App 退出：发 dispose，扩展的 deactivate 共用 1 秒，1.5 秒后强杀。 */
  dispose(): Promise<void>;
}
import { buildExtensionHostEnv, describeNetworkSources } from "./extensionHostEnv.js";
import { createExtensionLogBuffer } from "./extensionHostLogBuffer.js";
import { extensionHostModulePath } from "./desktopRuntimeEnv.js";

/**
 * 5 分钟内最多自动重启 3 次，退避 1s、2s、4s；第 4 次崩溃时停止。
 * 上限从退避表长度推出，两者只有一个来源。
 */
const CRASH_WINDOW_MS = 5 * 60_000;
const RESTART_BACKOFF_MS = [1_000, 2_000, 4_000] as const;
const MAX_AUTO_RESTARTS = RESTART_BACKOFF_MS.length;
/** 每 5 秒探测一次；连续 3 次没有回应判为卡死。所有构建行为相同。 */
const PROBE_INTERVAL_MS = 5_000;
const PROBE_MAX_MISSES = 3;
const DISPOSE_FORCE_KILL_MS = 1_500;

interface WindowHostEntry {
  ready: boolean;
}

type ExitIntent = "planned" | "dispose" | "unresponsive";

export function createExtensionHostSupervisor(
  deps: ExtensionHostSupervisorDeps,
): ExtensionHostSupervisor {
  const { logger } = deps;
  const windowHosts = new Map<ElectronUtilityProcess, WindowHostEntry>();
  let paired: ElectronUtilityProcess | null = null;
  let child: ElectronUtilityProcess | null = null;
  let childReady = false;
  let gen = 0;
  let status: ExtensionHostStatus = { state: "starting", gen: 0 };
  let crashTimes: number[] = [];
  let restartTimer: ReturnType<typeof setTimeout> | null = null;
  let probeTimer: ReturnType<typeof setInterval> | null = null;
  let probeSeq = 0;
  let awaitingProbe = false;
  let probeMisses = 0;
  let exitIntent: ExitIntent | null = null;
  let forceKillTimer: ReturnType<typeof setTimeout> | null = null;
  let disposing = false;
  let disposePromise: Promise<void> | null = null;
  const prefix = (target = gen) => `[extension-host] gen=${target}`;

  const postToWindowHost = (
    host: ElectronUtilityProcess,
    message: MainToExtensionWindowMessage,
    transfer?: Electron.MessagePortMain[],
  ) => {
    try {
      host.postMessage(message, transfer);
    } catch (error) {
      logger.warn(`${prefix()} post to window host failed:`, error);
    }
  };

  const { log, snapshot: snapshotLogs } = createExtensionLogBuffer({
    logger,
    prefix,
    currentGen: () => gen,
    push: (entries) => {
      for (const [host, entry] of windowHosts) {
        if (entry.ready) postToWindowHost(host, { type: "extension-host/logs", entries });
      }
    },
  });
  const postToChild = (
    message: MainToExtensionHostMessage,
    transfer?: Electron.MessagePortMain[],
  ) => {
    try {
      child?.postMessage(message, transfer);
    } catch (error) {
      logger.warn(`${prefix()} post to extension host failed:`, error);
    }
  };

  const setStatus = (next: ExtensionHostStatus) => {
    status = next;
    log("info", `status=${next.state}${next.reason ? ` reason=${next.reason}` : ""}`, {
      gen: next.gen,
    });
    for (const [host, entry] of windowHosts) {
      if (entry.ready) postToWindowHost(host, { type: "extension-host/status", status });
    }
  };

  /** 同一时刻只给一个 Window Host 牵线；当前没有时，给下一个就绪的 Window Host。 */
  const pair = () => {
    if (!child || !childReady || disposing) return;
    const target =
      paired && windowHosts.get(paired)?.ready
        ? paired
        : ([...windowHosts].find(([, entry]) => entry.ready)?.[0] ?? null);
    if (!target) return;
    const { port1, port2 } = new MessageChannelMain();
    postToWindowHost(target, { type: "extension-host/pair", gen }, [port1]);
    postToChild({ type: "extension-host/attach-window", gen }, [port2]);
    paired = target;
    log("info", `paired window host pid=${target.pid ?? "unknown"}`);
  };

  const stopProbe = () => {
    if (probeTimer) clearInterval(probeTimer);
    probeTimer = null;
    awaitingProbe = false;
    probeMisses = 0;
  };

  const startProbe = (target: ElectronUtilityProcess) => {
    stopProbe();
    probeTimer = setInterval(() => {
      if (child !== target) return;
      if (awaitingProbe) {
        probeMisses += 1;
        if (probeMisses >= PROBE_MAX_MISSES) {
          // 探测由扩展进程的事件循环回应；连续不回应说明某个扩展卡死了事件循环。
          log(
            "error",
            `unresponsive: ${probeMisses} probes missed in ${(probeMisses * PROBE_INTERVAL_MS) / 1000}s, killing pid=${target.pid ?? "unknown"}`,
          );
          stopProbe();
          exitIntent = "unresponsive";
          target.kill();
          return;
        }
      }
      probeSeq += 1;
      awaitingProbe = true;
      postToChild({ type: "extension-host/probe", seq: probeSeq });
    }, PROBE_INTERVAL_MS);
  };

  const relayStream = (
    stream: NodeJS.ReadableStream | null | undefined,
    level: "info" | "warn",
  ) => {
    stream?.on("data", (data: Buffer) => {
      for (const line of data.toString().split(/\r?\n/)) {
        if (line.trim()) log(level, `[${level === "info" ? "stdout" : "stderr"}] ${line}`);
      }
    });
  };

  /** 设置页的网络出口：每次启动前读一次，所以改设置后「重新加载扩展」即生效。读失败时只用 Main 环境。 */
  const readNetworkSettings = async (): Promise<ExtensionHostNetworkSettings> => {
    if (!deps.readNetworkSettings) return {};
    try {
      return await deps.readNetworkSettings();
    } catch (error) {
      log(
        "warn",
        `network settings unavailable; using the main process environment (${error instanceof Error ? error.name : "unknown"})`,
      );
      return {};
    }
  };

  const spawn = () => {
    if (disposing) return;
    restartTimer = null;
    gen += 1;
    const myGen = gen;
    childReady = false;
    setStatus({ state: "starting", gen: myGen });
    void readNetworkSettings().then((network) => {
      // 读设置期间又重启（gen 变了）或开始退出：这一代作废，不再 fork。
      if (disposing || gen !== myGen) return;
      fork(myGen, network);
    });
  };

  const fork = (myGen: number, network: ExtensionHostNetworkSettings) => {
    const env = buildExtensionHostEnv(process.env, process.platform, network);
    log("info", `network ${describeNetworkSources(network)}`, { gen: myGen });
    const next = electronUtilityProcess.fork(extensionHostModulePath, [], {
      serviceName: "acode-extension-host",
      execArgv: ["--no-warnings"],
      env,
      stdio: "pipe",
    });
    child = next;
    // pid 在 spawn 事件之后才可用。
    next.once("spawn", () => {
      log("info", `forked extension host pid=${next.pid ?? "unknown"}`, { gen: myGen });
    });
    relayStream(next.stdout, "info");
    relayStream(next.stderr, "warn");
    next.on("message", (raw: unknown) => {
      if (child !== next) return;
      const parsed = extensionHostToMainMessageSchema.safeParse(raw);
      if (!parsed.success) return;
      const message = parsed.data;
      if (message.type === "extension-host/probe-ack") {
        awaitingProbe = false;
        probeMisses = 0;
        return;
      }
      if (message.type === "extension-host/log") {
        log(message.level, message.message, {
          gen: myGen,
          ...(message.pluginId ? { pluginId: message.pluginId } : {}),
        });
        return;
      }
      if (message.type === "extension-host/ready") {
        childReady = true;
        setStatus({ state: "running", gen: myGen });
        pair();
        return;
      }
      if (message.type === "extension-host/request-restart") {
        log("info", `planned restart requested: ${message.reason}`, { gen: myGen });
        restart("planned");
      }
    });
    next.once("exit", (code) => onExit(next, myGen, code));
    postToChild({ type: "extension-host/init", gen: myGen });
    startProbe(next);
  };

  const onExit = (exited: ElectronUtilityProcess, exitedGen: number, code: number) => {
    if (forceKillTimer) clearTimeout(forceKillTimer);
    forceKillTimer = null;
    if (child !== exited) return;
    stopProbe();
    child = null;
    childReady = false;
    const intent = exitIntent;
    exitIntent = null;
    log("info", `extension host exited code=${code} intent=${intent ?? "crash"}`, {
      gen: exitedGen,
    });
    if (disposing || intent === "dispose") return;
    if (intent === "planned") {
      // 计划重启与重新加载不计入崩溃预算。
      spawn();
      return;
    }
    const now = Date.now();
    crashTimes = [...crashTimes.filter((time) => now - time < CRASH_WINDOW_MS), now];
    const reason = intent === "unresponsive" ? "unresponsive" : `crashed (code=${code})`;
    if (crashTimes.length > MAX_AUTO_RESTARTS) {
      log(
        "error",
        `crash budget exhausted (${crashTimes.length} in ${CRASH_WINDOW_MS / 60_000} min); not restarting`,
        { gen: exitedGen },
      );
      setStatus({ state: "stopped", gen: exitedGen, reason });
      return;
    }
    const delay = RESTART_BACKOFF_MS[crashTimes.length - 1]!;
    setStatus({ state: "restarting", gen: exitedGen, reason });
    log("warn", `restarting in ${delay}ms (restart ${crashTimes.length}/${MAX_AUTO_RESTARTS})`, {
      gen: exitedGen,
    });
    restartTimer = setTimeout(spawn, delay);
  };

  /** 让当前进程优雅退出（deactivate 共用 1 秒），1.5 秒后强杀。退出后按 intent 决定是否重启。 */
  const stopChild = (intent: ExitIntent) => {
    const target = child;
    if (!target) return;
    stopProbe();
    exitIntent = intent;
    postToChild({ type: "extension-host/dispose" });
    if (forceKillTimer) clearTimeout(forceKillTimer);
    forceKillTimer = setTimeout(() => {
      if (child === target) {
        log("warn", `dispose timed out; force killing pid=${target.pid ?? "unknown"}`);
        target.kill();
      }
    }, DISPOSE_FORCE_KILL_MS);
  };

  const restart = (intent: "planned") => {
    if (disposing) return;
    if (restartTimer) clearTimeout(restartTimer);
    restartTimer = null;
    if (child) stopChild(intent);
    else spawn();
  };

  const trackWindowHost = (host: ElectronUtilityProcess): void => {
      if (windowHosts.has(host)) return;
      const entry: WindowHostEntry = { ready: false };
      windowHosts.set(host, entry);
      host.on("message", (raw: unknown) => {
        const parsed = extensionWindowToMainMessageSchema.safeParse(raw);
        if (!parsed.success) return;
        if (parsed.data.type === "extension-host/window-ready") {
          entry.ready = true;
          postToWindowHost(host, { type: "extension-host/status", status });
          // 扩展进程只在有 Window Host 能给它插件清单时才需要：首个 Window Host 就绪时拉起。
          if (gen === 0) spawn();
          else if (!paired || paired === host) pair();
          return;
        }
        if (parsed.data.type === "extension-host/reload") {
          log("info", "reload requested; crash budget reset");
          crashTimes = [];
          restart("planned");
          return;
        }
        if (parsed.data.type === "extension-host/logs-request") {
          // 当场回缓冲：seq 在缓冲里连续，sinceSeq 之后的部分直接切片。
          // 还没推出的 pendingLogs 也已在缓冲里，之后到达的那一批由 Renderer 按 seq 去重。
          const { requestId } = parsed.data;
          const { entries, lastSeq } = snapshotLogs(parsed.data.input.sinceSeq);
          postToWindowHost(host, {
            type: "extension-host/logs-snapshot",
            requestId,
            entries,
            lastSeq,
          });
        }
      });
      host.once("exit", () => {
        windowHosts.delete(host);
        if (paired !== host) return;
        paired = null;
        pair();
      });
  };

  return {
    trackWindowHost,
    dispose() {
      if (disposePromise) return disposePromise;
      disposing = true;
      if (restartTimer) clearTimeout(restartTimer);
      restartTimer = null;
      const target = child;
      if (!target) {
        disposePromise = Promise.resolve();
        return disposePromise;
      }
      disposePromise = new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          try {
            target.kill();
          } catch {
            // 忽略。
          }
          resolve();
        }, DISPOSE_FORCE_KILL_MS);
        target.once("exit", () => {
          clearTimeout(timer);
          resolve();
        });
        stopProbe();
        exitIntent = "dispose";
        postToChild({ type: "extension-host/dispose" });
      });
      return disposePromise;
    },
  };
}
