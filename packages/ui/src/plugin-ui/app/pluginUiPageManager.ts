// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；窗口级沙箱页面 owner 管理。

/** 窗口级页面 owner。视图只持锚点租约，切位置不会销毁 controller 或活页面。 */
export interface ManagedPluginPage {
  readonly key: string;
  readonly task: string;
  visible: boolean;
  busy(): boolean;
  running(): boolean;
  suspend(): void | Promise<boolean | void>;
  destroy(): void;
}

/** 任务上限：超过就尝试回收一个完全空闲的任务（页面都不可见且不忙）。 */
const MAX_TASKS = 30;
/** 同时在飞的沙箱数量上限：超过就回收一个空闲页面。 */
const MAX_ALLOCATED = 64;
/** 不可见且不忙的页面多久后挂起（保留可恢复状态，不占执行资源）。 */
const IDLE_SUSPEND_MS = 5 * 60_000;

export class PluginUiPageManager<T extends ManagedPluginPage> {
  private readonly allocated = new Set<T>();
  private admission: Promise<void> = Promise.resolve();
  private readonly pages = new Map<string, T>();
  private readonly tasks = new Map<string, Set<string>>();
  private readonly timers = new Map<string, () => void>();
  private readonly pendingAdds = new Map<T, { cancelled: boolean }>();

  constructor(
    private readonly timer: (run: () => void, ms: number) => () => void,
    private readonly clearTask: (task: string) => void,
    private readonly changed: (key: string) => void = () => {},
  ) {}

  get(key: string): T | undefined {
    return this.pages.get(key);
  }

  add(page: T): Promise<void> {
    const admission = { cancelled: false };
    this.pendingAdds.set(page, admission);
    const pending = this.admission
      .then(async () => {
        if (admission.cancelled) throw new Error("MCP App task was removed");
        if (this.pages.has(page.key)) throw new Error("Duplicate MCP App page owner");
        if (!this.tasks.has(page.task) && this.tasks.size >= MAX_TASKS) {
          let evicted = false;
          for (const [task, keys] of this.tasks) {
            const candidates = [...keys]
              .map((key) => this.pages.get(key))
              .filter((candidate): candidate is T => candidate !== undefined);
            if (candidates.some((candidate) => candidate.visible || candidate.busy())) continue;
            let idle = true;
            for (const background of candidates) {
              if ((await background.suspend()) === false) {
                idle = false;
                break;
              }
            }
            if (admission.cancelled) throw new Error("MCP App task was removed");
            if (candidates.some((candidate) => candidate.visible || candidate.busy())) continue;
            if (!idle) continue;
            this.removeTask(task);
            evicted = true;
            break;
          }
          if (!evicted) throw new Error("MCP App task capacity reached");
        }
        const keys = this.tasks.get(page.task) ?? new Set<string>();
        this.tasks.delete(page.task);
        this.tasks.set(page.task, keys);
        keys.add(page.key);
        this.pages.set(page.key, page);
      })
      .finally(() => this.pendingAdds.delete(page));
    this.admission = pending.catch(() => undefined);
    return pending;
  }

  reserve(page: T): Promise<void> {
    const pending = this.admission.then(async () => {
      if (this.allocated.has(page)) return;
      if (this.pages.get(page.key) !== page) throw new Error("MCP App page was removed");
      const running = [...this.allocated];
      if (running.length < MAX_ALLOCATED) {
        this.allocated.add(page);
        return;
      }
      for (const candidate of running) {
        if (candidate.visible || candidate.busy()) continue;
        if ((await candidate.suspend()) === false) continue;
        this.allocated.delete(candidate);
        // 回收等待期间任务可能被删除；旧 admission 不得重新占用已经撤销的槽位。
        if (this.pages.get(page.key) !== page) throw new Error("MCP App page was removed");
        this.allocated.add(page);
        return;
      }
      throw new Error("MCP App sandbox capacity reached");
    });
    this.admission = pending.catch(() => undefined);
    return pending;
  }

  released(page: T): void {
    this.allocated.delete(page);
  }

  visibility(page: T, visible: boolean): void {
    if (this.pages.get(page.key) !== page) return;
    page.visible = visible;
    this.timers.get(page.key)?.();
    this.timers.delete(page.key);
    if (visible) {
      const keys = this.tasks.get(page.task)!;
      this.tasks.delete(page.task);
      this.tasks.set(page.task, keys);
    } else
      this.timers.set(
        page.key,
        this.timer(() => {
          this.timers.delete(page.key);
          if (!page.visible && !page.busy()) page.suspend();
        }, IDLE_SUSPEND_MS),
      );
  }

  settled(page: T): void {
    if (this.pages.get(page.key) !== page) return;
    if (!page.visible && !page.busy() && !this.timers.has(page.key)) page.suspend();
  }

  removeTask(task: string): void {
    for (const [page, pending] of this.pendingAdds) {
      if (page.task === task) pending.cancelled = true;
    }
    const keys = this.tasks.get(task);
    if (!keys) return;
    this.tasks.delete(task);
    for (const key of keys) {
      const page = this.pages.get(key);
      this.pages.delete(key);
      this.timers.get(key)?.();
      this.timers.delete(key);
      page?.destroy();
      this.changed(key);
    }
    this.clearTask(task);
  }

  clear(): void {
    for (const pending of this.pendingAdds.values()) pending.cancelled = true;
    for (const task of this.tasks.keys()) this.removeTask(task);
  }
}
