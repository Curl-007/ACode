import type { UtilityProcess } from "electron";
import type { ExtensionHostNetworkSettings } from "@acode/shared/extension-host";
export type { ExtensionHostNetworkSettings };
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
//# sourceMappingURL=contract.d.ts.map