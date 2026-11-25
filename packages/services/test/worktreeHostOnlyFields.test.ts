// 受管 worktree host-only 字段门（上游 v4 A1，specs/managed-worktree-port.md §6.7）。
// Symbol 键无法经 RPC 序列化伪造：renderer 经 facade 转发时必然缺席。
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CommandEnvelope } from "@acode/shared/acode-protocol-v4";
import { HOST_WORKTREE_COMMAND } from "../src/acode-agent/acodeAgent.js";
import {
  assertNoHostOnlyWorktreeFields,
  isHostWorktreeCommand,
} from "../src/acode-agent/acodeAgentService.js";

function envelope(type: string, payload: Record<string, unknown>): CommandEnvelope {
  return { type, payload, commandId: "cmd-1", clientId: "client-1" } as unknown as CommandEnvelope;
}

describe("worktree host-only field gate", () => {
  it("createSession 携带 cwd 或 worktreeCreation → 拒绝", () => {
    assert.throws(
      () => assertNoHostOnlyWorktreeFields(envelope("createSession", { cwd: "/wt" })),
      /worktree\.host-only-field/,
    );
    assert.throws(
      () =>
        assertNoHostOnlyWorktreeFields(
          envelope("createSession", { worktreeCreation: { path: "/wt" } }),
        ),
      /worktree\.host-only-field/,
    );
  });

  it("forkAssistant 携带 targetCwd → 拒绝；其他命令不受影响", () => {
    assert.throws(
      () => assertNoHostOnlyWorktreeFields(envelope("forkAssistant", { targetCwd: { cwd: "/wt" } })),
      /worktree\.host-only-field/,
    );
    assertNoHostOnlyWorktreeFields(envelope("forkAssistant", { target: { rowId: 1 } }));
    assertNoHostOnlyWorktreeFields(envelope("sendText", { cwd: "/wt" }));
    assertNoHostOnlyWorktreeFields(envelope("createSession", { workspaceId: "/repo" }));
  });

  it("stamp 判定：只有进程内 Symbol 键 === true 才算盖章；JSON 往返丢失", () => {
    const base = { workspacePath: "/repo", envelope: envelope("createSession", {}) };
    assert.equal(isHostWorktreeCommand(base), false);
    assert.equal(isHostWorktreeCommand({ ...base, [HOST_WORKTREE_COMMAND]: true }), true);
    // RPC 序列化往返后 Symbol 键必然缺席（renderer 无法伪造）。
    const roundTripped = JSON.parse(JSON.stringify({ ...base, [HOST_WORKTREE_COMMAND]: true }));
    assert.equal(isHostWorktreeCommand(roundTripped), false);
    // 字符串同名键不是 Symbol 键，不算盖章。
    assert.equal(
      isHostWorktreeCommand({ ...base, "acode.hostWorktreeCommand": true } as never),
      false,
    );
  });
});