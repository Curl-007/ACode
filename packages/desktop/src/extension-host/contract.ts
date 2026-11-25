// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；Supervisor 类型在 main/extensionHostSupervisor.ts
//（main tsconfig rootDir 不含本目录，跨目录类型 import 会被 TS6059/6307 拒绝）。
// extension-host 模块的公开契约面（spec: extension-host-port.md §1、§5）。
export type { ExtensionHostNetworkSettings } from "@acode/shared/extension-host";
