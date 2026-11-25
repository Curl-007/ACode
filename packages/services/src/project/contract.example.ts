// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename. Spec: packages/services/specs/project-storage-port.md (B2-b).
import type { IProjectService } from "#src/project/contract.js";

export async function projectExample(service: IProjectService): Promise<string> {
  const project = await service.saveProject({
    roots: ["/workspace/frontend", "/workspace/backend"],
  });
  const directories = await service.readProjects();
  if (!directories.some((entry) => entry.id === project.id))
    throw new Error("Project not committed");
  const execution = await service.prepareSession({ projectId: project.id });
  return execution.workspacePath;
}

export async function openFolderExample(service: IProjectService, path: string): Promise<string> {
  return (await service.saveProject({ roots: [path], reuseExistingRoot: true })).id;
}
