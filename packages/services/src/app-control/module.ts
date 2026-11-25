// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename; B3-b integration adaptations recorded in session-control-port.md.
export const appControlModule = {
  id: "app-control",
  requires: [
    "session-control",
    "shared",
    "services",
    "session",
    "project",
    "provider",
    "project-storage",
    "remote-projects",
  ],
  provides: ["app-control"],
  publicEntrypoints: ["index.ts", "contract.ts", "discovery-directory.ts"],
} as const;
