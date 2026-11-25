// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename; B3-b integration adaptations recorded in session-control-port.md.
export const appControlProtocolModule = {
  id: "app-control-protocol",
  requires: ["session-control"],
  provides: ["app-control-protocol"],
  publicEntrypoints: ["index.ts", "contract.ts", "navigation.ts"],
} as const;
