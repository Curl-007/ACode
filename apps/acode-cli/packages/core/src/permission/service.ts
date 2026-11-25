/* eslint-disable max-lines -- 存量基线豁免:该文件先于 CLI lint 门禁建立即超限(根 lint 的 ignorePatterns 排除 apps/acode-cli,turbo lint 因此从未变绿)。头注豁免以恢复门禁信号;拆分重构超出本批范围。 */
// ============================================================
// Permission Service - Permission checking and decision making
// ============================================================

import {
  AMEND_WORKFLOW_TOOL_NAME,
  isAmendWorkflowOwnedPredecessor,
  PermissionCapabilityGroup,
  type ManagedPolicyFloorData,
  type PermissionCapabilityGroup as PermissionCapabilityGroupType,
  type PermissionRuleValue,
  type PermissionRuleset,
  type PermissionUpdate,
  type CollaborationMode,
  type ModelToolSideEffectScope,
  type RiskLevel,
  type ToolPermissionSpec,
  type TtlPermissionGrantOrigin,
} from "@acode/contracts";
import { OFFICIAL_CUA_PERMISSION_RULE_TOOL_NAME } from "@acode/shared";
import { resolvePlanModeTransitionPermission } from "./plan-mode-policy.js";
import { webFetchRuleSubjects, wildcardToRegExp } from "./rule-matching.js";
import { isPreapprovedWorkflowDraftWrite } from "./workflow-draft-path.js";
import {
  breakerContextFromPermissionContext,
  evaluateBypassImmuneBreakers,
  type BypassImmuneBreakerHit,
} from "./bypass-immune-breakers.js";
import {
  BashConfirmReflexGate,
  type BashReflexGateOutcome,
  type BashReflexGateRequest,
} from "./bash-confirm-reflex-gate.js";
import type { PackageScriptSource } from "../tool/handlers/bash-target-risk/types.js";
import { getProcessManagedPolicyFloor } from "./process-policy-floor.js";
import type { TtlApprovalReader, TtlApprovalWriter } from "./ttl-approvals.js";
import { applyPermissionUpdates } from "../tool/executor/permission-rules.js";
import { isWebFetchPreapprovedUrl } from "../tool/webfetch-preapproved.js";
import type { ToolPermissionRulePolicy } from "../tool/types.js";
// T2-c1 dontAsk（specs/permission-adjudication-batch2.md R1）：无人可问 → ask 漏斗
// 收敛为不弹卡 deny；模式词汇是权限层扩展闭集（CollaborationMode + dontAsk）。
import {
  buildDontAskDenialReason,
  DONT_ASK_MODE,
  DONT_ASK_RULE_ID,
  type PermissionAdjudicationMode,
} from "./dont-ask-mode.js";
// 批 2 R2 决策日志 + R9 来源台账喂入（checkPermission 终局单漏斗，见下）。
import { appendPermissionDecisionLogEntry } from "./decision-log.js";
// auto-deny 闭集逐条归因（specs/permission-auto-deny-reasons.md R1/R2）：deny 终局
// 经结构性分类落 denyReason token 进决策日志；词表本体与 forged 路径共用同一模块。
import { classifyAutoDenyRuleId } from "./auto-deny-reasons.js";
import { recordTranscriptFileProvenanceFromAllowedCall } from "./file-provenance-ledger.js";
// 技能激活期作用域消费（skill-frontmatter-governance R4 接线）：匹配语义裁决在叶子头注。
import {
  matchesSkillActivationAllow,
  matchesSkillActivationDeny,
} from "./skill-activation-rules.js";
// 协调者只读预设 2.5 判定（specs/coordinator-readonly-preset.md R1.2/R6）：与会话级
// deny 同档、位次在 disallowedTools 之后、技能激活期 deny 之前，所有模式分支之前。
import {
  COORDINATOR_IDENTITY_MISSING_TOKEN,
  COORDINATOR_READONLY_RULE_ID,
  resolveCoordinatorDeny,
  type CoordinatorScope,
} from "./coordinator-readonly.js";
import type { SkillActivationScope } from "@acode/contracts";

// -----------------------------------------------
// Types
// -----------------------------------------------

/** 草稿免确认的规则号。 */
const WORKFLOW_DRAFT_PREAPPROVED_RULE_ID = "tool.workflowDraft.preapproved";

/**
 * R8（2026-10-30 用户裁决「完全访问 不弹」，spec managed-policy-floor-and-bypass-immune-breakers.md R8）：
 * yolo 直通条件下**静默放行**的 ask 级熔断闭集——R6 的单条 pathEscapeWrite 豁免收口进
 * 本集合（语义不变，只扩面）。集合只列 ask 级类；deny 级命中（breaker.bashTargetCatastrophic）
 * 另有 behavior !== "deny" 的结构性守门——deny 是拒绝不是弹窗，永不进本豁免语义。
 */
const YOLO_SILENCED_ASK_BREAKERS: ReadonlySet<string> = new Set([
  "breaker.pathEscapeWrite",
  "breaker.sensitiveRead",
  "breaker.bashRootDelete",
]);

/** R8 审计：Bash/PowerShell 面命令文本摘要的截断上限（路径可记、内容绝不记）。 */
const BREAKER_AUDIT_COMMAND_MAX_CHARS = 120;

export interface PermissionContext {
  toolName: string;
  input: unknown;
  riskLevel: RiskLevel;
  /**
   * 裁决模式（specs/permission-adjudication-batch2.md R1）：CollaborationMode
   * 五档 + 权限层扩展档 dontAsk（无人可问 → ask 一律收敛为不弹卡 deny）。
   * 放宽是向后兼容的：既有调用方传 CollaborationMode 值照常编译。
   */
  mode: PermissionAdjudicationMode;
  planEnabled?: boolean;
  prePlanMode?: Exclude<CollaborationMode, "plan">;
  /**
   * 会话工作目录。判定相对路径的落点用（目前只有 workflow 草稿免确认这一条），
   * 可选：拿不到工作目录的调用方照常按其余规则判定，不会因此少一层确认。
   */
  workingDirectory?: string;
  /**
   * 工作区根目录（安全加固 P2）。旁路免疫熔断器的「路径逃逸写」判定用；
   * 可选：拿不到时该类熔断器不触发（与 workingDirectory 同一容错哲学），
   * 其余判定不受影响。
   */
  workspaceRoot?: string;
  /**
   * 产品 scratch 暂存区根（R5.2，spec managed-policy-floor-and-bypass-immune-breakers.md）。
   * pathEscapeWrite 豁免面的第二个根（第一个是 os.tmpdir()，熔断器模块内静态取得）；
   * 可选：缺席时该豁免不生效（宁可多弹不误放），其余判定不受影响。
   */
  scratchRoot?: string;
  /**
   * 调用方身份（对抗复审 N3）：持有本次决策的会话 id。反射门的挑战键把它并入哈希,
   * 防止共享 PermissionService 实例的两个会话（general-purpose/自定义子代理继承父
   * 实例）互用对方的反射挑战——会话 A 触发的挑战对会话 B 不生效，B 首调带
   * justification 仍是预填 → deny。可选：legacy 调用方（既有单测、不经 executor 的
   * 直连调用）缺省时按仅命令文本哈希的现行为判定（spec R4 登记该边界）。
   */
  sessionId?: string;
  /**
   * npm/pnpm/yarn/bun run 的 package.json scripts 预解析 map（R6 边界⑥收口，
   * spec npm-script-body-scan.md R1/R4）。executor 的 permission 链路异步预取后注入；
   * deny 级熔断（body catastrophic → yolo 也 deny）与反射门从这里拿注入。
   * 缺省 = legacy 调用方：breaker/门看不到 body，run 族维持收口前行为（spec R6 登记）。
   */
  packageScripts?: readonly PackageScriptSource[];
  /**
   * 预取实际读过/走过的目录（扫描覆盖证据，对抗验证 F1②，spec
   * npm-script-body-scan.md R1/R2）。与 packageScripts 同源透传给熔断器与反射门：
   * 目标目录的 enclosing 命中只有被它覆盖才可信任。缺省 = legacy 调用方（维持
   * enclosing 信任）。
   */
  scannedDirectories?: readonly string[];
  /**
   * TTL 持久授权的作用域键（specs/mcp-lifecycle-ttl-approval.md R4）：项目标识 /
   * workspace identity。携带 scopeKey 的授权只对同一键的上下文生效；上下文缺省时
   * 只消费用户级授权（fail-closed）。可选：legacy 调用方缺省按用户级判定。
   */
  permissionScopeKey?: string;
  /**
   * 技能激活期作用域（specs/skill-frontmatter-governance.md R4 消费接线）：本会话
   * provider 可见历史中已加载技能的 governance 规则快照（executor 的 permission-flow
   * 每次裁决前从共享 store 取）。deny 并入会话级 deny 位次（disallowedTools 同档、
   * 模式分支之前），allow 并入会话级 allow 位次（allowedTools 同档）——policy floor /
   * 硬阻断 / plan 结构性压制照常盖过它，frontmatter 授权永不穿透地板。
   * 匹配语义裁决见 permission/skill-activation-rules.ts 头注。缺席 = 零行为变化。
   */
  skillActivationRules?: SkillActivationScope;
  /**
   * 协调者只读作用域（specs/coordinator-readonly-preset.md R1.4）：本会话被判定为
   * AgentTeams 队长时的会话级只读预设快照（executor 的 permission-flow / 复核链路
   * 每次裁决前从共享 store 取）。deny 并入会话级 deny 位次（disallowedTools 之后、
   * 技能激活期 deny 之前，所有模式分支之前）——策略地板 deny/ask 与其后的熔断器
   * 照常压过它，任何 allow 分支都不可放宽它。判定来源与解除时机见
   * agent/coordinator-scope.ts。缺席 = 未施加 / 逃生阀放开 / 非队长，零行为变化。
   */
  coordinatorReadOnly?: CoordinatorScope;
}

