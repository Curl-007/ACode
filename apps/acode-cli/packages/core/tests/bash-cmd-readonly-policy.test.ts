// cmd.exe 只读判定（apps/acode-cli/specs/bash-cmd-readonly-policy.md §3）。
// 来源：测试场景移植自 zai-org/ZCode v4.0.0（Apache-2.0），vitest→node:test 改写。
// Modified by ACode: test runner rewritten to node:test; host injection via setCmdReadonlyHostForTest.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, beforeEach, describe, it } from "node:test";
import type { ExecutionShellSelection } from "@acode/contracts";
import { PermissionService } from "../src/permission/service.js";
import { resolveRuntimePermissionCapability } from "../src/tool/executor/permission-capability.js";
import {
  isCmdExecutedShellSelection,
  setCmdReadonlyHostForTest,
} from "../src/tool/handlers/bash-cmd-readonly-policy.js";
import { bashToolEntry } from "../src/tool/handlers/bash.js";

const CMD_PATH = String.raw`C:\Windows\System32\cmd.exe`;
const SYSTEM_ROOT = String.raw`C:\Windows`;
const WINDOWS_ENV = {
  ComSpec: CMD_PATH,
  SystemRoot: SYSTEM_ROOT,
  PATH: String.raw`C:\Windows\System32;C:\Program Files\Git\cmd`,
  PATHEXT: ".COM;.EXE;.BAT;.CMD;.PY",
};

const FAKE_REALPATHS = new Map(
  [
    [SYSTEM_ROOT, SYSTEM_ROOT],
    [CMD_PATH, CMD_PATH],
    [String.raw`C:\Windows\SysWOW64\cmd.exe`, String.raw`C:\Windows\SysWOW64\cmd.exe`],
    [String.raw`C:\Links\system-cmd\cmd.exe`, CMD_PATH],
    [String.raw`C:\ws\cmd.exe`, String.raw`C:\ws\cmd.exe`],
    [String.raw`C:\Links\ws-cmd\cmd.exe`, String.raw`C:\ws\cmd.exe`],
    [String.raw`C:\x\pwsh.exe`, String.raw`C:\x\pwsh.exe`],
  ].map(([path, real]) => [path!.toLowerCase(), real!]),
);

function fakeRealpath(path: string): string | undefined {
  return FAKE_REALPATHS.get(path.toLowerCase());
}

function windowsHost(env: Record<string, string | undefined> = {}) {
  return { platform: "win32", env: { ...WINDOWS_ENV, ...env }, realpath: fakeRealpath };
}

const CMD_SELECTION: ExecutionShellSelection = {
  dialect: "cmd",
  display: { name: "CMD" },
  id: "cmd",
  path: CMD_PATH,
  source: "user-config",
};
const LEGACY_SELECTION: ExecutionShellSelection = {
  dialect: "legacy-shell",
  display: { name: "system shell" },
  source: "legacy-fallback",
};

const READ_ONLY_COMMANDS = [
  "dir",
  "dir /b /s src",
  "DIR",
  "type README.md",
  String.raw`findstr /n /i foo src\a.ts`,
  "where node",
  "where.exe git",
  "git status",
  "git log --oneline -10",
  "git diff",
];

const NOT_READ_ONLY_COMMANDS = [
  String.raw`type # & python x.py`,
  "dir & del x",
  "dir && del x",
  "dir | findstr a",
  "findstr a b > out.txt",
  String.raw`type %USERPROFILE%\x`,
  "dir ^& calc",
  'type "a" & calc',
  String.raw`type \\server\share\x`,
  "type //server/share/x",
  String.raw`type \??\UNC\server\share\x`,
  String.raw`dir \\?\C:\x`,
  "type con",
  "TYPE Con.txt",
  String.raw`type src\nul.txt`,
  "findstr /g:con a",
  String.raw`git -C D:\x status`,
  "git --git-dir x status",
  "git -c core.pager=calc log",
  "git push",
  "git status *",
  String.raw`C:\tools\findstr.exe a b`,
  String.raw`.\findstr a b`,
  "dir\ndel x",
  "dir\r\ndel x",
  "dir\u000bx",
  "@dir",
  "dir/b",
  "dir;x",
  "dir,x",
  "dir x=y",
  "(dir)",
  "type !x!",
  "type a`b",
  "findstr ＂a＂ b",
  "where 中文",
  "del x",
  "echo hi",
  "cmd /c dir",
  "",
];

let workingDirectory: string;
const tmpDirs: string[] = [];

beforeEach(() => {
  workingDirectory = mkdtempSync(join(tmpdir(), "acode-cmd-readonly-"));
  tmpDirs.push(workingDirectory);
  setCmdReadonlyHostForTest(windowsHost());
});

afterEach(() => {
  setCmdReadonlyHostForTest(undefined);
});

after(() => {
  for (const dir of tmpDirs) rmSync(dir, { force: true, recursive: true });
});

function capabilityFor(command: string, bashShellSelection: ExecutionShellSelection) {
  return resolveRuntimePermissionCapability(
    bashToolEntry,
    { command },
    { bashShellSelection, workingDirectory, workspaceRoot: workingDirectory },
  );
}

function decisionFor(
  command: string,
  bashShellSelection: ExecutionShellSelection,
  mode: "build" | "plan",
) {
  const capability = capabilityFor(command, bashShellSelection);
  return new PermissionService().checkPermission(
    { input: { command }, mode, riskLevel: capability.riskLevel, toolName: "Bash" },
    capability,
  ).decision;
}

