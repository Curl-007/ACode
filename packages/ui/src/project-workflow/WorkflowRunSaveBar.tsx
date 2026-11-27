// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: 把上游 WorkflowRunSaveControls 的 leading 芯片 + trailing 动词收成一条，
// 保存弹层改为自绘（上游 WorkflowSavePopover 依赖「交给模型提炼」契约），
// 不接 SavedWorkflowLaunchDialog（spec §4）。
//
// run 详情侧板的「保存 / 再次运行」条（spec: packages/ui/specs/workflow-run-save.md）。
//
// 只负责画：事实与命令来自 useWorkflowRunSave；本组件持有的是弹层的草稿输入与覆盖确认。
import { useState } from "react";
import { BookmarkPlusIcon, PlayIcon } from "lucide-react";
import type { V4SavedWorkflowScope } from "@acode/shared/acode-protocol-v4";
import { Button } from "@/components/ui/button.js";
import { Input } from "@/components/ui/input.js";
import { Label } from "@/components/ui/label.js";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover.js";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select.js";
import { Spinner } from "@/components/ui/spinner.js";
import { useACodeIntl } from "@/i18n/IntlProvider.js";
import { useWorkflowRunSave, type WorkflowRunSaveTarget } from "./useWorkflowRunSave.js";

/**
 * 保存条。`canSave` 是「保存」动词的灰度门（只有跑完的 run 才摆）；
 * 已保存的芯片不受它影响——那是磁盘上的事实。
 */
export function WorkflowRunSaveBar({
  canSave,
  ...target
}: WorkflowRunSaveTarget & { canSave: boolean }) {
  const { intl } = useACodeIntl();
  const msg = (id: string) => intl.formatMessage({ id: `workflow.runSave.${id}` });
  const controller = useWorkflowRunSave(target);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [scope, setScope] = useState<V4SavedWorkflowScope>("project");
  const [needsOverwrite, setNeedsOverwrite] = useState(false);

  const submit = async (overwrite?: boolean) => {
    try {
      const result = await controller.save({
        name: name.trim(),
        meta: { description: description.trim() || name.trim() },
        scope,
        ...(overwrite === undefined ? {} : { overwrite }),
      });
      if (result.ok) {
        setOpen(false);
        setNeedsOverwrite(false);
        return;
      }
      // 同名不是错误而是需要用户再确认一次：把按钮换成「覆盖保存」。
      setNeedsOverwrite(result.reason === "target_exists");
    } catch {
      // 传输层错误：控制器已把 saveError 置成 generic，弹层留在原处。
      setNeedsOverwrite(false);
    }
  };

  // 还没查回来：不画任何按钮，避免先闪一下「保存」再翻成「已保存」。
  if (controller.state === undefined) return null;
  // 没有已保存定义、又不是跑完的 run：这一条整条缺席。
  if (controller.entry === undefined && !canSave) return null;

  if (controller.entry) {
    return (
      <div data-testid="workflow-run-save-bar" data-saved="true" className="flex items-center gap-2">
        <span className="min-w-0 truncate text-ui-sm text-foreground-subtle">
          {msg("savedAs")} <span className="font-mono">{controller.entry.name}</span>
        </span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="rounded-lg"
          data-testid="workflow-run-relaunch"
          disabled={controller.launching}
          onClick={() => void controller.launch()}
        >
          {controller.launching ? <Spinner className="size-3.5" /> : <PlayIcon className="size-3.5" />}
          {msg("relaunch")}
        </Button>
        {controller.launchError ? (
          <span role="alert" className="text-ui-sm text-destructive">
            {/* 启动失败复用中枢已有的错误词表，不另造一套。 */}
            {intl.formatMessage({ id: `workflows.hub.launch.error.${controller.launchError}` })}
          </span>
        ) : null}
      </div>
    );
  }

  return (
    <div data-testid="workflow-run-save-bar" data-saved="false" className="flex items-center gap-2">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button type="button" variant="outline" size="sm" className="rounded-lg">
            <BookmarkPlusIcon className="size-3.5" />
            {msg("save")}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-80">
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="workflow-run-save-name">{msg("nameLabel")}</Label>
              <Input
                id="workflow-run-save-name"
                data-testid="workflow-run-save-name"
                value={name}
                placeholder={msg("namePlaceholder")}
                onChange={(event) => {
                  setName(event.target.value);
                  setNeedsOverwrite(false);
                }}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="workflow-run-save-description">{msg("descriptionLabel")}</Label>
              <Input
                id="workflow-run-save-description"
                data-testid="workflow-run-save-description"
                value={description}
                placeholder={msg("descriptionPlaceholder")}
                onChange={(event) => setDescription(event.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="workflow-run-save-scope">{msg("scopeLabel")}</Label>
              <Select value={scope} onValueChange={(next) => setScope(next as V4SavedWorkflowScope)}>
                <SelectTrigger id="workflow-run-save-scope" size="lg" className="h-9 w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="project">{msg("scope.project")}</SelectItem>
                  <SelectItem value="global">{msg("scope.global")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {controller.saveError ? (
              <p role="alert" data-testid="workflow-run-save-error" className="text-ui-sm text-destructive">
                {msg(
                  needsOverwrite ? "error.target_exists" : `error.${controller.saveError}`,
                )}
              </p>
            ) : null}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>
                {msg("cancel")}
              </Button>
              <Button
                type="button"
                size="sm"
                data-testid="workflow-run-save-submit"
                disabled={controller.saving || name.trim().length === 0}
                onClick={() => void submit(needsOverwrite ? true : undefined)}
              >
                {controller.saving ? <Spinner className="size-3.5" /> : null}
                {msg(needsOverwrite ? "overwrite" : "submit")}
              </Button>
            </div>
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}
