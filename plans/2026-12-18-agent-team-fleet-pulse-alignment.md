# 智能体团队页对齐 dsh-context 编队（Mission Pulse）计划

日期：2026-12-18。QiLin 基线：`v3.1.13-rc.3`+3。

## 1. 需求

将 QiLin 「智能体团队」标签页的内容、样式与展示维度对齐 `dsh-context` 插件「编队」（Fleet / Mission Pulse）页面，同时保留现有智能体团队功能（成员名单、共享任务创建/编辑/删除/领取/完成/重开、指派、打开成员会话、刷新、错误与冲突提示）。

参考实现：`bowenliang123/dsh-context@main` 的 `src/client/components/missionPulse.tsx`、`pulseTimeline.tsx`、`pulseEvents.tsx`、`src/client/pulseModel.ts`、`src/client/styles/pulse.css`、`fleet.css` 与 `docs/fleet-overview.png`。

## 2. dsh-context 编队展示维度

- **顶部 Mission Pulse 摘要**：eyebrow（AGENT NETWORK / TIME）、标题、副标题、运行信号条；右侧 4 个指标：Agents、Running、Work items、Messages。
- **Agent Network（左侧卡片）**：卡片标题与副标题；chips（Agent 数、运行中数、tokens、team 成员/任务数）；图例（系统提示词/工具定义/消息/空闲窗口/运行中连线）；家族关系图（Agent 卡片、token/耗时/步数/上下文占比、分支边、运行流）。
- **Cross-Agent Collaboration（右侧上方卡片）**：记录数/泳道数、搜索、Earliest/Latest 排序；任务编号标记条；每个 Agent 一条泳道（头像、名称、模型/tokens/步数/事件数、轨道点、委派连线、可收起空闲泳道）；点击 Agent 或任务可筛选/选中。
- **Teamwork Tasks（右侧下方卡片）**：N/M 工作项、搜索、状态筛选（全部/进行中/待处理/已完成，带数量并高亮当前项）；按 owner 分组（头像、名称、活动状态、任务数量）；任务卡片（编号徽标、主题、状态、描述、write scopes、依赖链、警告、展开详情）；空状态/无匹配状态。
- **Event Inspection（底部通栏卡片）**：显示数量；类型筛选（全部/消息/委派，带数量）；搜索；事件列表（时间、发送/接收方头像与名称、类型徽标、摘要）；选中事件的详情面板（类型、完整时间、参与者、完整内容、筛选该 Agent/打开会话）；关闭详情。
- **视觉**：大圆角卡片（~12px）、柔和分层背景与顶部品牌渐变 header、紧凑 11-12px 字号、彩色 owner 强调边、头像圆形色块、状态点、深色/浅色自适应 token；卡片间距 12px，主区两列等宽（窄屏堆叠），底部事件卡片通栏。

## 3. QiLin 数据映射

- 使用现有 `useFormation`（`SquadAgent[]`、`TeamProjection`、`SquadCounts`）与 `collaborationEvents(agents)`（`delegation` + `message`）。
- Header：Agents = agents.length；Running = counts.running；Work items = 团队任务数 + 未对应团队任务的被委派子 Agent 数；Messages = 消息事件数（去重）。
- Agent Network：复用 `SquadFormation`（已含 chips/legend/关系图/卡片指标）；外层套卡片头与样式。
- Cross-Agent Collaboration：新建 `SquadLanes`，按 Agent 分泳道；事件点按 family 时间范围定位；委派事件绘制父→子连线；任务标记以 owner 颜色 chips 展示；支持搜索、排序、点击泳道筛选 Agent、点击点选中事件；空闲泳道可收起。
- Teamwork Tasks：复用现有 `TaskCard` / `TaskForm` / `TaskFacts`（保证创建/编辑/完成/重开/删除/指派/刷新行为不变），外包分组、搜索、状态筛选与选中任务高亮；保留 `data-team-tasks`、`data-team-task`、`data-squad-tasks`、`data-squad-task` 供现有测试/集成使用。
- Event Inspection：新建 `PulseEvents`，事件来自 collaborationEvents；类型按 QiLin 实际两类消息（`agent-message`/`team-message`）与 `delegation` 展示；详情提供筛选该 Agent 与打开会话（`openTeammate` / `openAgent`）。
- Roster 名单与成员卡保留为独立卡片（保持原有“成员”维度与打开成员会话功能）。

## 4. 验证

- 新增 `pulse-model.client.spec.ts` 覆盖工作项计数、事件筛选、依赖链、任务分组。
- 新增 `squad-lanes.client.spec.tsx` 与 `pulse-events.client.spec.tsx`；更新/扩展现有 `team-body.client.spec.tsx` 保持全部既有行为断言通过并覆盖新筛选/搜索/事件详情。
- 运行 `packages/client/ui-agent-team/tests` 全量、覆盖率、oxlint、tsc、build；刷新/新增 Web e2e/截图（如可构造团队状态的 seeded 测试）。
- 更新中英文 README/locale；六维审计回写本文件。

## 5. 执行记录（2026-12-18）

