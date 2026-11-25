// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename; B3-b integration adaptations recorded in session-control-port.md.
import type { AppControlBinding, AppControlService } from "#src/app-control/contract.js";

export async function discoverAppSessions(service: AppControlService, binding: AppControlBinding) {
  const context = await service.bind(binding);
  return service.control.listSessions(context, { archived: "exclude" });
}
