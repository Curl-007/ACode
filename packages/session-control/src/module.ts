// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename（@acode/session-control）；测试转 node:test。
export const sessionControlModule = {
  id: "session-control",
  requires: [],
  provides: ["cli-session-control", "app-session-control"],
  publicEntrypoints: [
    "contract.ts",
    "application/cli/index.ts",
    "application/app/index.ts",
    "testing/index.ts",
  ],
  layers: { contract: "contract", domain: "domain", app: "application" },
} as const;