export interface PermissionToolCapability {
  /** guarded 危险文法命中的规则 id（上游 v4 A6b）：单次确认，先于 allow 规则。 */
  userApprovalRule?: string;
  allowedInPlanMode?: boolean;
  alwaysAsk?: boolean;
  readOnly?: boolean;
  destructive?: boolean;
  requiresUserInteraction?: boolean;
  sideEffectScope?: ModelToolSideEffectScope;
  riskLevel?: RiskLevel;
  needsApproval?: boolean;
  permissionCapabilityGroup?: PermissionCapabilityGroupType;
  permission?: ToolPermissionSpec;
}

export type PermissionBehavior = "allow" | "ask" | "deny";

export interface PermissionDecisionResult {
  decision: PermissionBehavior;
  allowed: boolean;
  reason?: string;
  modifiedInput?: unknown;
  escalated: boolean;
  /** 裁决模式（含权限层扩展档 dontAsk，specs/permission-adjudication-batch2.md R1）。 */
  mode: PermissionAdjudicationMode;
  ruleId: string;
  riskLevel: RiskLevel;
  sideEffectScope?: ModelToolSideEffectScope;
  /**
   * 该 ask 来自工具的 alwaysAsk 声明，不是模式或规则推导出来的。下游（PreToolUse hook 的
   * allow 覆盖）靠这个结构化标记识别"不可抹掉的确认"，而不是去匹配 ruleId 字符串。
   */
  alwaysAsk?: boolean;
  /**
   * auto 模式灰区标记（specs/auto-mode-risk-classifier.md R1）：wire 面仍是三值 ask，
   * 忽略本标记的消费者天然 fail-safe 到审批。仅 mode==="auto" 可产生（守护测试钉住），
   * 由两个异步接缝（permission-flow / permission-input-recheck）消费后调分类器重写。
   */
  autoGrayZone?: true;
  /** guarded 危险命令的单次确认（上游 v4 A6b）：只有 allow_once/deny，无持久授权、无 Hook 改写。 */
  approvalMode?: "user-once";
}

// -----------------------------------------------
// Permission Service
// -----------------------------------------------

export class PermissionService {
  /**
   * 会话级 allow 规则（「Always allow in this session」）。
   * 一个实例 = 一个 app = 一个会话，所以"随会话消亡"不需要任何额外机制：重启 / 冷恢复 / `/new`
   * 都会造一个空的新实例。只服务 alwaysAsk gate（见 checkAlwaysAsk），普通工具的模式语义不认它。
   */
  private sessionRules: PermissionRuleset = { version: 1 };

  /**
   * J1-2：Bash Confirm 级反射门（specs/bash-confirm-reflexive-gate.md）。
   * 挑战登记表随实例生灭（一个实例 = 一个 app = 一个会话，与 sessionRules 同一
   * 生命周期哲学）；重启 / 冷恢复 / `/new` 自然清零，不存在跨会话的预填绕过。
   */
  private readonly bashReflexGate = new BashConfirmReflexGate();

  /**
   * R4.3 identity_missing 审计去重键（specs/coordinator-readonly-preset.md R6.3）：
   * 同一会话在「判定不可得」窗口内只 warn 一次，避免逐条工具拒绝刷屏。随实例生灭
   * （一个实例 = 一个会话，与 sessionRules 同生命周期哲学）。
   */
  private readonly coordinatorIdentityMissingAudited = new Set<string>();

  constructor(private config: PermissionConfig = defaultPermissionConfig) {}

  /**
   * 批准链路回灌入口。TTL 分流（specs/mcp-lifecycle-ttl-approval.md R4）：
   * 带 expiresAt 的 allow 更新进 TTL 持久授权存储（落盘、到期回落 ask），其余维持
   * 既有会话语义。options.origin 由调用方标记（cron/off-peak/automation 派发 =
   * "unattended"，无人值守的持久批准一律限期）；缺省 interactive。
   */
  grantSessionPermission(
    updates: PermissionUpdate[],
    options: { origin?: TtlPermissionGrantOrigin; scopeKey?: string } = {},
  ): void {
    const store = this.config.ttlApprovals;
    if (!store) {
      this.sessionRules = applyPermissionUpdates(this.sessionRules, updates);
      return;
    }
    const sessionUpdates: PermissionUpdate[] = [];
    const ttlUpdates: PermissionUpdate[] = [];
    for (const update of updates) {
      // 只有带期限的 allow 更新属于 TTL 存储；deny/ask 携带 expiresAt 被存储侧
      // 忽略（收紧类规则没有「到期自动放宽」的语义），这里照常并入会话规则。
      if (update.behavior === "allow" && typeof update.expiresAt === "string") {
        ttlUpdates.push(update);
      } else {
        sessionUpdates.push(update);
      }
    }
    if (sessionUpdates.length > 0) {
      this.sessionRules = applyPermissionUpdates(this.sessionRules, sessionUpdates);
    }
    if (ttlUpdates.length > 0) {
      // TtlApprovalReader 窄接口只保证判定侧可读；装配层注入 TtlApprovalStore 本体时
      // 才具备写入面（同步进内存、异步落盘）。只读注入（测试替身）时 TTL 更新被丢弃
      // 并回落会话语义——宁可少一层持久授权，不可把限期批准误存成会话永久。
      const writer = asTtlApprovalWriter(store);
      if (writer) {
        writer.applyPermissionUpdates(ttlUpdates, {
          origin: options.origin ?? "interactive",
          ...(options.scopeKey ? { scopeKey: options.scopeKey } : {}),
        });
      } else {
        this.sessionRules = applyPermissionUpdates(this.sessionRules, ttlUpdates);
      }
    }
  }

  /**
   * 安全加固 P2（R4）：托管策略地板是否禁用了 yolo/bypass 直通。
   * 供模式切换边界（runtime 的 applyRuntimeExecutionState）拒绝显式的全权限档请求；
   * 决策层的跳过（checkPermissionByMode 的 yolo 分支）是安全底线，本方法是 UX 一致性。
   */
  isBypassPermissionsModeDisabled(): boolean {
    return this.resolvePolicyFloor()?.disableBypassPermissionsMode === true;
  }

  /**
   * 策略地板解析链（安全加固 P2 补丁项，subagent-policy-floor-inheritance R1）：
   * 显式构造参数优先，缺省回落进程级注册地板。Explore 子代理与 memory agent 用
   * defaultPermissionConfig 自建实例，构造参数纪律覆盖不到——进程级回落让
   * 「地板对所有权限决策生效」成为结构性不变量。三处消费点（policy deny/ask、
   * yolo 直通跳过、isBypassPermissionsModeDisabled）必须统一走本方法，不得直读
   * this.config.policyFloor。
   */
  private resolvePolicyFloor(): ManagedPolicyFloorData | undefined {
    return this.config.policyFloor ?? getProcessManagedPolicyFloor();
  }

