// Modified by ACode: ported from zai-org/ZCode v4.0.0 with local modifications.
import type { WorktreeCreationFact } from "@acode/contracts";

/**
 * 待持久化 "已创建 worktree" 事实的所有者（上游 v4 A1 移植，CLI-05 I8 同款 owner 纪律，
 * specs/runtime-state-ownership.md）。只在新建会话首轮之前记录一次；重复调用（命令重试）
 * 保持第一次的事实。consume「读取即清空」，持久化 await 期间的新记录留给下一次。
 */
export interface RuntimeWorktreeCreationView {
  readonly pendingWorktreeCreation: WorktreeCreationFact | undefined;
}

export interface RuntimeWorktreeCreationPort {
  /** 只记录一次（??= 语义）；已有事实时忽略后续调用。 */
  recordPendingWorktreeCreation(fact: WorktreeCreationFact): void;
  /** 原子取出并清空；空时返回 undefined。 */
  consumePendingWorktreeCreation(): WorktreeCreationFact | undefined;
}

class RuntimeWorktreeCreationOwner {
  #fact: WorktreeCreationFact | undefined;

  get fact(): WorktreeCreationFact | undefined {
    return this.#fact;
  }

  readonly port: RuntimeWorktreeCreationPort = Object.freeze({
    recordPendingWorktreeCreation: (fact: WorktreeCreationFact): void => {
      this.#fact ??= Object.freeze({ ...fact });
    },
    consumePendingWorktreeCreation: (): WorktreeCreationFact | undefined => {
      const current = this.#fact;
      this.#fact = undefined;
      return current;
    },
  });
}

const owners = new WeakMap<object, RuntimeWorktreeCreationOwner>();

/** 构造期绑定一次；重复初始化不能替换已有 owner 或 getter。 */
export function initializeRuntimeWorktreeCreation(runtime: object): void {
  if (owners.has(runtime)) return;
  const owner = new RuntimeWorktreeCreationOwner();
  Object.defineProperty(runtime, "pendingWorktreeCreation", {
    configurable: false,
    enumerable: true,
    get: () => owner.fact,
  });
  owners.set(runtime, owner);
}

export function getRuntimeWorktreeCreationPort(runtime: object): RuntimeWorktreeCreationPort {
  const owner = owners.get(runtime);
  if (!owner) throw new Error("Runtime worktree creation owner is not initialized");
  return owner.port;
}