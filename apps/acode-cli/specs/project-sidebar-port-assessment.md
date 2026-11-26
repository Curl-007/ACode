# Spec：项目侧栏 / 项目层（B2）移植侦察与裁决请求

> 状态：**侦察完成，待产品裁决**（2026-11-26）。
> 对照基线：上游 `zai-org/ZCode` v4.0.0（`a4b44451`）↔ ACode `feature/upstream-v4-batch1`。
> 上游参照：`packages/ui/src/project-sidebar/`（96 文件 16.7k 行）、`project-workflow/`、
> `services/src/project/`、`services/src/remote-projects/`、`docs/ui/*project*`。

## 1. 结论

**B2 不是移植题，是产品架构裁决。** 上游把「项目」提升为侧栏的一等实体（项目 → 任务两层，
跨设备/远端项目平铺混排）；ACode 侧栏是 **workspace 平铺模型**（任务直接挂在 workspace 下）。
两者不是能力差距，是信息架构选择。

## 2. 两侧现状（2026-11-26 实测）

| 面 | 上游 | ACode | 说明 |
|---|---|---|---|
| 侧栏 UI | `ui/src/project-sidebar`（96 文件 16.7k 行） | `ui/src/WorkspaceSidebar*`（4328 行） | 模型不同：项目树 vs workspace 平铺 |
| 项目服务 | `services/src/project`（readTree/saveProject/prepareSession） | `services/src/project`（同四法，已移植） | **服务层已齐** |
| 项目存储 | `project-storage`（SQLite + roots） | `project-storage`（已移植，含 legacy 单 root） | **已齐** |
| 远端项目 | `services/src/remote-projects` + 入口登记 | `remote-projects`（已移植） | **已齐** |
| UI 消费项目 | 侧栏 + composer + 设置页 + 导航 | 仅 `SessionPane` 建任务时取 projectId | **缺口在此** |
| 项目文件夹信任 | `ProjectFolderTrustDialog` + 一次性确认 | 无 | 未移植 |
| 项目目录 owner | `ProjectDirectoryProvider`（窗口级 owner） | 无 | 未移植 |
| 跨设备项目入口 | `addEntry` / 入口列表 + 迟到结果拒绝 | 无 | 未移植 |

**关键事实**：服务层（project / project-storage / remote-projects）已在 ACode 就位并有测试；
缺的是 **UI 层的项目模型**——即是否把侧栏从 workspace 平铺改成项目树。

## 3. 若移植：必须一起落的面

上游项目侧栏不是独立组件，它绑定了六条架构链，任缺一条都会退化成假 UI：

1. **项目目录 owner**（`ProjectDirectoryProvider`）：窗口级唯一 owner，读取/修改/订阅不能混用
   窗口与 Source；迟到结果按请求序号拒绝。
2. **窗口项目服务**（`windowProjectDirectory` 能力）：Web 远端 attachment 的整体可选能力，
   无能力时回退 base 目录；有能力但就绪失败必须报错。
3. **远端入口登记**（`addEntry` + 入口列表）：本机入口 ID 决定远端可见项目集合；移除后迟到
   结果必须拒绝；旧入口仅唯一 cwd 匹配才解析。
4. **项目文件夹信任确认**：有源文件夹的新建/恢复在 saveProject 前确认本次目录；只授权本次
   创建，不持久化。
5. **折叠/视图/草稿 owner**：折叠状态归常驻侧栏，项目行只收值与切换命令；草稿归
   ProjectEditor 唯一持有。
6. **任务行操作复用**：项目下的任务行沿用现有 WorkspaceSidebar 的任务行操作、shared-host
   attachment、continuous/replayable 传输。

估算：3–5 天（含 spec、测试、i18n、桌面与手机双端验证），且需同步改
`useAppPanels` / composer 项目选择 / 设置页项目页签。

## 4. 裁决请求

请在产品层回答一个问题：

**ACode 是否引入「项目」作为侧栏一等实体（项目 → 任务两层）？**

- **A. 引入**：按上游模型移植 B2，同时改造侧栏、composer、设置页与导航。
  代价：3–5 天 + 一次侧栏信息架构变更（影响所有用户的肌肉记忆）。
- **B. 不引入**：ACode 保持 workspace 平铺；服务层的 project/project-storage 继续只作为
  内部归属（当前用法）。B2 登记为「产品架构差异，不移植」。
- **C. 折中**：只移植「项目文件夹信任确认」与「多 root 项目编辑」两项能力，
  侧栏保持平铺。代价约 1 天。

## 5. 本批不做

- 不搬 `project-sidebar` / `project-workflow` 的 UI 层。
- 不改 ACode 侧栏信息架构。
- 不动已就位的 project / project-storage / remote-projects 服务。
