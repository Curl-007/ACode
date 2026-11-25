// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: brand rename；B1-b 面（mention/file.viewer/surface/logs pane 契约随后批，
// spec: apps/acode-cli/specs/extension-host-port.md §10）。
// extension-slots 的公开契约。
// Renderer 只持三份数据的最近一份：静态表（Window Host）、贡献表快照（扩展进程：运行状态与动态值）、
// 扩展进程状态（Main）。插槽条目由三者合并得到；插槽组件只渲染数据，样式由壳层决定。
import type {
  ContributionSnapshot,
  ExtensionHostStatus,
  ExtensionStaticTable,
  ExtensionViewInput,
  LocalizedText,
  SlotBadge,
  SlotValue,
  StaticSlotItem,
  StaticView,
} from "@acode/shared/extension-host";
import type { ModelSelection } from "@acode/shared";

/** Renderer 持有的三份最近数据；合并函数（domain/slotSelectors.ts）只读它们。 */
export interface ExtensionSlotsSources {
  table: ExtensionStaticTable | null;
  snapshot: ContributionSnapshot | null;
  status: ExtensionHostStatus | null;
}

export interface ComposerStatusSlotProps {
  workspacePath: string | null | undefined;
  workspaceIdentity?: string | null;
  /** 草稿为预热会话 id；没有会话时只显示 App 与工作区作用域的值。 */
  sessionId: string | null | undefined;
}

/** 一个要渲染的插槽条目：静态声明 ⊕ 运行状态 ⊕ 按作用域合并后的动态值。 */
export interface ExtensionSlotEntry {
  item: StaticSlotItem;
  pluginName: string;
  value: SlotValue;
  /**
   * target 在扩展进程里（view、command）且扩展进程已停止：条目不可用，显示「扩展已停止」，
   * 点击改为重新加载。MCP App 等不经扩展进程的条目始终为 false。
   */
  hostStopped: boolean;
}

/** 启动页问题行：每个插件最多一行。invalid 带字段路径。 */
export interface ExtensionProblem {
  pluginId: string;
  name: string;
  version?: string;
  state: "failed" | "invalid" | "incompatible";
  reason: string;
  path?: string;
}

export interface ComposerStatusSlotModel {
  items: ExtensionSlotEntry[];
  /** 执行命令（命令全局 id），作用域为当前会话；失败只记日志。 */
  runCommand(commandId: string): void;
}

export interface ExtensionLauncherModel {
  /** sidePane.launcher 的视图条目（已按作用域合并动态值并过滤 visible=false）。 */
  views: ExtensionLauncherViewItem[];
  /** 打开视图标签；不在提供方内时为 null。 */
  openView: OpenExtensionView | null;
  /** 清单问题（extension 非法、不兼容、条目不可用）与激活失败。 */
  problems: ExtensionProblem[];
  /** 扩展进程已停止（崩溃预算耗尽）。 */
  stopped: boolean;
  /** 重新加载扩展；没有扩展门面时为 null。 */
  reload: (() => void) | null;
}

export interface ExtensionLauncherViewItem {
  /** 条目全局 id。 */
  itemId: string;
  /** 视图全局 id。 */
  viewId: string;
  title: LocalizedText;
  icon?: string;
  /** 所属扩展的插件名，作启动页行的说明。 */
  pluginName: string;
  /** 动态值的悬停说明。 */
  tooltip?: string;
  /** 扩展进程已停止：行显示「扩展已停止」，操作改为重新加载。 */
  hostStopped: boolean;
}

export interface ExtensionLauncherSectionProps {
  /** 当前工作区：sidePane.launcher 的动态值按工作区作用域合并。 */
  workspacePath?: string | null;
  workspaceIdentity?: string | null;
}

/**
 * 扩展视图标签页：工作区级，草稿发送首条消息、切换会话后保留。
 * id 由视图全局 id 派生，同一视图在一个侧栏只开一个。
 * 只在内存里（与其他侧栏标签相同），标题与图标在打开时从静态表取。
 */
export interface ExtensionViewSidePaneTab {
  id: `extension-view:${string}`;
  type: "extension-view";
  viewId: string;
  title: LocalizedText;
  icon?: string;
  /** 打开对象：file.viewer 打开文件时带，交给视图实例的 view.input。 */
  input?: ExtensionViewInput;
  /** 视图声明了 scope: "app"：这样的标签跟着当前工作区移动，切换工作区不卸载、不重建实例。 */
  appScoped?: true;
  ownerTaskId?: string | null;
  workspaceKey?: string | null;
  openedAt?: number;
}

/** 侧栏当前目标：焦点窗格的会话（草稿为预热会话），视图实例的作用域由它决定。 */
export interface ExtensionViewTarget {
  workspacePath: string;
  workspaceIdentity?: string;
  sessionId: string | null;
}

/** 一个对话窗格报告给 Window Host 的屏幕会话（Renderer 报告）。 */
export interface WorkbenchPaneReport {
  paneId: string;
  /** 有效会话：正式会话 id，或草稿的预热会话 id；还没有时不报告。 */
  sessionId: string | null;
  workspacePath: string;
  workspaceIdentity?: string;
  isDraft: boolean;
  focused: boolean;
  /** 草稿的所选模型（只在 Renderer），正式会话不带。 */
  draftModel?: ModelSelection;
}

/** 打开扩展视图标签：启动页条目与能力 views.open 共用。没有该视图时返回 false。 */
export type OpenExtensionView = (viewId: string) => boolean;

/** nav.primary 的一个条目：静态声明 ⊕ App 作用域的动态值。 */
export interface NavPrimaryItem {
  /** 条目全局 id。 */
  itemId: string;
  pluginId: string;
  pluginName: string;
  /** 条目标题；缺省时取视图标题（view target），再缺省取插件名。 */
  title: LocalizedText;
  icon?: string;
  tooltip?: string;
  /** 扩展设置的未读标记：未读数或 "dot"。 */
  badge?: SlotBadge;
  /** view 是视图全局 id，surface 是 `ui.surfaces[].id`（surface 随 B5）。 */
  target: { kind: "view" | "surface"; id: string };
  /** view target 且扩展进程已停止：显示「扩展已停止」，点击改为重新加载。 */
  hostStopped: boolean;
}

export interface NavPrimarySlotModel {
  /** 按当前语言的标题排序（相同时按插件 id）；label 是解析后的标题。 */
  items: Array<NavPrimaryItem & { label: string }>;
  open(item: NavPrimaryItem): void;
}

/** file.viewer 为某个文件选中的查看器（P2c）。 */
export interface FileViewerRoute {
  itemId: string;
  pluginId: string;
  target: { kind: "view" | "surface"; id: string };
  /** view target 的视图声明（标签的图标）。 */
  view?: StaticView;
}
