// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename; B3-b integration adaptations recorded in session-control-port.md.
import { appControlProtocol } from "./contract.js";

export const appControlListExample = appControlProtocol.listProjects.params.parse({
  callerSessionId: "root-session",
  callId: "tool-call",
  input: {},
});
