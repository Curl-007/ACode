// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode:
// - 只保留本机单 Host 创建/编辑/软删/恢复。ACode 无 `ProjectDevice` 设备全集、
//   `useRemoteBoundaryAcknowledgement`、`selectDirectories()`（多选）与 `useProjectDirectoryServices`，
//   因此去掉设备切换、远程浏览与边界确认；远端项目通过既有远程连接流程创建。
// - 目录选择走 `IPlatformService.selectDirectory()`（单目录）与 `DirectoryBrowser`（Host 文件列表）。
// - 保留文件夹信任确认（一次性，不持久化）。
import { useEffect, useRef, useState } from "react";
import { FolderPlus, LoaderCircle, Monitor, Plus, X } from "lucide-react";
import type { IProjectService, VirtualProject } from "@/project-sidebar/contract.js";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog.js";
import { Button } from "@/components/ui/button.js";
import { Input } from "@/components/ui/input.js";
import { DirectoryBrowser } from "@/DirectoryBrowser.js";
import { useOptionalPlatform } from "@/hooks/usePlatform.js";
import { useBaseWorkspaceServices } from "@/hooks/useWorkspaceServices.js";
import { useACodeIntl } from "@/i18n/IntlProvider.js";
import { getPathLeaf } from "@/lib/path.js";
import { logger } from "@/logger.js";
import {
  ProjectFolderTrustDialog,
  type ProjectFolderTrustRequest,
} from "@/project-sidebar/ProjectFolderTrustDialog.js";
import { formatProjectError } from "@/project-sidebar/view.js";

const FIELD_LABEL = "text-ui-sm font-medium text-foreground";

