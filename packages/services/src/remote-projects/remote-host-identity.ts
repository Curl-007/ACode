// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename; connection-membership (Source Server profiles) deferred.
// Spec: packages/services/specs/project-storage-port.md (B2-b).
import {
  buildRemoteWorkspaceIdentity,
  remoteHostIdFromWorkspaceIdentity,
  type RemoteTarget,
} from "@acode/shared";

export function remoteProjectHostIdForTarget(target: RemoteTarget): string {
  const hostId = remoteHostIdFromWorkspaceIdentity(buildRemoteWorkspaceIdentity("/", target));
  if (!hostId) throw new Error("remote-project.invalid-host-identity");
  return hostId;
}