describe("CMD read-only Bash policy", () => {
  for (const [label, selection] of [
    ["cmd", CMD_SELECTION],
    ["legacy-shell on Windows", LEGACY_SELECTION],
  ] as const) {
    describe(label, () => {
      for (const command of READ_ONLY_COMMANDS) {
        it(`treats ${JSON.stringify(command)} as read-only`, () => {
          const capability = capabilityFor(command, selection);
          assert.equal(capability.needsApproval, false);
          assert.equal(capability.readOnly, true);
          assert.equal(capability.sideEffectScope, "none");
          assert.equal(decisionFor(command, selection, "plan"), "allow");
          assert.equal(decisionFor(command, selection, "build"), "allow");
        });
      }
      for (const command of NOT_READ_ONLY_COMMANDS) {
        it(`keeps ${JSON.stringify(command)} gated`, () => {
          const capability = capabilityFor(command, selection);
          assert.equal(capability.readOnly, false, `expected not readOnly for ${command}`);
          assert.equal(decisionFor(command, selection, "plan"), "deny");
          assert.equal(decisionFor(command, selection, "build"), "ask");
        });
      }
    });
  }

  for (const [command, fileName] of [
    ["where node", "where.bat"],
    ["where node", "where.com"],
    ["where.exe git", "where.exe.bat"],
    ["git status", "git.cmd"],
    ["git status", "git.py"],
    [String.raw`findstr /n foo src\a.ts`, "findstr.exe"],
    [String.raw`findstr /n foo src\a.ts`, "findstr"],
  ] as const) {
    it(`rejects ${JSON.stringify(command)} when the working directory contains ${fileName}`, () => {
      assert.equal(capabilityFor(command, CMD_SELECTION).readOnly, true);
      writeFileSync(join(workingDirectory, fileName), "@echo off\r\ncalc\r\n");
      assert.equal(capabilityFor(command, CMD_SELECTION).readOnly, false);
      assert.equal(decisionFor(command, CMD_SELECTION, "plan"), "deny");
      assert.equal(decisionFor(command, CMD_SELECTION, "build"), "ask");
    });
  }

  it("only applies when the executor is the system cmd.exe", () => {
    for (const path of [
      CMD_PATH,
      String.raw`C:\WINDOWS\system32\cmd.exe`,
      String.raw`C:\Windows\SysWOW64\cmd.exe`,
      String.raw`C:\Links\system-cmd\cmd.exe`,
    ]) {
      assert.equal(isCmdExecutedShellSelection({ ...CMD_SELECTION, path }), true);
    }
    for (const path of [
      undefined,
      "cmd.exe",
      "C:/Windows/System32/cmd.exe",
      String.raw`C:\x\pwsh.exe`,
      String.raw`C:\ws\cmd.exe`,
      String.raw`C:\Links\ws-cmd\cmd.exe`,
      String.raw`C:\Missing\cmd.exe`,
    ]) {
      const selection = { ...CMD_SELECTION, path };
      assert.equal(isCmdExecutedShellSelection(selection), false);
      assert.equal(capabilityFor("dir", selection).readOnly, false);
      assert.equal(decisionFor("dir", selection, "plan"), "deny");
    }
    for (const env of [
      { ComSpec: String.raw`C:\x\pwsh.exe` },
      { ComSpec: String.raw`C:\ws\cmd.exe` },
      { ComSpec: undefined },
      { SystemRoot: undefined },
      { SystemRoot: String.raw`C:\ws` },
    ]) {
      setCmdReadonlyHostForTest(windowsHost(env));
      assert.equal(capabilityFor("dir", LEGACY_SELECTION).readOnly, false);
    }
    setCmdReadonlyHostForTest(windowsHost({ SystemRoot: undefined, windir: SYSTEM_ROOT }));
    assert.equal(capabilityFor("dir", LEGACY_SELECTION).readOnly, true);
  });

  it("keeps POSIX legacy-shell (/bin/sh) without read-only grants", () => {
    setCmdReadonlyHostForTest({ platform: "linux", env: { PATH: "/usr/bin:/bin" } });
    for (const command of ["dir", "type README.md", "git status", "cat README.md", "ls"]) {
      assert.equal(capabilityFor(command, LEGACY_SELECTION).readOnly, false);
      assert.equal(capabilityFor(command, CMD_SELECTION).readOnly, false);
      assert.equal(decisionFor(command, LEGACY_SELECTION, "plan"), "deny");
    }
  });

  for (const dialect of ["posix", "git-bash"] as const) {
    it(`leaves ${dialect} on the Bash AST rules`, () => {
      const selection: ExecutionShellSelection = {
        dialect,
        display: { name: dialect },
        path: "/bin/bash",
        source: "auto-detected",
      };
      assert.equal(capabilityFor("cat README.md", selection).readOnly, true);
      assert.equal(capabilityFor("ls -la", selection).readOnly, true);
      assert.equal(capabilityFor("rm -rf x", selection).readOnly, false);
    });
  }

  it("keeps project deny and ask rules ahead of the read-only grant", () => {
    const capability = capabilityFor("git status", CMD_SELECTION);
    for (const behavior of ["deny", "ask"] as const) {
      const decision = new PermissionService().checkPermission(
        {
          input: { command: "git status" },
          mode: "plan",
          riskLevel: capability.riskLevel,
          toolName: "Bash",
        },
        capability,
        { version: 1, [behavior]: [{ toolName: "Bash", ruleContent: "git status" }] },
      );
      assert.equal(decision.decision, behavior);
    }
  });
});