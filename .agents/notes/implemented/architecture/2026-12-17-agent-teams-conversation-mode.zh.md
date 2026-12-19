# Agent Note：Agent Teams 协作是对话级开关

Status: implemented

[English](2026-12-17-agent-teams-conversation-mode.md) | 中文

## Problem

Agent Teams 此前以 bundle 层级全局切换：`agent-team-profile` 层对所有对话禁用旧版 `tool-subagent*` 工具，插件页把该层当卡片提供，会话标题栏还挂着一个只负责打开团队页的标签。用户无法在一个对话用普通委派、另一个对话用团队协作；关掉 Team 层会把工具与 UI 从各处一并移除。`team/mode` 事件已存在，但只记录自动的 `composition` 转换：没有写入 `'off'` 的路径，没有读取它来门控工具，`agentTeam` 的 wire 投影也只有 roster 与 tasks 而没有模式。

## Decision

Agent Teams 协作是按对话持久化的开关，入口对齐 DSH：

- `TeamService.setEnabled(caller, enabled)` 仅在模式变化时追加 `team/mode`（`{ mode: 'on' | 'off', source: 'user' }`），flush，并拒绝非 Team Lead 的调用者（`TEAM_LEAD_REQUIRED`）。`isEnabled(agent)` 读取该 Agent 所属 Team 根会话的模式。wire 面为 `@Remote('setEnabled') remoteSetEnabled`。`team/mode` 负载的 `source` 接受 `'composition' | 'user'`。
- `agentTeam` 投影的 wire 视图现在携带 `mode`（视图缓存按 members、tasks、mode 三者键控），浏览器因此能从面板读取的同一投影渲染开关状态。
- `tool-agent-team` 只在根会话 Team 模式为 `on` 时安装 Team 工具、`team:policy` 段与 `team:identity` 上下文，切到 `off` 时卸下、切回 `on` 时重装；经 `session/event` 监听 `team/mode`（`sessionProjections.onEventChanged` 在多个消费者之间会互相覆盖，session 事件总线才是多监听者的标准做法）。必需的 `team:identity` runtime context 明确告知团队协作已启用并列出可用的 Team 工具，因此开启会话开关后会在下一次请求产生对模型可见的 runtime-context 更新；即使 coding preset 顶层工具仍只有 `run_code` 也会发生。模式为 `off` 的对话保留普通 subagent 工具。
- `agent-team-profile` 成为纯增量层：插入 `agent-team`、`tool-agent-team` 与 `ui-agent-team`，不再禁用 `tool-subagent`、`tool-subagent-control`、`tool-subagent-list-agents`、`tool-subagent-fork`。随包的 `tool-agent-team` 配置保留 `interrupt: false`。
- 该层在插件页隐藏（`HIDDEN_BUNDLES`）；`SWITCHED_LAYERS` 为空。`app-boot` 的随包 profile 模板仍列出该层。
- 浏览器入口是 composer 控件：`ui-conversation` 在 `conversation.input.permission` 右侧紧邻暴露会话级 `conversation.input.team` 座位，`ui-agent-team` 在这里注册带图标的紧凑标签与 `Switch`。对已用过模型的对话（`modelSelection.lastUsed !== null`）执行关闭，会先在 `conversation.input.overlay` 中弹出针对该会话的确认框，再写入。已寻址或列出的 subagent 会话不显示控件：开关属于 Lead 对话。

## Alternatives considered

**保留全局 bundle 卡片并新增对话级开关。** 同一模式出现两个控制面，bundle 激活与会话状态可能相矛盾，插件页卡片还会让人以为开关是全局的。需求本身就是取消全局设置，因此隐藏该层，模式成为唯一控制面。

**像 plan-mode 那样在执行期门控 Team 工具。** 执行期拒绝会让工具定义与指引进入每个请求，并让模型去发现拒绝；循环层已经记录会话中途的工具增删（`developer/message`），所以在请求期装卸能如实隐藏已关闭的表面，也与 DSH 一致。

**把开关放在会话标题栏标签里。** 标题栏标签已随侧边栏页面移除；把紧凑控件放在权限 chip 旁，让会话设置紧邻受影响的 composer，而不重建 Team 页签移植移除的头部界面。

**只在客户端保存开关。** 模式要门控模型请求，就必须持久化在 Lead 会话日志里；客户端是投影的读者，不是所有者。

## Consequences

每个对话默认 Team 模式为 `off`（无 `team/mode` 事件；工具保持 subagent 形态），直到人在权限控件旁开启。开启后 Team 工具与指引在下一个请求出现，runtime-context 快照中加入团队启用通知；直接工具声明还会记录 `developer/message` 的新增。关闭会移除它们，但不会停止运行中的 teammate，也不会删除任务。profile 层仍默认加载，因此服务与 UI 存在但没有全局开关。`agentTeam` 投影视图的 JSON 增加了 `mode`。

## Verification

- `pnpm vitest run packages/team/agent-team packages/team/tool-agent-team packages/team/agent-team-profile packages/util/official-bundles`——146 项通过，含模式开关域分支、投影视图的 mode 与缓存，以及 `team/mode` 触发的动态工具装卸。
- `pnpm vitest run packages/client/ui-conversation packages/client/ui-agent-team`——覆盖 composer 的 `conversation.input.team` 座位、图标标签 Switch、确认流程与 agentTeams `setEnabled` 接线。
- `pnpm run typecheck` 无错；`pnpm run gen-typert` 已用 `setEnabled` 重新生成 `lib/typert.remote-client.*`。