  /**
   * yolo 信任直通谓词（R6.1 单一来源）：R3 第 7 步 fast-path、C11 checkAlwaysAsk、
   * R6 熔断降级豁免三处共用，条件逐字同档——mode=yolo ∧ plan 未生效 ∧ 策略地板未
   * disableBypassPermissionsMode。此前三份内联拷贝靠注释约定同步（「逐字同档」），
   * R6 起收敛为单一谓词：任何一处被单独改松都会使三处同红（验收场景 22）。
   */
  private isYoloTrustBypassActive(context: PermissionContext): boolean {
    const planEnabled = context.planEnabled ?? context.mode === "plan";
    return (
      // guarded（上游 v4 A6b）基础策略同 yolo：直通同档受策略地板压制；
      // 危险文法的单次确认在直通之前分流（checkPermissionByMode）。
      (context.mode === "yolo" || context.mode === "guarded") &&
      !planEnabled &&
      !this.resolvePolicyFloor()?.disableBypassPermissionsMode
    );
  }

  /**
   * R8 豁免判定（spec R8.1/R8.3）：yolo 直通条件 ∧ ruleId 属 YOLO_SILENCED_ASK_BREAKERS
   * ∧ 非 deny 级——三合一才豁免。deny 级（catastrophic 目标档）与集合外命中原样透传；
   * 非 yolo（含策略地板 disableBypass 的 yolo）不豁免。
   */
  private shouldSilenceBreakerUnderYolo(
    context: PermissionContext,
    rawHit: BypassImmuneBreakerHit | undefined,
  ): boolean {
    return (
      rawHit !== undefined &&
      rawHit.behavior !== "deny" &&
      YOLO_SILENCED_ASK_BREAKERS.has(rawHit.ruleId) &&
      this.isYoloTrustBypassActive(context)
    );
  }

  /**
   * R8 warn 审计（spec R8.2）：豁免逐条留痕，先审计后放行。路径可记、内容绝不记
   * （目标摘要规则见 summarizeBreakerAuditTarget）。审计缺席（legacy/defaultPermissionConfig
   * 构造）绝不阻断放行——与决策日志「失败静默」同一哲学。
   */
  private auditSilencedBreaker(context: PermissionContext, hit: BypassImmuneBreakerHit): void {
    const target = summarizeBreakerAuditTarget(context);
    this.config.logger?.warn?.("Bypass-immune breaker silenced under yolo (R8)", {
      event: "permission.breaker.silenced_under_yolo",
      ruleId: hit.ruleId,
      toolName: context.toolName,
      ...(target !== undefined ? { target } : {}),
    });
  }

  /**
   * R4.3 warn 审计（specs/coordinator-readonly-preset.md R6.3）：R4.1 粘性期的
   * 「判定不可得」逐会话一次留痕（复用 permissionAuditLogger 通道）。审计缺席绝不
   * 阻断拒绝——拒绝本身即本判定的效果。字段只记会话与归因 token，不记工具输入。
   */
  private auditCoordinatorIdentityMissing(context: PermissionContext): void {
    const key = String(context.sessionId ?? "unknown");
    if (this.coordinatorIdentityMissingAudited.has(key)) return;
    this.coordinatorIdentityMissingAudited.add(key);
    this.config.logger?.warn?.("Coordinator readonly identity could not be re-confirmed (R4.1)", {
      event: "permission.coordinator_readonly.identity_missing",
      ruleId: COORDINATOR_READONLY_RULE_ID,
      reason: COORDINATOR_IDENTITY_MISSING_TOKEN,
      toolName: context.toolName,
      ...(context.sessionId ? { sessionId: context.sessionId } : {}),
    });
  }

  checkPermission(
    context: PermissionContext,
    toolCapability?: PermissionToolCapability,
    projectRules?: PermissionRuleset | null,
    rulePolicy?: ToolPermissionRulePolicy,
  ): PermissionDecisionResult {
    const decision = this.evaluatePermission(context, toolCapability, projectRules, rulePolicy);
    // 终局单漏斗（specs/permission-adjudication-batch2.md R2 + 分类器 spec 批 2 R9）：
    // 决策日志每个终局决策恰一条（env 门控，关闭态零 IO，写入失败静默）；中间被
    // 丢弃的候选决策（如 policy ask 托底时被覆盖的模式层判定）不落。allow 决策把
    // 写族工具喂进 transcript 文件来源台账（近似性语义见台账模块头注）。
    // auto-deny 闭集逐条归因（specs/permission-auto-deny-reasons.md R2）：deny 决策
    // 经结构性分类（ruleId 精确 + 前缀）落 denyReason token；映射不了省略字段不猜。
    const denyReason =
      decision.decision === "deny" ? classifyAutoDenyRuleId(decision.ruleId) : undefined;
    appendPermissionDecisionLogEntry(
      {
        ts: Date.now(),
        tool: context.toolName,
        decision: decision.decision,
        ruleId: decision.ruleId,
        mode: decision.mode,
        riskLevel: decision.riskLevel,
        ...(decision.sideEffectScope ? { sideEffectScope: decision.sideEffectScope } : {}),
        ...(context.sessionId ? { sessionId: context.sessionId } : {}),
        ...(decision.reason ? { reason: decision.reason } : {}),
        ...(denyReason ? { denyReason } : {}),
      },
      context.workingDirectory ? { workingDirectory: context.workingDirectory } : {},
    );
    if (decision.decision === "allow") {
      recordTranscriptFileProvenanceFromAllowedCall({
        sessionId: context.sessionId,
        toolName: context.toolName,
        toolInput: context.input,
      });
    }
    return decision;
  }

