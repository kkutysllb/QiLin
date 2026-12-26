---
description: "记录 Session 所跟随的已保存工作区环境，并把环境的其余目录列进模型上下文的主机端插件。"
kind: "package-reference"
timestamp: "2026-12-26T00:00:00.000Z"
---

# @qilin-agent/session-environment

[English](README.md) | 中文

## 概述

用本包为每个 Session 记录其跟随的已保存工作区环境，并把环境的其余目录列进模型上下文。环境本身由注册表持有；本插件拥有 Session 侧的记录与模型可见的列表。它新增一个 required-on-read 会话事件和一个提示上下文段，因此通过上下文文本对模型可见，但除环境身份外不存储任何事件。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [进一步探索](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与延期工作](#known-limitations-and-deferred-work)

-----

<a id="use-this-package"></a>
## 使用本包

把本插件挂载到任何运行 agent 且挂载了工作区注册表的组合中。在 turn 的第一步，它判定 Session 跟随哪个环境：记账该 Session 的工作区的默认环境；对 subagent Session，则是其存活创建者跟随的环境。日志尚未命名环境的 Session 会得到一条 `environment/change` 事件，写明该环境的 id；该事件为 required-on-read，因此旧构建会拒绝包含它的日志，除非信封带 `ignorable`。

环境的其余目录（除 Session 自身起始目录外的每个资源）经执行世界文件系统检查后列进一个提示上下文段。缺失、相对、位于 Session 主文件夹内或位于另一个已选目录内的目录不会被列出；列表在每个 turn 开始时刷新，检查每次列表只运行一次。

<a id="understand-the-implementation"></a>
## 理解实现

| 入口 | 职责 |
| --- | --- |
| [`src/index.ts`](src/index.ts) | 插件体：`environment` 投影、turn 起始的记录、列表刷新与提示上下文段 |
| [`src/follow.ts`](src/follow.ts) | 纯查找：从注册表当前记录读出其余目录 |
| [`src/directories.ts`](src/directories.ts) | 纯选择规则：哪些已列目录此刻可用 |

<a id="further-exploration"></a>
## 进一步探索

- 环境本身存于[工作区注册表](../../workspace/workspace/README.zh.md)：`ctx.workspaceRegistry.environments`。
- 该事件的持久化确认见 [2026-12-26-environment-change-event](../../../docs/persistence-changes/2026-12-26-environment-change-event.zh.md)。

<a id="model-experience"></a>
## 模型体验

### 跟随环境的上下文

#### 模型看到什么

一个提示上下文段 `session-environment:other-directories`，当 Session 跟随的环境还有至少一个可用目录时渲染：`Other directories of this session: ["/a", "/b"].`

#### Token 影响

对没有跟随环境或没有可用其余目录的 Session，上下文段为空，因此未 attach 的 Session 保持原有上下文。`environment/change` 事件只命名环境 id，从不进入模型 transcript。

#### KV Cache 影响

段文本只在可用其余目录集合变化时变化，每个 turn 开始时原地刷新，除该段外不会使会话的可复用前缀失效。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

- 本插件把所跟随环境的其余目录列进模型上下文，但尚未把 Session 的 `workspace-write` 沙箱根扩展到这些目录；QiLin 的 sandbox-policy 服务没有按目录注册可写根的能力。在其他目录中工作的 Session 仍需其宿主级读写策略覆盖该目录。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者上下文 — 点击展开</summary>

无。

</details>