- 新增 `src/client/pulse-model.ts`：`workItemsOf`、`messageCountOf`、`taskFilterCounts`、`filterTeamTasks`、`groupTasksByOwner`、`dependencyChainOf`、`eventFilterOf`、`filterPulseEvents`、`relatedAgentIdsOf`、`eventsOfAgent`、`senderAgentOf`、`taskBadgeOf`、`agentHueOf`、`ownerHueOf`。
- 新增 `src/client/SquadLanes.tsx` 与 `SquadLanes.module.css`：任务编号标记条、按 Agent 的泳道、共享时间轨道上的消息点与委派竖线、搜索、最早/最新排序、选中 Agent 邻域筛选、空闲泳道收起/恢复。
- 新增 `src/client/PulseEvents.tsx` 与 `PulseEvents.module.css`：事件计数、全部/消息/团队消息/委派筛选、搜索、Agent 筛选 chip、事件行、详情面板（发送方/接收方、完整文本、筛选该 Agent、打开会话）与关闭。
- 重写 `src/client/TeamBody.tsx` 与 `TeamBody.module.css` 为 Mission Pulse 布局：顶部摘要带（4 指标与信号条）、两列主区（Agent Network 卡 + 跨 Agent 协作卡 + 协作任务卡）、通栏事件检查卡、成员名单卡；保留所有写操作（创建/编辑/删除/完成/重开/指派/刷新）、忙碌与冲突/拒绝/失败通知、`data-team-task`/`data-squad-task` 等选择器。任务卡新增负责人色边、编号徽标、按负责人分组（头像、活动状态、任务数）、状态标签与搜索；任务选中时点亮 blocked-by 依赖链。
- `TeamBody` 的 Agent 筛选同时驱动网络、泳道与任务分组；点击事件点或任务编号联动到事件检查/任务板；悬停负责人仍联动网络与任务卡。
- `squad-model.ts` 的 `CollaborationEvent` 消息事件补充 `messageKind`，用于区分 `agent-message` 与 `team-message`。
- 删除已不被渲染的 `SquadTimeline.tsx`、`SquadTimeline.module.css` 与对应旧测试；旧列表由泳道时间线与事件检查替代。
- `locales.ts` 中英文新增 34 个键并保持键集一致（137/137）；英文卡片标题与 dsh-context 一致（Agent Network / Cross-Agent Collaboration / Teamwork Tasks / Event Inspection）。
- 中英文 README 的页面章节、实现表与限制说明同步更新并重录 `README.i18n.yaml`。
- 新增 `apps/web/tests/agent-team-pulse.e2e.ts`：通过 `seedSession` 生成含 3 个 Agent、3 条任务（进行中/已完成/待处理被阻塞）、团队消息、peer 消息与 2 条委派的无密钥会话家族，启用 `@qilin-agent/agent-team-profile` 后在真实 Web 应用中验收布局、指标、事件筛选与详情、任务状态筛选、泳道筛选和刷新。`seedSession` 新增可选 `parentSession`，使 seeded 子会话带持久 parent/origin 链接；该测试已登记进两个 tsconfig。

## 6. 六维审计

| 维度 | 结论 | 说明 |
|---|---|---|
| 功能保留 | 通过 | 创建/编辑/删除/完成/重开/改派/刷新、成员名单及打开成员会话、冲突/拒绝/错误/忙状态均由原有 store 与 `team-writes` 驱动，未被页面重排改动；`data-team-task` 等关键选择器保留。 |
| 对齐 dsh-context 编队 | 通过 | 顶部摘要 4 指标；两列主区顺序为 Agent Network（左）与 Collaboration/Tasks（右）；底部 Event Inspection；任务按 owner 分组且有状态标签与搜索；事件详情含参与者与筛选/打开操作。无费用字段（QiLin 无定价数据），未引入跨会话总览。 |
| 数据真实性 | 通过 | 全部计数与列表来自 `useFormation`、`agentTeam` 投影与 `collaborationEvents`，未硬编码示例数据；`lead` 发送人解析兼容 roster 字面名。 |
| 样式与可访问性 | 通过 | CSS Modules + 语义 token（无字面颜色）；所有按钮有可见文本或 `aria-label`，选中态用 `aria-pressed`，搜索框有标签，标签筛选与泳道分组有 `role=group`/`aria-label`，减少动效偏好下关闭信号条动画，容器查询在窄宽度堆叠两列与成员卡。 |
| i18n 与文档 | 通过 | `verify-client-ui-i18n` 通过；zh/en 键集 137/137 一致；README 中英同步且 `verify-translation-pairing` 通过。 |
| 测试与回归 | 通过 | 包内 11 个测试文件 180 项全部通过；新增文件行/语句/函数/分支覆盖率 100%；oxlint 0 warning / 0 error；`tsc -b tsconfig.host.json`、`tsc -b tsconfig.client.json`、`pnpm run build` 通过；Web e2e `agent-team-pulse.e2e.ts` 通过并检查两次截图。 |

## 7. 验证记录

- `pnpm exec vitest run packages/client/ui-agent-team/tests`：11 files / 180 tests passed。
- `pnpm exec vitest run --coverage --coverage.include='packages/client/ui-agent-team/src/**' packages/client/ui-agent-team/tests`：`pulse-model.ts`、`SquadLanes.tsx`、`PulseEvents.tsx`、`TeamBody.tsx` 均无覆盖率失败项（该命令仍列出包内未改历史文件的既有缺口，例如 `TeamBoard.tsx` 在仅跑本包测试时的覆盖）。
- `pnpm exec tsx scripts/run-oxlint.ts packages/client/ui-agent-team`：0 errors / 0 warnings。
- `NODE_OPTIONS=--max-old-space-size=8192 pnpm exec tsc -b tsconfig.host.json`、`tsconfig.client.json`、`pnpm run build`：通过。
- `pnpm run verify-client-ui-i18n`、`pnpm run verify-css-tokens`、`pnpm run verify-translation-pairing packages/client/ui-agent-team/README.md`：通过。
- `pnpm exec vitest run --config vitest.web.config.ts apps/web/tests/agent-team-pulse.e2e.ts`：通过（真实 Web 应用 seeded 家族）。