  private evaluatePermission(
    context: PermissionContext,
    toolCapability?: PermissionToolCapability,
    projectRules?: PermissionRuleset | null,
    rulePolicy?: ToolPermissionRulePolicy,
  ): PermissionDecisionResult {
    const capability = this.resolveCapability(context, toolCapability);

    // 安全加固 P2（R3 步骤 0/1）：托管策略地板压过一切分支——deny 绝对最高，
    // ask 压过 yolo/plan-readonly/项目 allow/allowedTools。规则匹配复用项目规则同一套
    // 语义（toolName + ruleContent + 能力域），策略层不另造匹配器。
    // 解析链见 resolvePolicyFloor：显式构造参数 ?? 进程级注册地板（覆盖 Explore/memory agent）。
    // 对抗复审 N1：policy ask 命中**不再提前返回**——提前返回会绕过其后 deny 级熔断
    // 与反射门，把 catastrophic 的绝对 deny 降级成可批准的 ask。policy ask 只是地板
    // 不是天花板，命中后仅把门前 decision 托底为 ask（见下方 policyAskHit 消费点），
    // 最终决策 = 最严者胜。
    const policyFloor = this.resolvePolicyFloor();
    let policyAskHit = false;
    if (policyFloor) {
      const policyRuleset: PermissionRuleset = {
        version: 1,
        deny: [...policyFloor.deny],
        ask: [...policyFloor.ask],
      };
      if (this.matchesProjectRules(policyRuleset, "deny", context, capability, rulePolicy)) {
        return this.deny(
          context,
          capability,
          "rule.policy.deny",
          `Tool ${context.toolName} is denied by managed policy`,
        );
      }
      policyAskHit = this.matchesProjectRules(
        policyRuleset,
        "ask",
        context,
        capability,
        rulePolicy,
      );
    }

    // 安全加固 P2（R3 步骤 2）：disallowedTools 硬禁用前移到所有模式分支之前。
    // 此前 yolo 直通先于该检查——用户/策略显式禁用的工具在 yolo 下会被放行
    // （原 checkAlwaysAsk 注释自认的 wart）。硬禁用是明确意图，任何模式都不能复活它；
    // 策略层的 disallowedTools 已在配置合并时并入本集合（strictest-wins 并集）。
    if (this.config.disallowedTools.has(context.toolName)) {
      return this.deny(
        context,
        capability,
        "rule.disallowedTools",
        `Tool ${context.toolName} is explicitly disallowed`,
      );
    }

    // 协调者只读预设（specs/coordinator-readonly-preset.md R1.2，位次 2.5）：与
    // disallowedTools 同档的会话级 deny——在**所有模式分支之前**收口（yolo 直通、
    // plan transition、auto 分类器、项目规则之前），压不过策略地板 deny/ask（其前）。
    // 用独立 ruleId（非并入 rule.disallowedTools）：中性文案、identity_missing 归因
    // 与逃生阀可验证都需可区分的归因面。独立判定体量控制在数行，不新建大类。
    const coordinatorDeny = resolveCoordinatorDeny({
      toolName: context.toolName,
      scope: context.coordinatorReadOnly,
    });
    if (coordinatorDeny) {
      // R4.3：R4.1 的「判定不可得」经 warn 审计留痕（去重），拒绝文案已带 identity_missing。
      if (context.coordinatorReadOnly?.identityMissing) {
        this.auditCoordinatorIdentityMissing(context);
      }
      return this.deny(context, capability, coordinatorDeny.ruleId, coordinatorDeny.reason);
    }

    // 技能激活期 deny（skill-frontmatter-governance R4 消费接线）：与 disallowedTools
    // 同位次的会话级 deny——任何模式分支之前收口（yolo 也不复活技能作者显式禁的
    // 操作）；策略地板 deny 仍在其前（绝对最高位次不变）。匹配语义裁决见
    // skill-activation-rules.ts 头注。
    if (
      matchesSkillActivationDeny({
        scope: context.skillActivationRules,
        toolName: context.toolName,
        toolInput: context.input,
      })
    ) {
      return this.deny(
        context,
        capability,
        "rule.skillActivation.deny",
        `Tool ${context.toolName} is denied by an active skill's disallowed-tools declaration`,
      );
    }

    // 对抗复审 N1：policy ask 命中时仍要计算模式判定——它压过放行类决策（yolo 直通/
    // 项目 allow/allowedTools），但**压不过既有 deny**（plan nonReadOnly、auto
    // unimplemented、项目 deny 等）：deny 严于 ask，直接保留，策略地板不能把任何
    // deny 放宽成 ask。
    const decision = policyAskHit
      ? this.resolvePolicyAskFloorDecision(context, capability, projectRules, rulePolicy)
      : this.checkPermissionByMode(context, capability, projectRules, rulePolicy);

    // 安全加固 P2（R2/R3 步骤 6）：旁路免疫熔断器在决策收口处统一应用——无论放行来自
    // yolo 直通、项目 allow、allowedTools 还是 build/edit 低风险分支，命中都生效
    // （bypass-immune 的完整语义），两个调用方（executor 与 input-recheck）自动同语义。
    // J1-1（bash-target-blast-radius R5）：命中分两级——
    // · behavior "deny"（catastrophic 目标档）：把 allow 与 ask 一并降级为 deny。
    //   「永不执行、任何论证不解锁」；deny 比原决策更严，仍满足「熔断器只收紧、
    //   永不放宽」不变量。
    // · ask 级（缺省）：维持既有「只降级 allow；已是 ask 保留原 ruleId」语义。
    // deny 决策不经过熔断器：不可能更严，也不可能被放宽。
    if (decision.decision !== "deny") {
      const rawBreakerHit = evaluateBypassImmuneBreakers(
        breakerContextFromPermissionContext(context),
      );
      // R8（2026-10-30 用户裁决「完全访问 不弹」，spec managed-policy-floor-and-bypass-immune-breakers.md R8）：
      // yolo 直通条件下 ask 级熔断三类（R6 的 pathEscapeWrite + sensitiveRead +
      // bashRootDelete，YOLO_SILENCED_ASK_BREAKERS）静默放行——先记 warn 审计再置未命中；
      // deny 级（catastrophic 目标档）永不豁免（deny 是拒绝不是弹窗）。判定分层与 R6
      // 同架构：熔断器模块保持模式无关一字不动，模式裁决在收口层叠加——两个调用方
      // （executor 与 input-recheck）与 PowerShell 面（同一 evaluator）自动同语义。
      // 非 yolo 的 allow 来源（build/edit 的项目 allow 规则、allowedTools 等）照旧降级。
      const silencedByYolo = this.shouldSilenceBreakerUnderYolo(context, rawBreakerHit);
      if (silencedByYolo && rawBreakerHit !== undefined) {
        // shouldSilenceBreakerUnderYolo 为真蕴含 rawBreakerHit 在场；先审计后豁免（R8.2）。
        this.auditSilencedBreaker(context, rawBreakerHit);
      }
      const breakerHit = silencedByYolo ? undefined : rawBreakerHit;
      if (breakerHit?.behavior === "deny") {
        return this.deny(context, capability, breakerHit.ruleId, breakerHit.reason);
      }
      if (breakerHit && decision.decision === "allow") {
        return this.ask(context, capability, breakerHit.ruleId, breakerHit.reason);
      }
      // J1-2（bash-confirm-reflexive-gate R1/R2）：仅在无熔断器命中时叠加反射门——
      // 既有熔断优先，confirm 级形态已被类 1 覆盖的（rm -rf "$DIR" 族）不重复反射。
      // R8.5：被 yolo 豁免的命中视同「熔断器仍在覆盖」——门不接管，否则该族在 yolo
      // 下会从「熔断 ask」退化成「门首轮 reflect deny」，「不弹」裁决落空。
      // 门只收紧 allow/ask：首次调用 deny + 四问回喂；有效 justification 后
      // ask lane 收敛到 ask（用户裁决），allow lane 放行且必留审计。
      if (!breakerHit && !silencedByYolo) {
        const gateOutcome = this.evaluateBashReflexGate(
          context,
          decision.decision as "allow" | "ask",
        );
        if (gateOutcome.action === "deny") {
          return this.deny(context, capability, gateOutcome.ruleId!, gateOutcome.reason!);
        }
        if (gateOutcome.action === "ask") {
          // 对抗复审 N1：policy ask 命中时，门收敛出的这次 ask 的在案原因仍是托管策略
          // ——ruleId 保留 rule.policy.ask（与「ask 级熔断命中不覆写既有 ask 的
          // ruleId」同一哲学），reason 同时携带策略地板与门语义（justification 原文 +
          // 不可静态验证的事实），审批弹窗两类信息都看得到。
          if (policyAskHit) {
            return this.ask(
              context,
              capability,
              "rule.policy.ask",
              buildPolicyAskWithGateReason(context.toolName, gateOutcome.reason!),
            );
          }
          return this.ask(context, capability, gateOutcome.ruleId!, gateOutcome.reason!);
        }
        if (gateOutcome.action === "allow") {
          return this.allow(context, capability, gateOutcome.ruleId!, gateOutcome.reason);
        }
      }
    }
    return decision;
  }

  /**
   * 对抗复审 N1：策略 ask 的收敛语义——地板不是天花板。命中 policy ask 时先算模式判定：
   * 模式层给出 deny（plan nonReadOnly、auto unimplemented、项目 deny 等）则保留 deny
   * （deny 严于 ask，policy ask 不得把任何 deny 放宽成 ask）；否则把决策托底为 ask
   * rule.policy.ask（压过 yolo 直通/项目 allow/allowedTools 的放行，也覆盖模式层自身
   * 的 ask），reason 与既有提前返回完全同文案。deny 级熔断与反射门的收口在调用方
   * （checkPermission）照常执行，最严者胜。
   */
  private resolvePolicyAskFloorDecision(
    context: PermissionContext,
    capability: ResolvedPermissionCapability,
    projectRules?: PermissionRuleset | null,
    rulePolicy?: ToolPermissionRulePolicy,
  ): PermissionDecisionResult {
    const underlying = this.checkPermissionByMode(context, capability, projectRules, rulePolicy);
    if (underlying.decision === "deny") return underlying;
    return this.ask(
      context,
      capability,
      "rule.policy.ask",
      `Tool ${context.toolName} requires approval by managed policy`,
    );
  }

