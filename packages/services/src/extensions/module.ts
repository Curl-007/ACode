// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: B1-a requires（plugins 是 unmanaged services 子域，经 services 声明）；
// B1-d 追加 session-control（会话能力经 App facade 契约调用）。
// extensions 模块清单（architecture-governance managed 模块）。
// app 层：Window Host 扩展门面（静态表 owner、能力网关、视图中转）；
// node:fs 只在 manifestReader（读 plugin.json），经 app 层异步 IO。
export const extensionsModule = {
  id: "extensions",
  requires: [
    "shared",
    "extension-host-protocol",
    "rpc",
    "services",
    "session-control",
    "project",
    "project-storage",
  ],
  provides: ["extensions-service", "extension-views-service"],
} as const;
