// userInput origin 投影（从 event-normalizer.ts 拆出，400 行门）。
import type { SyntheticUserMessageSource } from "@acode/contracts";

export function userInputOrigin(
  source: SyntheticUserMessageSource | undefined,
): "backgroundResult" | "goalContinuation" | "mailbox" | "synthetic" | "workflowLaunch" | "realUser" {

  switch (source) {
    case "background_task":
      return "backgroundResult";
    case "goal-continuation":
      return "goalContinuation";
    case "subagent":
    case "subagent_message":
      // child 回复是 mailbox runtime carrier，不是真实用户输入；
      // live/cold 即使都隐藏它，也必须保留相同 canonical origin。
      return "mailbox";
    case "team_wake":
      // 宿主团队唤醒（specs/host-team-wake.md R6）：插件 mailbox 事件经宿主注入的 model-only
      // carrier，不是真实用户输入；归 mailbox（与 subagent_message 同档），不是后台任务。
      return "mailbox";
    case "fork":
    case "plugin_reference":
    case "rewind":
    case "todo_reminder":
      return "synthetic";
    // 中枢直接启动：用户在中枢里的真实动作，可见 user row 但以启动卡呈现（origin 区分它与普通气泡）。
    case "workflow_launch":
      return "workflowLaunch";
    default:
      return "realUser";
  }
}