  private evaluateBashReflexGate(
    context: PermissionContext,
    decision: "allow" | "ask",
  ): BashReflexGateOutcome {
    const request: BashReflexGateRequest = {
      toolName: context.toolName,
      input: context.input,
      decision,
      ...(context.workingDirectory ? { workingDirectory: context.workingDirectory } : {}),
      ...(context.workspaceRoot ? { workspaceRoot: context.workspaceRoot } : {}),
      // 对抗复审 N3：调用方身份进挑战键，挑战不跨身份生效（spec R4）。
      ...(context.sessionId ? { sessionId: context.sessionId } : {}),
      // R6 边界⑥收口：confirm 级 script body（npm run $X 等）在 yolo 下经反射门
      // 收口（deny 首轮 + 四问），与目标侧 confirm 同一语义。
      ...(context.packageScripts ? { packageScripts: context.packageScripts } : {}),
      // 对抗验证 F1②：覆盖证据同源进反射门（cd/选择器目标的 enclosing 充数拦截
      // 依赖它，缺了会在门内退回误判放行）。
      ...(context.scannedDirectories ? { scannedDirectories: context.scannedDirectories } : {}),
    };
    return this.bashReflexGate.evaluate(request);
  }

  /** 模式与规则驱动的既有判定流程；策略地板与熔断器在 checkPermission 收口，不在这里重复。 */
  private checkPermissionByMode(
    context: PermissionContext,
    capability: ResolvedPermissionCapability,
    projectRules?: PermissionRuleset | null,
    rulePolicy?: ToolPermissionRulePolicy,
  ): PermissionDecisionResult {
    const planModeTransition = resolvePlanModeTransitionPermission(context);

    if (planModeTransition) {
      return planModeTransition.behavior === "allow"
        ? this.allow(context, capability, planModeTransition.ruleId, planModeTransition.reason)
        : this.deny(context, capability, planModeTransition.ruleId, planModeTransition.reason);
    }

    if (capability.requiresUserInteraction) {
      return this.ask(
        context,
        capability,
        "tool.userInteraction",
        `Tool ${context.toolName} requires user interaction`,
      );
    }

    // 声明 alwaysAsk 的工具默认必须经过用户确认，不被普通放行分支绕过；唯一的模式级
    // 例外是完全访问（yolo），其放行条件与下方 yolo 直通逐字同档（见 checkAlwaysAsk）。
    if (capability.alwaysAsk) {
      return this.checkAlwaysAsk(context, capability, projectRules, rulePolicy);
    }

    const planEnabled = context.planEnabled ?? context.mode === "plan";
    // guarded 危险命令的单次确认（上游 v4 A6b）：先于 allow 规则与 yolo 基础策略；
    // 独立 Plan 优先——planEnabled 时走下方 Plan 闸门（拒写），闸后补确认。
    if (!planEnabled && context.mode === "guarded" && capability.userApprovalRule) {
      return this.guardedSingleUseAsk(context, capability, capability.userApprovalRule);
    }
    // 安全加固 P2（R1/R3 步骤 7）：策略地板 disableBypassPermissionsMode=true 时
    // yolo 直通失效——不返回 allow，落入下方与 build 模式相同的判定（副作用动作 ask）。
    // 经 resolvePolicyFloor：进程级地板对 Explore 子代理的缺省 yolo 同样生效。
    // R6.1：条件谓词与 C11/熔断豁免单一来源（isYoloTrustBypassActive）。
    if (this.isYoloTrustBypassActive(context)) {
      return this.allow(context, capability, "mode.yolo", "Yolo mode bypasses permission prompts");
    }

    if (context.mode === "auto") {
      // auto 模式确定性分层（specs/auto-mode-risk-classifier.md R1，替换原 deny 桩）：
      // critical 恒 ask（分类器无权放行）；medium/high 进灰区（标记 + ask 形态，
      // 由异步接缝的分类器裁决）；low 确定性放行（workspace 副作用例外进灰区）。
      // policy floor / disallowedTools / breakers 在本分支之前/之后照常收口——
      // 灰区只存在于确定性层放不下的缝隙，地板只收紧在时序上成立。
      if (capability.riskLevel === "critical") {
        return this.ask(
          context,
          capability,
          "mode.auto.criticalRisk",
          `Tool ${context.toolName} is critical-risk and always requires approval in auto mode`,
        );
      }
      if (capability.riskLevel === "high") {
        return {
          ...this.ask(
            context,
            capability,
            "mode.auto.grayZone",
            `Tool ${context.toolName} is high-risk; auto mode defers to the risk classifier`,
          ),
          autoGrayZone: true,
        };
      }
      if (capability.riskLevel === "medium") {
        // 激活既有死标志（用户/系统级显式信任；项目级来源已被 project-config
        // adapter 剥离，克隆攻击面不变）：medium 免分类器放行。
        if (this.config.allowMediumRiskInAutoMode) {
          return this.allow(
            context,
            capability,
            "mode.auto.mediumTrusted",
            `Tool ${context.toolName} is medium-risk and explicitly trusted in auto mode`,
          );
        }
        return {
          ...this.ask(
            context,
            capability,
            "mode.auto.grayZone",
            `Tool ${context.toolName} is medium-risk; auto mode defers to the risk classifier`,
          ),
          autoGrayZone: true,
        };
      }
      if (capability.sideEffectScope === "workspace") {
        return {
          ...this.ask(
            context,
            capability,
            "mode.auto.grayZone",
            `Tool ${context.toolName} writes to the workspace; auto mode defers to the risk classifier`,
          ),
          autoGrayZone: true,
        };
      }
      return this.allow(
        context,
        capability,
        "mode.auto.lowRisk",
        `Tool ${context.toolName} is low-risk and allowed in auto mode`,
      );
    }

    if (this.matchesProjectRules(projectRules, "deny", context, capability, rulePolicy)) {
      return this.deny(
        context,
        capability,
        "rule.project.deny",
        `Tool ${context.toolName} is denied by project permission rules`,
      );
    }

    if (this.matchesProjectRules(projectRules, "ask", context, capability, rulePolicy)) {
      return this.ask(
        context,
        capability,
        "rule.project.ask",
        `Tool ${context.toolName} requires approval by project permission rules`,
      );
    }

    if (planEnabled) {
      const planDecision = this.checkPlanMode(context, capability);
      // guarded+Plan（上游 !3450 修复语义）：Plan 拒绝优先；闸门放过的（readOnly MCP 等）
      // 补做危险命令单次确认，否则 guarded+Plan 会免确认执行危险命令。
      if (
        planDecision.allowed &&
        context.mode === "guarded" &&
        capability.userApprovalRule
      ) {
        return this.guardedSingleUseAsk(context, capability, capability.userApprovalRule);
      }
      return planDecision;
    }

    // TTL 持久授权（specs/mcp-lifecycle-ttl-approval.md R4）：与项目 allow 同级的
    // allow 位次——排在策略地板 deny/ask、disallowedTools、项目 deny/ask、plan 拒写
    // 之后，收紧层全部结构性压过它；命中给 rule.ttl.allow。过期后本分支自然失配，
    // 判定落回下方模式语义（MCP 写工具 → sideEffect ask），即「过期回落 ask」。
    if (this.matchesTtlAllow(context, capability, rulePolicy)) {
      return this.allow(
        context,
        capability,
        "rule.ttl.allow",
        `Tool ${context.toolName} is allowed by a time-limited approval`,
      );
    }

    if (this.matchesProjectRules(projectRules, "allow", context, capability, rulePolicy)) {
      return this.allow(
        context,
        capability,
        "rule.project.allow",
        `Tool ${context.toolName} is allowed by project permission rules`,
      );
    }

    if (this.isPreapprovedWebFetchRequest(context)) {
      return this.allow(
        context,
        capability,
        "tool.webfetch.preapproved",
        "WebFetch URL is preapproved",
      );
    }

    // workflow 草稿免确认：
    // 与 WebFetch 预批同一位次——排在 plan 分支之后，因为 plan 模式必须继续拦下一切写入，
    // 草稿也是写入；也排在项目 deny / ask 之后，项目规则照样压得过它。判定本身见
    // workflow-draft-path.ts（含"为什么这样放行是安全的"）。
    if (
      isPreapprovedWorkflowDraftWrite({
        input: context.input,
        toolName: context.toolName,
        workingDirectory: context.workingDirectory,
      })
    ) {
      return this.allow(
        context,
        capability,
        WORKFLOW_DRAFT_PREAPPROVED_RULE_ID,
        "Workflow draft file is preapproved",
      );
    }

    // 技能激活期 allow（skill-frontmatter-governance R4 消费接线）：与 allowedTools
    // 同档的会话级 allow 位次——排在策略地板 deny/ask、disallowedTools、技能 deny、
    // 项目 deny/ask、plan 拒写之后：frontmatter 授权永不穿透 policy floor（参考
    // allowManagedPermissionRulesOnly 压制同构），plan 结构只读照常盖过它。
    if (
      matchesSkillActivationAllow({
        scope: context.skillActivationRules,
        toolName: context.toolName,
        toolInput: context.input,
      })
    ) {
      return this.allow(
        context,
        capability,
        "rule.skillActivation.allow",
        `Tool ${context.toolName} is allowed by an active skill's allowed-tools declaration`,
      );
    }

    if (this.config.allowedTools.has(context.toolName)) {
      return this.allow(
        context,
        capability,
        "rule.allowedTools",
        `Tool ${context.toolName} is explicitly allowed`,
      );
    }

    if (context.mode === "edit") {
      return this.checkEditMode(context, capability);
    }

    return this.checkBuildMode(context, capability);
  }