export function ProjectEditor({
  project,
  initialRoots = [],
  projects,
  service,
  onClose,
  onSaved,
}: {
  project: VirtualProject | null;
  initialRoots?: string[];
  projects: VirtualProject[];
  service: IProjectService;
  onClose(): void;
  onSaved(project: VirtualProject): Promise<void>;
}) {
  const { intl } = useACodeIntl();
  const platform = useOptionalPlatform();
  const services = useBaseWorkspaceServices();
  const msg = (id: string) => intl.formatMessage({ id: `project.${id}` });
  const [name, setName] = useState(project?.name ?? "");
  const [roots, setRoots] = useState(project?.roots.map((root) => root.rootPath) ?? initialRoots);
  const [primary, setPrimary] = useState(
    project?.roots.find((root) => root.isPrimary)?.rootPath ?? initialRoots[0] ?? "",
  );
  const [browsing, setBrowsing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<VirtualProject | null>(null);
  const [folderTrust, setFolderTrust] = useState<ProjectFolderTrustRequest | null>(null);
  const saveFlight = useRef<{ cancelTrust?: () => void } | null>(null);
  const alive = useRef(true);
  const epoch = useRef(0);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      epoch.current++;
      saveFlight.current?.cancelTrust?.();
    };
  }, []);
  const current = (request: number) => alive.current && epoch.current === request;
  const addRoots = (values: string[]) => {
    const next = [...new Set([...roots, ...values.filter(Boolean)])];
    setRoots(next);
    if (!roots.length) setPrimary(next[0] ?? "");
    setBrowsing(false);
  };
  const browse = async () => {
    const request = ++epoch.current;
    setBusy(true);
    setError(null);
    try {
      if (!platform) {
        setBrowsing(true);
        return;
      }
      const selected = await platform.selectDirectory();
      if (current(request) && selected) addRoots([selected]);
    } catch (cause) {
      logger.warn("[ProjectEditor] 目录选择失败", cause);
      if (current(request)) setError(formatProjectError(cause, intl.formatMessage));
    } finally {
      if (current(request)) setBusy(false);
    }
  };
  const requestTrust = (pendingRoots: string[]) =>
    new Promise<boolean>((resolve) => {
      const request: ProjectFolderTrustRequest = {
        roots: pendingRoots,
        ...(name.trim() ? { projectName: name.trim() } : {}),
        restoring: false,
        resolve(accepted) {
          setFolderTrust(null);
          resolve(accepted);
        },
      };
      saveFlight.current = { cancelTrust: () => request.resolve(false) };
      setFolderTrust(request);
    });
  const save = async () => {
    if (saveFlight.current || busy) return;
    const flight: { cancelTrust?: () => void } = {};
    saveFlight.current = flight;
    const request = epoch.current;
    const canCommit = () => current(request);
    setBusy(true);
    setError(null);
    try {
      if (created) {
        await onSaved(created);
        if (canCommit()) onClose();
        return;
      }
      if (!roots.length) throw new Error(msg("noFolders"));
      // 信任确认只在真正提交前做一次；取消保留表单。
      if (!project && !(await requestTrust(roots))) return;
      if (!canCommit()) return;
      const saved = await service.saveProject({
        ...(project ? { id: project.id } : {}),
        name: name.trim() || undefined,
        defaultName: getPathLeaf(roots[0]!) || undefined,
        roots,
        primaryRoot: primary || roots[0],
      });
      if (!canCommit()) return;
      setCreated(saved);
      await onSaved(saved);
      if (canCommit()) onClose();
    } catch (cause) {
      logger.warn("[ProjectEditor] 保存项目失败", cause);
      if (canCommit()) setError(formatProjectError(cause, intl.formatMessage));
    } finally {
      if (saveFlight.current === flight) saveFlight.current = null;
      if (canCommit()) setBusy(false);
    }
  };
  const removeRoot = (rootPath: string) => {
    const next = roots.filter((root) => root !== rootPath);
    setRoots(next);
    if (primary === rootPath) setPrimary(next[0] ?? "");
  };
  const existingDeleted = projects.filter((candidate) => candidate.deleted && !project);
  return (
    <>
      <Dialog open onOpenChange={(open) => !open && onClose()}>
        <DialogContent className="max-h-dvh overflow-y-auto sm:max-w-lg">
          <DialogTitle className="pr-8 text-ui-lg font-semibold">
            {project ? msg("edit") : msg("new")}
          </DialogTitle>
          <div className="grid min-w-0 gap-3">
            <label className="grid gap-1.5">
              <span className={FIELD_LABEL}>{msg("name")}</span>
              <Input
                value={name}
                data-testid="project-name-input"
                placeholder={roots[0] ? getPathLeaf(roots[0]) : msg("name")}
                onChange={(event) => setName(event.target.value)}
              />
            </label>
            <div className="grid gap-1.5">
              <span className={FIELD_LABEL}>{msg("folders")}</span>
              <ul className="grid min-w-0 gap-1.5">
                {roots.map((root) => (
                  <li
                    key={root}
                    className="flex min-w-0 items-center gap-2 rounded-md border border-border px-2 py-1.5"
                  >
                    <button
                      type="button"
                      className={`shrink-0 text-ui-sm ${primary === root ? "text-foreground" : "text-foreground-subtle"}`}
                      data-testid="project-set-primary"
                      onClick={() => setPrimary(root)}
                    >
                      {primary === root ? msg("primaryBadge") : msg("setPrimary")}
                    </button>
                    <span className="min-w-0 flex-1 break-all font-mono text-ui-sm">{root}</span>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={msg("removeFolder")}
                      data-testid="project-remove-folder"
                      onClick={() => removeRoot(root)}
                    >
                      <X className="size-3.5" />
                    </Button>
                  </li>
                ))}
              </ul>
              <Button
                variant="secondary"
                size="sm"
                className="w-fit gap-1.5"
                data-testid="project-add-folder"
                disabled={busy}
                onClick={() => void browse()}
              >
                {busy ? (
                  <LoaderCircle className="size-3.5 animate-spin" />
                ) : (
                  <FolderPlus className="size-3.5" />
                )}
                {msg("addFolder")}
              </Button>
            </div>
            {existingDeleted.length ? (
              <div className="grid gap-1.5">
                <span className={FIELD_LABEL}>{msg("restore")}</span>
                <p className="text-ui-sm text-foreground-subtle">{msg("restoreDescription")}</p>
                <div className="flex flex-wrap gap-1.5">
                  {existingDeleted.map((candidate) => (
                    <Button
                      key={`${candidate.hostId}:${candidate.id}`}
                      variant="ghost"
                      size="sm"
                      className="gap-1.5"
                      data-testid="project-restore-candidate"
                      onClick={() =>
                        void service
                          .restoreProject(candidate.id, candidate.hostId)
                          .then(() => onSaved(candidate))
                          .catch((cause) => setError(formatProjectError(cause, intl.formatMessage)))
                      }
                    >
                      <Plus className="size-3.5" />
                      {candidate.name}
                    </Button>
                  ))}
                </div>
              </div>
            ) : null}
            {error ? (
              <p role="alert" className="text-ui-sm text-destructive">
                {error}
              </p>
            ) : null}
            <p className="flex items-center gap-1.5 text-ui-sm text-foreground-subtle">
              <Monitor className="size-3.5" />
              {msg("thisComputer")}
            </p>
          </div>
          <DialogDescription className="sr-only">{msg("description")}</DialogDescription>
          <DialogFooter>
            <Button variant="secondary" data-testid="project-cancel" onClick={onClose}>
              {msg("cancel")}
            </Button>
            <Button
              data-testid="project-save"
              disabled={busy || !roots.length}
              onClick={() => void save()}
            >
              {project ? msg("save") : msg("create")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {browsing ? (
        <Dialog open onOpenChange={(open) => !open && setBrowsing(false)}>
          <DialogContent className="max-h-dvh overflow-y-auto sm:max-w-lg">
            <DialogTitle>{msg("browse")}</DialogTitle>
            <DirectoryBrowser
              services={services}
              onSelect={(path) => addRoots([path])}
              onCancel={() => setBrowsing(false)}
            />
          </DialogContent>
        </Dialog>
      ) : null}
      {folderTrust ? (
        <ProjectFolderTrustDialog request={folderTrust} onClosed={() => setFolderTrust(null)} />
      ) : null}
    </>
  );
}
