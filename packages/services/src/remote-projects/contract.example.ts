// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename; connection-membership (Source Server profiles) deferred.
// Spec: packages/services/specs/project-storage-port.md (B2-b).
import type { IRemoteProjectService, RemoteProjectCache } from "#src/remote-projects/contract.js";

export async function refreshAddedProject(
  service: IRemoteProjectService,
  entryId: string,
  read: () => Promise<RemoteProjectCache>,
): Promise<boolean> {
  const entry = (await service.readDirectory()).entries.find((item) => item.id === entryId);
  if (!entry) return false;
  const project = await read();
  return service.refreshEntry({ entryId, expectedLastSyncedAt: entry.lastSyncedAt, project });
}