  private matchesProjectRules(
    ruleset: PermissionRuleset | null | undefined,
    behavior: PermissionBehavior,
    context: PermissionContext,
    capability: ResolvedPermissionCapability,
    rulePolicy?: ToolPermissionRulePolicy,
  ): boolean {
    const rules = ruleset?.[behavior];
    if (!Array.isArray(rules)) return false;
    const toolRules = rules.filter((rule) =>
      this.matchesRuleScope(rule, context.toolName, capability),
    );
    if (toolRules.length === 0) return false;
    if (rulePolicy) return rulePolicy.evaluateRules(behavior, toolRules);
    return toolRules.some((rule) => this.matchesRule(rule, context, capability));
  }

  /**
   * TTL 持久授权命中判定（specs/mcp-lifecycle-ttl-approval.md R4）。匹配语义复用
   * matchesProjectRules（toolName + ruleContent + 能力域），不另造匹配器；作用域
   * 过滤在存储侧完成（缺省 scopeKey 的上下文只消费用户级授权，fail-closed）。
   */
  private matchesTtlAllow(
    context: PermissionContext,
    capability: ResolvedPermissionCapability,
    rulePolicy?: ToolPermissionRulePolicy,
  ): boolean {
    const store = this.config.ttlApprovals;
    if (!store) return false;
    const ruleset = store.activeAllowRuleset(
      context.permissionScopeKey ? { scopeKey: context.permissionScopeKey } : undefined,
    );
    if (!ruleset) return false;
    return this.matchesProjectRules(ruleset, "allow", context, capability, rulePolicy);
  }

  private matchesRule(
    rule: PermissionRuleValue,
    context: PermissionContext,
    capability: ResolvedPermissionCapability,
  ): boolean {
    if (!this.matchesRuleScope(rule, context.toolName, capability)) return false;
    if (!rule.ruleContent) return true;

    const subjects = this.ruleSubjects(context.input, context.toolName);
    if (subjects.length === 0) return false;

    return subjects.some((subject) => this.matchesRuleContent(subject, rule.ruleContent!));
  }

  private matchesRuleToolName(ruleToolName: string, contextToolName: string): boolean {
    if (ruleToolName === contextToolName) return true;
    return contextToolName === "Write" && ruleToolName === "Edit";
  }

  private matchesRuleScope(
    rule: PermissionRuleValue,
    contextToolName: string,
    capability: ResolvedPermissionCapability,
  ): boolean {
    if (rule.toolName === OFFICIAL_CUA_PERMISSION_RULE_TOOL_NAME) {
      // 保留 key 只有在当前 tool entry 另行携带宿主验证后的 official_cua
      // capability 时才匹配。同名第三方 MCP、authority 漂移以及旧普通 tool
      // 都不能把可解析的 wire/storage 字符串升级成可信能力。
      return capability.permissionCapabilityGroup === PermissionCapabilityGroup.OfficialCua;
    }
    return this.matchesRuleToolName(rule.toolName, contextToolName);
  }

  private ruleSubjects(input: unknown, toolName: string): string[] {
    if (typeof input === "string") return [input];
    if (!input || typeof input !== "object") return [];

    const record = input as Record<string, unknown>;
    if (toolName === "WebFetch" && typeof record.url === "string") {
      return webFetchRuleSubjects(record.url);
    }

    for (const key of ["command", "url", "file_path", "path", "pattern", "patch_text"]) {
      const value = record[key];
      if (typeof value === "string") return [value];
    }

    return [];
  }

  private isPreapprovedWebFetchRequest(context: PermissionContext): boolean {
    if (context.toolName !== "WebFetch") return false;
    if (!context.input || typeof context.input !== "object") return false;
    const url = (context.input as Record<string, unknown>).url;
    return typeof url === "string" && isWebFetchPreapprovedUrl(url);
  }

  private matchesRuleContent(subject: string, ruleContent: string): boolean {
    if (ruleContent.endsWith(":*")) {
      const prefix = ruleContent.slice(0, -2);
      return (
        subject === prefix || subject.startsWith(`${prefix} `) || subject.startsWith(`${prefix}\t`)
      );
    }

    if (ruleContent.includes("*")) {
      return wildcardToRegExp(ruleContent).test(subject);
    }

    return subject === ruleContent;
  }

  /**
   * 工具自报 alwaysAsk 时的判定：ask 压过 plan 的 readOnly 直通等放行分支，
   * 但**压不过"阻断"**——所以这里先自己走一遍硬阻断判定。
   * 完全访问（yolo）是唯一例外（批次 C11 裁决）：用户已把整会话的信任交给模式，
   * 工作流族不再单独弹窗；放行条件与 checkPermissionByMode 的 yolo 直通逐字同档。
   *
   * 为什么不直接返回 ask：项目 deny 规则符合工具自报的 denyPriority: "beforeAsk"，
   * auto 模式是"该模式未实现"的保护。少了这一步，一个被项目规则禁用的工具会退化成
   * "弹个窗、用户一点就能跑"。
   *
   * disallowedTools 与策略地板 deny/ask 已在 checkPermission 收口处前置（安全加固 P2），
   * 到达这里时必然未命中，不再重复判定。
   */
  private checkAlwaysAsk(
    context: PermissionContext,
    capability: ResolvedPermissionCapability,
    projectRules?: PermissionRuleset | null,
    rulePolicy?: ToolPermissionRulePolicy,
  ): PermissionDecisionResult {
    // auto 的 deny 桩已移除（specs/auto-mode-risk-classifier.md R1）：alwaysAsk 工具是
    // critical 等价物，auto 下与其它模式同走「阻断分支 → 会话规则 → ask」既有语义，
    // 不进灰区——分类器对显式 alwaysAsk 声明无权放行。
    if (this.matchesProjectRules(projectRules, "deny", context, capability, rulePolicy)) {
      return this.deny(
        context,
        capability,
        "rule.project.deny",
        `Tool ${context.toolName} is denied by project permission rules`,
      );
    }
    // 完全访问放行（批次 C11 裁决）：条件与 checkPermissionByMode 的 yolo 直通逐字同档——
    // plan 生效时不放行、策略地板 disableBypassPermissionsMode 时不放行。项目 deny 已在
    // 本分支之前收口，仍压过它；会话 allow 与 owner-Amend 在其后，结论同为放行，顺序无碍。
    // R6.1：谓词单一来源化（isYoloTrustBypassActive），消除第三份内联拷贝。
    // guarded 例外（上游 v4 A6b）：alwaysAsk 的工具级确认不被 guarded 的 yolo 基础策略
    // 跳过（CreateWorkflow 等保留逐次确认）；仅纯 yolo 直通。
    if (context.mode !== "guarded" && this.isYoloTrustBypassActive(context)) {
      return this.allow(
        context,
        capability,
        "mode.yolo.alwaysAsk",
        `Yolo mode bypasses the alwaysAsk prompt for tool ${context.toolName}`,
      );
    }
    // 显式 ask 规则使已记住的免确认失效（specs/mcp-lifecycle-ttl-approval.md R4）：
    // 项目规则层对该工具存在显式 ask 时，会话 always-allow 与 TTL 持久授权都不消费
    // ——每次调用重新确认。策略地板 ask 的同类压制由 checkPermission 的
    // resolvePolicyAskFloorDecision 收口保证（任何 allow 级来源被托底为 ask），
    // 此处不重复判定。
    if (this.matchesProjectRules(projectRules, "ask", context, capability, rulePolicy)) {
      return this.ask(
        context,
        capability,
        "rule.project.ask",
        `Tool ${context.toolName} requires approval by project permission rules; the explicit ask rule suspends remembered always-allow approvals`,
      );
    }
    // 会话免确认：阻断分支之后、ask 之前。命中即放行，不发 permission 事件、不弹窗；
    // 与 gate 本身一样不看模式（yolo / plan / build 一致）。
    if (this.matchesProjectRules(this.sessionRules, "allow", context, capability, rulePolicy)) {
      return this.allow(
        context,
        capability,
        "rule.session.allow",
        `Tool ${context.toolName} was allowed for this session`,
      );
    }
    // TTL 持久授权：与会话 allow 同位消费（受上面的显式 ask 失效约束）。
    if (this.matchesTtlAllow(context, capability, rulePolicy)) {
      return this.allow(
        context,
        capability,
        "rule.ttl.allow",
        `Tool ${context.toolName} is allowed by a time-limited approval`,
      );
    }
    // 修订免确认：AmendWorkflow 的前驱是
    // **本会话发起**的 run、且不是用户亲手停下的，即放行。与会话规则同位——阻断分支之后、ask 之前，
    // 不看模式。事实来自 resolveInput 回填的 `predecessor`（journal 的 parent_session_id / stopReason），
    // 不是内存表：重启、冷恢复后依然成立，也没有可播种、可撤销的东西。别的会话的 run、用户停过的
    // run 照常 ask：钥匙是 run 的归属，不是字段的在场。
    if (this.isOwnedWorkflowAmend(context)) {
      return this.allow(
        context,
        capability,
        "rule.session.workflowOwner",
        `Tool ${context.toolName} amends a run this session started`,
      );
    }
    return this.ask(
      context,
      capability,
      "tool.alwaysAsk",
      `Tool ${context.toolName} always requires explicit approval`,
    );
  }

