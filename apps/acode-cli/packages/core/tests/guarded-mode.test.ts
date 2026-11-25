// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: vitest -> node:test; restrictPermissionMode cases run against ACode
// nesting-policy moreRestrictiveMode with its own severity order (dontAsk/auto kept);
// independent-Plan and alwaysAsk cases follow ACode service semantics.
// Spec: apps/acode-cli/specs/guarded-collaboration-mode-port.md.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CronAutomationSchema,
  inheritPermissionMode,
  type CollaborationMode,
} from "@acode/contracts";
import { PermissionService } from "../src/permission/service.js";
import { bashToolEntry } from "../src/tool/handlers/bash.js";
import { moreRestrictiveMode } from "../src/subagent/nesting-policy.js";
import { resolveSubagentPermissionMode } from "../src/runtime/methods/subagent.js";

const POSIX = {
  dialect: "posix",
  source: "auto-detected",
  display: { name: "bash" },
} as const;

describe("Guarded is an opt-in mode, not a global gate", () => {
  it("independent Plan keeps its restriction over guarded dangerous commands", () => {
    const service = new PermissionService();
    const context = {
      toolName: "Bash",
      input: { command: "rm -rf build" },
      mode: "guarded" as const,
      riskLevel: "high" as const,
    };
    const capability = {
      ...bashToolEntry.metadata,
      userApprovalRule: "safety.bash.remove-critical-path",
    };
    const planned = service.checkPermission({ ...context, planEnabled: true }, capability);
    assert.equal(planned.decision, "deny");
    const active = service.checkPermission({ ...context, planEnabled: false }, capability);
    assert.equal(active.decision, "ask");
    assert.equal(active.approvalMode, "user-once");
  });

  it("guarded retains workflow alwaysAsk and ordinary session grants", () => {
    const service = new PermissionService();
    const context = {
      toolName: "CreateWorkflow",
      input: {},
      mode: "guarded" as const,
      riskLevel: "high" as const,
    };
    const capability = { alwaysAsk: true };
    assert.equal(service.checkPermission(context, capability).decision, "ask");
    service.grantSessionPermission([
      { type: "addRules", behavior: "allow", rules: [{ toolName: "CreateWorkflow" }] },
    ]);
    assert.equal(service.checkPermission(context, capability).decision, "allow");
  });

  it("automation records preserve explicit guarded/yolo and do not migrate absence", () => {
    const record = {
      automationId: "guarded-fixture",
      title: "fixture",
      cronExpr: "0 * * * *",
      prompt: "fixture",
      enabled: true,
      lifecycleStatus: "active",
      runCount: 0,
      recurring: true,
    };
    for (const mode of ["guarded", "yolo", undefined] as const) {
      const parsed = CronAutomationSchema.parse({ ...record, ...(mode ? { mode } : {}) });
      assert.equal(parsed.mode, mode);
    }
  });

  it("inheritance from any parent only transforms YOLO children of guarded", () => {
    for (const parent of ["guarded", "yolo", "build", "edit", "plan", "auto"] as CollaborationMode[]) {
      for (const child of ["yolo", "build", "edit", "plan", "auto", "guarded"] as CollaborationMode[]) {
        assert.equal(
          inheritPermissionMode(parent, child),
          parent === "guarded" && child === "yolo" ? "guarded" : child,
        );
      }
    }
  });

  // ACode nesting-policy 严格序（specs/subagent-nesting-budget.md + A6b）：
  // auto < dontAsk < plan < edit < build < guarded < yolo。收窄取更严者。
  it("nesting ceiling keeps guarded between build and yolo", () => {
    const cases: Array<[CollaborationMode, CollaborationMode, CollaborationMode]> = [
      ["build", "yolo", "build"],
      ["build", "guarded", "build"],
      ["guarded", "yolo", "guarded"],
      ["guarded", "edit", "edit"],
      ["yolo", "guarded", "guarded"],
      ["yolo", "plan", "plan"],
      ["plan", "guarded", "plan"],
      ["dontAsk", "guarded", "dontAsk"],
      ["auto", "guarded", "auto"],
    ];
    for (const [parent, child, expected] of cases) {
      assert.equal(moreRestrictiveMode(parent, child), expected, `${parent} vs ${child}`);
    }
  });

  it("built-in Explore default yolo inherits guarded from a guarded parent (depth 1)", () => {
    assert.equal(resolveSubagentPermissionMode("guarded", undefined, true), "guarded");
    assert.equal(resolveSubagentPermissionMode("build", undefined, true), "yolo");
    // depth ≥ 2 走天花板：guarded 父 + yolo 根 → guarded
    assert.equal(
      resolveSubagentPermissionMode("yolo", undefined, true, { depth: 2, rootMode: "guarded" }),
      "guarded",
    );
  });

  it("requires once approval only in guarded and preserves YOLO baseline for nonmatches", () => {
    const service = new PermissionService();
    for (const mode of ["guarded", "yolo"] as const) {
      for (const command of ["rm -rf build", "echo hello", "bash -c 'rm -rf build'"]) {
        const input = { command };
        const capability = bashToolEntry.resolvePermissionCapability?.(input, {
          mode,
          bashShellSelection: POSIX,
        });
        const decision = service.checkPermission(
          { toolName: "Bash", input, mode, riskLevel: "high" },
          { ...bashToolEntry.metadata, ...capability },
        );
        const dangerous = mode === "guarded" && command === "rm -rf build";
        assert.equal(decision.decision, dangerous ? "ask" : "allow", `${mode}/${command}`);
        assert.equal(decision.approvalMode, dangerous ? "user-once" : undefined);
      }
    }
  });

  it("matches with POSIX grammar when the session shell selection is not yet available", () => {
    const input = { command: "rm -rf build" };
    const capability = bashToolEntry.resolvePermissionCapability?.(input, { mode: "guarded" });
    assert.deepEqual(capability, { userApprovalRule: "safety.bash.remove-critical-path" });
    const legacy = bashToolEntry.resolvePermissionCapability?.(input, {
      mode: "guarded",
      bashShellSelection: {
        dialect: "legacy-shell",
        source: "legacy-fallback",
        display: { name: "system shell" },
      },
    });
    assert.equal(legacy, undefined);
  });

  it("dangerous-command approval precedes project allow rules", () => {
    const service = new PermissionService();
    const decision = service.checkPermission(
      {
        toolName: "Bash",
        input: { command: "rm -rf build" },
        mode: "guarded",
        riskLevel: "high",
      },
      { ...bashToolEntry.metadata, userApprovalRule: "safety.bash.remove-critical-path" },
      { version: 1, allow: [{ toolName: "Bash" }] },
    );
    assert.equal(decision.decision, "ask");
    assert.equal(decision.approvalMode, "user-once");
  });

  it("dontAsk still converges the guarded single-use ask into a silent deny", () => {
    const service = new PermissionService();
    const decision = service.checkPermission(
      {
        toolName: "Bash",
        input: { command: "rm -rf build" },
        mode: "dontAsk",
        riskLevel: "high",
      },
      { ...bashToolEntry.metadata, userApprovalRule: "safety.bash.remove-critical-path" },
    );
    assert.equal(decision.decision, "deny");
  });
});