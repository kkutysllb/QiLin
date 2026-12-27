---
description: "内置上下文会话视图：会话上下文活动、归因的 Token 与耗时统计、当前上下文组成，以及逐请求上下文浏览器与时间线。"
kind: "package-reference"
---

# @qilin-agent/client-ui-context

[English](README.md) | 中文

## 概述

`@qilin-agent/client-ui-context` 在会话顶部 View 标签栏的轨迹图之后新增内置「上下文」标签，并在会话面板的「环境」区域提供紧凑的上下文摘要卡。标签页展示带逐请求活动条的 Token 与耗时归因、当前上下文占用、带对比模式的逐请求浏览器、支持粒度与时间范围的时间线、上下文事件、文件活动与 Shell 命令历史。它们都是只读的：不新增 Host 服务、会话事件、网络请求或提示词。带 ≈ 的近似数字是按字符密度估算并归因到上报用量，不是计费明细。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [进一步探索](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与延期工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

web-app 组合包默认以 `ui-context` 行挂载本包，用户无需安装或配置。浏览器半边在 `conversation.view` 注册 id 为 `context`、order 为 `15` 的上下文 View：位于对话（`0`）和轨迹图（`10`）之后、智能体团队 View（`20`）之前。它还在 `conversation.session.panel.section` 注册 id 为 `context`、order 为 `10` 的分栏，排在内置「环境」分栏之后。紧凑卡片汇总当前占用与组成、近期增量柱图，以及工具、命令、技能与子 Agent 计数；摘要、时间线与计数控件会以对应聚焦标识打开上下文 View。两个界面在每个会话中始终可见，并跟随当前语言。

该 View 通过框架 hook 读取已加载的会话快照。上下文统计卡统计轮次、步骤、技能加载、模型回复、注入、压缩、用户消息、文件读取、文件写入、工具调用与 shell 命令名。Token 统计卡把上报的请求用量归入系统提示词、工具定义、用户消息、注入内容、技能注入、工具调用、助手消息、模型思考与模型回复，并显示缓存命中率与逐请求活动条。耗时统计卡把活跃时间归入模型等待、思考、回复、工具参数、工具执行与其他开销，并附带逐请求活动条。当前上下文把最近一次请求的组成锚定到上下文压力投影，并在路由上报时显示窗口容量。上下文浏览器逐次浏览请求，可对比前一步、前一轮、已加载会话全量或仅显示有变化的分类，同时显示估算与实际上报总量并展开七个分组；DNA 模式会展开全部分组。时间线绘制每次请求的输入上下文或其变化，支持步骤、轮次与全部粒度，自适应或全览宽度，时间范围选择、事件标记，以及堆叠柱上的堆叠面积。上下文事件卡按注入、压缩、剪枝与切换模型筛选，显示轮次/步骤标签、Token 变化与时间。文件活动卡按读取、写入、搜索与图片筛选，可按路径过滤，并按次数、行数、最新、路径或文件名排序，显示活动次数、行数变化与最后活动时间。命令执行卡汇总命令数、总耗时、失败与后台启动，提示最慢、失败、重复与后台命令，可按程序筛选、按最新或最早排序，并显示状态、描述、程序标签、命令文本、时间、耗时与输出行数。界面不显示插件信息、推广、费用估算或外部链接。

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节 — 点击展开</summary>

本包注册一个 `conversation.view` 条目、一个 `conversation.session.panel.section` 条目及 `context` 语言字典，全部由 effect 包装，释放时一并移除。组件通过派生的 slot props 接收 `useTrajectory`、`useProjection`、`t` 与 `sessionId`，自身不持有传输订阅。面板卡片注入的 `openContext` 调用 `uiConversation.openView(sessionId, 'context', focus)`，导航后关闭浮层；ContextView 消费该一次性 `viewRequest`，按需把时间线切到增量模式，将目标分栏滚入视野，再确认请求完成。`context-model.ts` 是对 `TrajectorySnapshot` 与 `contextPressure` 的纯折叠；其事件列表消费 `pruneEvents`，即 Trajectory 快照对已落盘 `compaction/prune` 条目的投影。SVG 圆环、横向堆叠条、逐请求活动条及带面积与标记的时间线原语在 `ContextCharts.tsx`；事件、文件活动与命令卡在 `ContextRecords.tsx`。节点半边 `src/index.ts` 是空 Loader 条目。

| 文件 | 职责 |
|---|---|
| [`src/client/index.ts`](src/client/index.ts) | 客户端插件入口：字典、`conversation.view` 注册与会话面板分栏注册 |
| [`src/client/ContextView.tsx`](src/client/ContextView.tsx) | 只读仪表盘分栏、浏览器对比模式、时间线控件、DNA 状态与一次性聚焦处理 |
| [`src/client/ContextRecords.tsx`](src/client/ContextRecords.tsx) | 上下文事件、文件活动与命令执行卡片，含筛选、路径搜索、排序与汇总提示 |
| [`src/client/ContextPanelCard.tsx`](src/client/ContextPanelCard.tsx) | 环境区域紧凑卡片：占用、组成、增量柱图、活动计数、折叠与上下文 View 聚焦链接 |
| [`src/client/context-model.ts`](src/client/context-model.ts) | 纯计数、带逐请求活动的 Token 与耗时归因、浏览器分组、时间线、当前组成、事件、文件活动与命令统计 |
| [`src/client/ContextCharts.tsx`](src/client/ContextCharts.tsx) | 圆环、堆叠条与活动条原语，以及支持粒度、全览与标记的堆叠面积时间线 |
| [`src/client/locales.ts`](src/client/locales.ts) | `context` 命名空间字典（zh 为键集来源，en 对应） |

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

- [`@qilin-agent/client-ui-trajectory`](../ui-trajectory/README.zh.md)——轨迹快照与本仪表盘紧随其后的 View。
- [`@qilin-agent/token-meter`](../../llm/token-meter/README.zh.md)——模型用量、上下文压力与上下文组成投影。
- [`@qilin-agent/client-ui-conversation`](../ui-conversation/README.zh.md)——会话 View 名单、语言席位与标准 Session props。

-----

<a id="model-experience"></a>
## 模型体验

无，因为本仪表盘只为人类读取已加载的会话快照与投影，不贡献任何提示词、面向模型的文本、工具 schema、消息或工具结果，不改变模型行为、会话状态或持久化数据。

#### KV Cache 影响

无；本包从不组装或发送模型请求，也不增加任何模型可见输入。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

这些限制定义当前包约束，不是任务待办。

- **归因为启发式**——输入分类按字符密度估算拆分上报的提示词 Token；耗时按输出 Token 权重拆分生成时间；shell 命令从记录的 bash/pwsh 参数推导，包含已加载窗口内的子调用；文件行数变化来自结果元数据的行级差异；除不携带变化的模型切换外，事件 Token 变化均为估算。格式错误或窗口截断的工具参数会被忽略。
- **仅限已加载窗口**——仪表盘折叠已加载的 Trajectory 快照，窗口之外的更早会话历史不计入。压缩请求没有提示词快照，因此其系统与工具份额不参与归因；剪枝事件仅覆盖已加载窗口内已落盘的 `compaction/prune` 条目，浏览器全量聚合也只合并已加载请求。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者上下文 — 点击展开</summary>

纯模型、组件、格式化与注册测试用 `pnpm exec vitest run packages/client/ui-context/tests`。检查真实 Web UI 前用 `pnpm run build` 重建客户端产物。

</details>