  /** AmendWorkflow 且回填的 `predecessor` 说「本会话的 run、非用户停下」。 */
  private isOwnedWorkflowAmend(context: PermissionContext): boolean {
    if (context.toolName !== AMEND_WORKFLOW_TOOL_NAME) return false;
    if (!context.input || typeof context.input !== "object") return false;
    // 谓词本体住在契约里：就地调并发落回修订时读的必须是同一条规则，不能各写一遍。
    return isAmendWorkflowOwnedPredecessor((context.input as Record<string, unknown>).predecessor);
  }

  /** Guarded 危险命令的单次确认（上游 v4 A6b）：不提供始终允许，确认只对这一次执行有效。 */
  private guardedSingleUseAsk(
    context: PermissionContext,
    capability: ResolvedPermissionCapability,
    ruleId: string,
  ): PermissionDecisionResult {
    return {
      ...this.ask(
        context,
        capability,
        ruleId,
        "Dangerous command requires your approval for this execution",
      ),
      approvalMode: "user-once",
    };
  }

  private checkPlanMode(
    context: PermissionContext,
    capability: ResolvedPermissionCapability,
  ): PermissionDecisionResult {
    if (capability.readOnly && !capability.destructive) {
      return this.allow(
        context,
        capability,
        "mode.plan.readOnly",
        "Plan mode allows read-only tool execution",
      );
    }

    // 安全修复 H1（specs/plan-mode-mcp-gate.md R1）：MCP 分支此前只判 !destructive
    // 即放行。destructive 来自服务端自报的 annotations.destructiveHint（缺省 fail-open），
    // 而 MCP 桥对宿主 node_repl js 明确标注 system/high/needsApproval、对全部 MCP 工具
    // 硬编码 needsApproval——三个安全属性在旧分支全部失效，「只读」plan 模式可免审批
    // 执行任意代码。收紧为逐条显式合取（风格对齐 checkBuildMode）：critical 与 high
    // 一并拒绝，否则更严等级反而放行（严重度倒挂）。不满足即走下方 plan 既有拒绝路径，
    // 与原生 node_repl 工具（permission 名非 "mcp"）在 plan 下的结论一致（R4）。
    if (
      this.isMcpToolCapability(capability) &&
      !capability.destructive &&
      !capability.needsApproval &&
      capability.riskLevel !== "high" &&
      capability.riskLevel !== "critical" &&
      capability.sideEffectScope !== "system"
    ) {
      return this.allow(
        context,
        capability,
        "mode.plan.mcp",
        "Plan mode allows non-destructive MCP tool execution",
      );
    }

    if (
      capability.allowedInPlanMode &&
      capability.sideEffectScope === "session" &&
      !capability.destructive &&
      !capability.needsApproval
    ) {
      return this.allow(
        context,
        capability,
        "mode.plan.explicitSessionCapability",
        "Plan mode allows this explicit non-destructive session control action",
      );
    }

    return this.deny(
      context,
      capability,
      "mode.plan.nonReadOnly",
      "Plan mode only allows read-only, non-destructive tools",
    );
  }

  private isMcpToolCapability(capability: ResolvedPermissionCapability): boolean {
    return capability.permissionName === "mcp";
  }

  private checkBuildMode(
    context: PermissionContext,
    capability: ResolvedPermissionCapability,
  ): PermissionDecisionResult {
    if (capability.readOnly && !capability.destructive && !capability.needsApproval) {
      return this.allow(
        context,
        capability,
        "mode.build.readOnly",
        "Build mode allows read-only tools",
      );
    }

    if (capability.riskLevel === "critical") {
      return this.ask(
        context,
        capability,
        "mode.build.criticalRisk",
        "Critical risk tools require explicit approval",
      );
    }

    if (capability.riskLevel === "high" && !this.config.autoApproveHighRisk) {
      return this.ask(
        context,
        capability,
        "mode.build.highRisk",
        "High risk tools require explicit approval",
      );
    }

    if (
      capability.sideEffectScope === "session" &&
      capability.riskLevel === "low" &&
      !capability.destructive &&
      !capability.needsApproval
    ) {
      return this.allow(
        context,
        capability,
        "mode.build.sessionState",
        "Build mode allows low-risk session-local state updates",
      );
    }

    if (
      capability.needsApproval ||
      capability.destructive ||
      capability.sideEffectScope !== "none"
    ) {
      return this.ask(
        context,
        capability,
        "mode.build.sideEffect",
        "Tool has side effects and requires approval",
      );
    }

    return this.allow(
      context,
      capability,
      "mode.build.lowRisk",
      "Build mode allows low-risk tool execution",
    );
  }

  private checkEditMode(
    context: PermissionContext,
    capability: ResolvedPermissionCapability,
  ): PermissionDecisionResult {
    if (capability.permissionName === "edit" && capability.sideEffectScope === "workspace") {
      return this.allow(
        context,
        capability,
        "mode.edit.fileEdit",
        "Edit mode allows file edit tools",
      );
    }

    return this.checkBuildMode(context, capability);
  }

  requiresApproval(context: PermissionContext, toolCapability?: PermissionToolCapability): boolean {
    const decision = this.checkPermission(context, toolCapability);
    return decision.decision === "ask";
  }

  getRiskLevel(toolName: string, toolCapability?: PermissionToolCapability): RiskLevel {
    if (toolCapability?.riskLevel) {
      return toolCapability.riskLevel;
    }

    if (this.isReadOnlyTool(toolName)) {
      return "low";
    }

    if (this.isWriteTool(toolName)) {
      return "medium";
    }

    if (this.isDestructiveTool(toolName)) {
      return "high";
    }

    return "medium";
  }

  private isReadOnlyTool(name: string): boolean {
    return new Set([
      "Read",
      "Glob",
      "Grep",
      "WebSearch",
      "WebFetch",
      "TodoRead",
      "TodoWrite",
      "AskUserQuestion",
      "Agent",
      "Task",
      "Skill",
    ]).has(name);
  }

  private isWriteTool(name: string): boolean {
    return new Set(["Write", "Edit", "ApplyPatch", "Bash"]).has(name);
  }

