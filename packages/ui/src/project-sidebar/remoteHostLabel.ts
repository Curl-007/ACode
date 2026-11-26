// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: 从上游 project-sidebar/RemoteHostSection.tsx 摘出这一个纯函数
// （本仓按 B2 裁决没有远端连接状态 UI，不需要该文件其余部分）。
//
// spec: packages/ui/specs/settings-archives.md
import type { RemoteProjectHost } from "@/project-sidebar/contract.js";

/** 主机在归档列表里的显示名：优先用用户能认出的目标标识，缺 target 时退回 host id。 */
export function remoteHostLabel(host: RemoteProjectHost): string {
  const target = host.target;
  if (!target) return host.id;
  switch (target.kind) {
    case "ssh":
      return `${target.username}@${target.host}`;
    case "docker":
      return target.container;
    case "wsl":
      return target.distro || "WSL";
    case "server":
      return target.name || target.url;
  }
}
