# Agent Note：变更请求与工作树改为会话面板界面

Status: implemented

[English](2026-12-17-forge-worktree-panel-merge.md) | 中文

## Problem

Forge 面板此前独立占用右侧边栏的 `forge-panel` 标签类型，靠会话标题栏的一个按钮开关；工作树的设置/状态与本地变更又落在另一组 `forge-changes` 地址的界面上。DSH 后来把独立的 Git 工作树组合包并入「变更请求与工作树」组合包，并把变更请求、检出与本地变更视图移进会话面板的环境区，不再保留侧边栏标签页或标题栏按钮。QiLin 的 forge 界面仍带着侧边栏标签页、它的引导页条目、标题栏开关，以及独立的「Git 工作树」插件卡片。

## Decision

把 forge 交互对齐 DSH 的合并形态：

- **移除侧边栏标签页**。`client-ui-forge` 不再注册 `forge-panel` 标签类型、`sidebar.right.pane.tab` 正文/标题、引导页条目与 `conversation.session.header.utilities` 按钮。`forge-changes` 变更视图仍是侧边栏资源标签页（从会话面板的行与变更请求卡片的查看操作打开）。删除 `ForgeTab`、`ForgeTabTitle`、`HeaderButton` 与 `LocalChangesCard`；`ForgeChangesService.kinds` 去掉已移除的 `panel` 成员，只保留 `changes`。
- **会话面板界面**。会话面板的环境区在项目目录行之后增加三行（order 20/30/40）：检出行（分支/worktree 类型、路径提示、目录上下文菜单、worktree 被删时的恢复，并在挂载与窗口获得焦点时刷新）、本地变更行（变更文件数与新增/删除行数，打开变更视图，条件满足时菜单提供「创建变更请求」）与连接行（数据流断开提示与重试）。新增 `change-requests` 分区（order 100，环境区之后的第一个自定义分区）渲染已绑定的变更请求卡片，带登录状态、按会话保存的展开/折叠选择（独占 store `createChangeRequestsSectionStore`）与既有 `forge.change-request.card.actions` 子槽位；标题旁的数量注册到 `conversation.session.panel.section.actions`。
- **独立工作树卡片退役**。`@qilin-agent/experimental-tool-worktree` 从 `MORE_BUNDLES`/`EXPERIMENTAL_BUNDLES` 移入 `HIDDEN_BUNDLES`，与上游一致：独立的工具组合包没有卡片，合并后的「变更请求与工作树」组合包携带工作树工具。`SUPERSEDED_BUNDLES` 仍会在启用合并组合包时退役已选中的独立条目。
- forge 组合包自身的卡片保留：DSH 也把「变更请求与工作树」列为唯一实验组合包。

## Alternatives considered

**保留侧边栏标签页并在旁边加面板分区。** 同一批变更请求出现两个家、一个开关标签页的标题栏按钮、环境行又在第二处。DSH 在加面板时移除了侧边栏界面，移植跟随这个形态。

**保留独立工作树卡片，只在启用 forge 组合包时隐藏它。** 插件页仍为一项能力展示两张卡片，还可能让人启用重复的 `worktree`/`tool-worktree` 行；隐藏独立组合包从根本上消除 SUPERSEDED 映射此前只是修补的重复。

## Consequences

右侧边栏失去变更请求总览标签页，会话标题栏失去 forge 开关；打开变更视图仍从环境行或卡片进入。会话面板现在承载 Git 检出、本地变更、断开状态与已绑定变更请求。捕获侧边栏引导页或标题栏工具的 snapshot/e2e 会改变形状。`ForgeChangesService.kinds` 只有一个成员；引用 `panel` 的外部消费者必须去掉它。

## Verification

- `pnpm vitest run packages/experimental/client-ui-forge packages/util/official-bundles packages/client/ui-plugin-manager packages/boot/app-boot/tests/profile.spec.ts packages/experimental/forge-bundle packages/experimental/tool-worktree packages/experimental/worktree`——1447 项通过，含新增的会话面板 forge 用例（行、分区、登录、折叠、卡片操作）与更新后的挂载注册断言。
- `pnpm run typecheck` 无错；`pnpm run verify-client-ui-i18n` 通过；`gen-client-catalog` 重新生成了 slot 目录。
