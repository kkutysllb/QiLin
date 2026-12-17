# Agent Note：轨迹图是对话 View 页签

Status: implemented

[English](2026-12-17-trajectory-graph-conversation-view.md) | 中文

## Problem

轨迹图此前放在右侧边栏的引导页里，而会话头部本就带着用户最先阅读的 View 页签条。要看图，需要先展开侧边栏、点击引导页条目、再离开产生这些记录的对话切换面板。投影也止步于记录表的结构事实：请求上报的服务模型、重试进度、它引入的模型可见提示词变更、会话累计 token、助手的首 token 延迟与解码吞吐、工具声明的描述、工具失败的原始原因、压缩检查点替换的条目数——引擎都记录了，但只有记录表画了它们，轨迹图没有。

## Decision

轨迹图是对话 View：`ui-trajectory` 以 id `trajectory`、order 10（紧跟 Chat 之后）注册 `conversation.view` 条目，`ui-conversation` 既有名册规则在开发者工具关闭时隐藏该 id。侧边栏的 `trajectory-graph` 标签类型、它的引导页条目与键控正文座位一并移除；右侧边栏保留 `trajectory` 记录表类型，由轨迹图工具栏的账本控件和 Chat 工具卡片的查看操作按 kind 打开。图正文现在只在一个座位下渲染，因此它的 props 是侧边栏面板座位（记录表正文仍在用）与对话 View 座位的联合，对话独有的 owner share 通过 `in` 收窄读取，而不是手写 face。

焦点导航改走对话 View 请求，不再走侧边栏标签导航参数：发往 `trajectory` 的请求携带工具调用 id，正文选中并显露该记录，然后以 `completeViewRequest` 消费请求。正文按对象引用对同一请求只应用一次，对发往其他视图的请求既不应用也不消费。

每一项丰富都是引擎已记录的事实，经由现有 `TrajectorySnapshot` 读取——不新增会话事件，也不虚构投影：

- 请求节点携带 `providerMetadata`/`requestConfig` 作为服务模型（芯片徽标）、`retry`/`maxRetries`/`retryDelayMs` 作为重试进度、`promptChange.kind` 作为提示词变更文案，以及按 `startSeq` 顺序在 `requests` 上累加的会话累计 token；
- 助手节点在消息不含工具调用时携带模型，并从 `timing` 与已记录输出 token 导出首 token 延迟与解码吞吐，守卫与记录表计时面板一致；
- 工具记录携带 `callSchemas` 的描述与 `error.reason`；压缩检查点携带 `shadowedItemCount`；
- 统计行增加工具数、错误数、墙钟跨度与去重服务模型数；轮次条带携带开始时钟；搜索匹配服务模型。

## Alternatives considered

**保留侧边栏页面并新增对话页签。** 否决。同一记录表的两个活动图会诱使两个座位各自漂移，引导页文案也要双份；「移植」本身就是搬迁，而记录表的侧边栏条目已经证明「每表面一个轨迹页面」是既定形态。

**把工具节点链接到子代理子会话。** 否决。`SubagentCatalogEntry` 记录子会话的 id、创建时间与标签——不含派发它的调用 id——从 Task 工具节点连向子会话的边是在配对日志从未关联的记录。等出现按调用关联的事实再做。

**在图芯片上展示每个请求的选项 JSON（thinking、temperature、maxTokens）。** 否决。记录表检查器已经渲染完整请求状态；在图检查器里复制它只换来宽度，不换来事实。图承载的是芯片之间会变化的事实（模型、重试、提示词变更）。

## Consequences

轨迹页签出现在 Chat 旁边，不再触碰侧边栏，开发者工具仍通过 `ui-conversation` 的名册规则对它设门，而不是新增开关。侧边栏引导页只列上游表面。Chat 的查看操作仍落在记录表；智能体团队页签的移植随后把跨包切换器落地为 `uiConversation.openView`（见[智能体团队对话 View 页签的备注](2026-12-17-agent-team-conversation-view.zh.md)），「在图中查看」入口可以用轨迹 View id 调用它。

## Verification

- `pnpm vitest run packages/client/ui-trajectory`——投影、布局、视图、注册与 bundle 套件，含新增的模型/重试/累计/TTFT/Schema/失败原因/统计用例与焦点请求用例。
- `apps/web/tests/sidebar-right.e2e.ts` 断言引导页只列 `files`、`terminal` 与 `browser`；`apps/web/tests/support.ts` 的 `openTrajectoryTab` 与 `trajectory-image-display.expected.e2e.ts` 的 jsdom 场景改走对话页签加账本控件的路径。