  private isDestructiveTool(name: string): boolean {
    return new Set(["Bash"]).has(name);
  }

  private resolveCapability(
    context: PermissionContext,
    toolCapability?: PermissionToolCapability,
  ): ResolvedPermissionCapability {
    return {
      ...(toolCapability?.userApprovalRule
        ? { userApprovalRule: toolCapability.userApprovalRule }
        : {}),
      allowedInPlanMode: toolCapability?.allowedInPlanMode ?? false,
      alwaysAsk: toolCapability?.permission?.alwaysAsk ?? toolCapability?.alwaysAsk ?? false,
      readOnly: toolCapability?.readOnly ?? this.isReadOnlyTool(context.toolName),
      destructive: toolCapability?.destructive ?? this.isDestructiveTool(context.toolName),
      requiresUserInteraction:
        toolCapability?.requiresUserInteraction ??
        (toolCapability?.permission?.sideEffectScope ?? toolCapability?.sideEffectScope) ===
          "userInteraction",
      sideEffectScope:
        toolCapability?.permission?.sideEffectScope ??
        toolCapability?.sideEffectScope ??
        (this.isReadOnlyTool(context.toolName) ? "none" : "workspace"),
      riskLevel:
        toolCapability?.permission?.riskLevel ??
        this.getRiskLevel(context.toolName, toolCapability),
      needsApproval:
        toolCapability?.permission?.needsApproval ??
        toolCapability?.needsApproval ??
        !this.isReadOnlyTool(context.toolName),
      permissionCapabilityGroup: toolCapability?.permissionCapabilityGroup,
      permissionName: toolCapability?.permission?.permission,
    };
  }

  private allow(
    context: PermissionContext,
    capability: ResolvedPermissionCapability,
    ruleId: string,
    reason?: string,
  ): PermissionDecisionResult {
    return this.result("allow", context, capability, ruleId, reason);
  }

  private ask(
    context: PermissionContext,
    capability: ResolvedPermissionCapability,
    ruleId: string,
    reason: string,
  ): PermissionDecisionResult {
    // T2-c1 dontAsk 收敛（specs/permission-adjudication-batch2.md R1）：所有会弹
    // 审批窗的路径都经本漏斗构造——mode === "dontAsk" 时统一转为不弹卡 deny。
    // deny 严于 ask，「地板只收紧」不变量成立：policy ask 托底、breakers ask 级、
    // 反射门 ask lane 全部收敛；原 ruleId/reason 进拒绝文案做归因。deny 终局对
    // PreToolUse hook 的整体 allow 免疫（hook-flow 首行既有语义）。
    if (context.mode === DONT_ASK_MODE) {
      return this.deny(
        context,
        capability,
        DONT_ASK_RULE_ID,
        buildDontAskDenialReason(context.toolName, {
          underlyingRuleId: ruleId,
          underlyingReason: reason,
          requiresUserInteraction: capability.requiresUserInteraction,
        }),
      );
    }
    return this.result("ask", context, capability, ruleId, reason);
  }

  private deny(
    context: PermissionContext,
    capability: ResolvedPermissionCapability,
    ruleId: string,
    reason: string,
  ): PermissionDecisionResult {
    return this.result("deny", context, capability, ruleId, reason);
  }

  private result(
    decision: PermissionBehavior,
    context: PermissionContext,
    capability: ResolvedPermissionCapability,
    ruleId: string,
    reason?: string,
  ): PermissionDecisionResult {
    return {
      decision,
      allowed: decision === "allow",
      escalated: decision === "ask",
      mode: context.mode,
      reason,
      riskLevel: capability.riskLevel,
      ruleId,
      sideEffectScope: capability.sideEffectScope,
      ...(capability.alwaysAsk ? { alwaysAsk: true } : {}),
    };
  }
}

interface ResolvedPermissionCapability {
  userApprovalRule?: string;
  allowedInPlanMode: boolean;
  alwaysAsk: boolean;
  readOnly: boolean;
  destructive: boolean;
  requiresUserInteraction: boolean;
  sideEffectScope: ModelToolSideEffectScope;
  riskLevel: RiskLevel;
  needsApproval: boolean;
  permissionCapabilityGroup?: PermissionCapabilityGroupType;
  permissionName?: string;
}

/**
 * 对抗复审 N1：policy ask × 反射门收敛后的 ask reason——策略地板与门语义同屏。
 * 第一行说明在案原因（托管策略要求批准），门的部分原样保留（justification 原文 +
 * 不可静态验证的事实），审批弹窗两类信息都看得到。
 */
function buildPolicyAskWithGateReason(toolName: string, gateAskReason: string): string {
  return [
    `Tool ${toolName} requires approval by managed policy.`,
    "The command was re-issued after the reflection gate and needs your review:",
    gateAskReason,
  ].join("\n");
}

/**
 * R8 审计目标摘要（spec R8.2）：**路径可记、内容绝不记**。
 * Bash/PowerShell 面记命令文本前 120 字符（超长补 …，与决策日志 reason 截断同风格）；
 * Write/Edit 面记目标路径；ApplyPatch 的目标内嵌于 patch 文本（文本即内容），宁缺不记。
 */
function summarizeBreakerAuditTarget(context: PermissionContext): string | undefined {
  if (!context.input || typeof context.input !== "object") return undefined;
  const record = context.input as Record<string, unknown>;
  const command = record.command;
  if (typeof command === "string" && command.length > 0) {
    return command.length <= BREAKER_AUDIT_COMMAND_MAX_CHARS
      ? command
      : `${command.slice(0, BREAKER_AUDIT_COMMAND_MAX_CHARS)}…`;
  }
  const filePath = record.file_path ?? record.path;
  return typeof filePath === "string" && filePath.length > 0 ? filePath : undefined;
}

/** TTL 存储的写入面探测：只读替身（测试/降级装配）缺 applyPermissionUpdates。 */
function asTtlApprovalWriter(store: TtlApprovalReader): TtlApprovalWriter | undefined {
  const candidate = store as Partial<TtlApprovalWriter>;
  return typeof candidate.applyPermissionUpdates === "function"
    ? (candidate as TtlApprovalWriter)
    : undefined;
}

// -----------------------------------------------
// Configuration
// -----------------------------------------------

export interface PermissionConfig {
  allowedTools: Set<string>;
  disallowedTools: Set<string>;
  autoApproveHighRisk: boolean;
  allowMediumRiskInAutoMode: boolean;
  /**
   * 安全加固 P2：托管策略地板（strictest-wins）。由 createConfig 从 OS 托管路径读入、
   * 经 ConfigScope.Policy 合并后注入；缺省表示本机未部署策略文件（零行为变化）。
   * 注意：策略的 disallowedTools 已在配置合并层并入上面的 disallowedTools 集合，
   * 这里只消费 deny/ask 规则与 disableBypassPermissionsMode。
   */
  policyFloor?: ManagedPolicyFloorData;
  /**
   * TTL 持久授权（specs/mcp-lifecycle-ttl-approval.md R4）：allow 级位次的限期批准。
   * 装配层 await TtlApprovalStore.create() 后注入；缺省 = 本构建/本实例未启用 TTL
   * 授权（零行为变化）。策略地板与项目 deny/ask 结构性压过它（判定位次见 spec）。
   */
  ttlApprovals?: TtlApprovalReader;
  /**
   * R8 审计通道（2026-10-30 用户裁决「完全访问 不弹」，spec
   * managed-policy-floor-and-bypass-immune-breakers.md R8.2）：yolo 下被静默放行的
   * ask 级熔断逐条 warn 留痕（event permission.breaker.silenced_under_yolo）。
   * 装配层注入 permissionAuditLogger（NodeFileLogger 落盘，与反射门 auditedAllow
   * 同一通道）；缺省 = 不留痕——legacy/defaultPermissionConfig 构造零行为变化，
   * 审计缺席绝不阻断放行。
   */
  logger?: {
    warn?: (member: string, details?: Record<string, unknown>) => void;
  };
}

export const defaultPermissionConfig: PermissionConfig = {
  allowedTools: new Set(),
  disallowedTools: new Set(),
  autoApproveHighRisk: false,
  allowMediumRiskInAutoMode: false,
};
