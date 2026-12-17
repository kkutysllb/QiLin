# Agent Note：智能体团队是对话 View 页签，View 切换成为服务能力

Status: implemented

[English](2026-12-17-agent-team-conversation-view.md) | 中文

## Problem

智能体团队面板此前放在右侧边栏引导页之后，由头部标签开关、任务行控件按标签 kind 打开——一个表面三个座位。主窗口页签条本就承载会话的 View，轨迹图也刚迁入（见[轨迹图对话 View 页签的备注](2026-12-17-trajectory-graph-conversation-view.zh.md)）。把 Team 页签迁走后，两个打开入口将指向一个不复存在的座位，而跨包没有任何通道能切换会话 View：选择 store 由框架按挂载实例绑定，只有 ui-conversation 自己的 shell 能写它。

## Decision

`ui-agent-team` 把 Team 页注册为 `agent-team` 对话 View，order 20——紧跟轨迹图之后——页面 store 与写入面沿用侧边栏正文原有的那套。侧边栏标签类型、它的引导页条目、键控正文与标题座位、头部的开关标签一并移除；会话面板保留 shared-tasks 活动，其行控件改为切换 View 而不是打开侧边栏页。

View 切换成为 ui-conversation（View 选择的所有者）的服务能力：`uiConversation.openView(sessionId, view)` 及其背后的委托/排队对。shell 自己的注册安装携带框架绑定 store actions 的委托；请求点名已挂载会话时立即生效，否则排队，由被点名会话的 shell 挂载时先于持久偏好消费。名册（含开发者工具对轨迹 View 的隐藏）在 shell 委托内解析，服务调用方无法绕过名册。写入面、store 工厂与 TeamBody props 原样迁到对话 View 座位。

## Alternatives considered

**保留头部标签并指向页签条。** 该标签在页签条上方一行重复了页签条自带的切换能力；移植后它既没有可开关的座位，也没有 `aria-selected` 覆盖不了的状态需要反映。

**把会话 store 句柄暴露到服务上。** store 句柄在框架缓存之外按 scope 生成实例；用新实例写入会落在已挂载 shell 的 store 旁边而不是里面。委托改为携带框架绑定的 actions，未挂载场景由排队覆盖。

**行控件继续打开侧边栏页。** 侧边栏页面将只为一个行控件而存活，把一个表面拆在两个座位上——正是轨迹图移植消除的形态。

## Consequences

智能体团队页签与「对话」「轨迹图」并列，不再触碰侧边栏，实验性 profile 的门控照旧。`uiConversation.openView` 现在是跨包切换会话 View 的唯一途径；Chat 工具卡片的「在图中查看」可以用轨迹 View id 调用它，取代轨迹图备注中的预测。队列按会话 last-wins、挂载即清空，一连串请求只留一次待切换。

## Verification

- `pnpm vitest run packages/client/ui-agent-team packages/client/ui-conversation`——799 项测试，含 `agent-team` 对话 View 注册（order 20、标签取自词典）、行控件的 `openView` 调用，以及服务的即时/排队/未知会话三分支。
- 两个包 `npx tsc --build --force` 均无错误。
