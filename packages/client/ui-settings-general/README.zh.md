---
description: "qilin Web 客户端的设置外壳、无特定功能归属文案与持久化产品引导命名空间：「通用」分区、面板界面框架与引导账本投影。"
kind: "package-reference"
---

# @qilin-agent/client-ui-settings-general

[English](README.md) | 中文

## 概述

使用本包可为 qilin Web 客户端提供设置页、连接恢复控件、由功能包贡献的导航，以及依次进行的首次运行引导。用户从侧边栏页脚的头像菜单打开面板、立即重试失败的连接，并在宿主为回环浏览器提供本地配置文件时访问该文件。各功能包提供自己的设置行、分区和引导步骤；本包提供共享的界面展示、代码工作工具开关和当前版本行，但不添加引导文案。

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

用户从侧边栏页脚的头像菜单进入外壳，其中的 Settings 行调用 `ctx.settingsShell.open()`；功能插件通过本外壳所投影的 slot 账本贡献自己的页面与引导步骤。外壳自身不渲染任何 Settings 控件。面板关闭期间，侧边栏页脚中浅黄色的**连接异常**操作表示浏览器离线暂停；自动恢复期间显示**自动重连中**，其后一至三个点每 500ms 前进一次。鼠标悬浮或键盘聚焦任一黄色状态时，只有文案变为**立即重连**，背景保持不变；按压反馈留在黄色色阶内，选中后立即从 retry 1 开始。恢复后该区域变为浅绿色的**连接成功**，驻留 2 秒再消失。所有可见状态的文字都左对齐，且图标、文字起点、高度和宽度保持固定。首次启动与未曾中断的健康连接保持静默。外壳渲染设置页、由 `settings.section` 条目构建的导航，以及每次只挂载一个的引导步骤。

<details>
<details>
### 面板外观与「关于」

设置外壳渲染为铺满窗口的页面：分区导航是带底色的 240px 轨道，顶端承载返回工作区控件、右缘可拖拽调整宽度，各分区渲染在滚动的内容列中并限宽 960px，「通用」页把 `settings.general.item` 的行归入两列卡片（权限、外观、交互、关于，未知 id 落入额外的「其他」卡片）。桌面壳自绘标题栏时，页面整体下移到壳公布的顶栏高度之下，标题栏左侧槽位改由品牌印章占位，轨道顶端不会贴住窗口菜单。面板通过遮罩、Escape 键与轨道顶端的返回控件关闭。导航按 ledger 顺序列出每个 `settings.section` 条目，最后是外壳自有的**关于 QiLin**行；该页面使用包含「麒」和「麟」两个汉字的麒麟标识介绍当前项目。`settings.about.mark` 席位允许当前 QiLin 品牌提供方渲染矢量印章；本地化的「麒麟」文字是明确的回退内容。

### 「通用」分区

代码工作工具开关控制 [ui-settings](../ui-settings/README.zh.md#use-this-package) 存储在 `ui-settings` 命名空间下的共享开发者工具偏好。它立即跟随已接受的变更，在写入完成前禁用重复输入，写入失败时显示本地化的重试提示。当前发布版本显示在分区底部，使用构建注入的 `QILIN_CLIENT_VERSION` 元数据和当前语言；缺少版本元数据的局部构建不显示该行。

「通用」分区承载内置的代码工作工具行与当前版本行，以及由功能包注册进 `settings.general.item` 的行。每个注册方拥有自己的行文案与行为。例如「外观」行位于 ui-theme。

### 引导步骤

引导账本按升序投影，每次只挂载一个步骤。注册方持有持久化完成状态、能力就绪状态、文案、变更操作与可见包装，因此独立注册的流程无法堆叠，外壳也不会成为第二个配置事实来源。可见步骤自行持有弹窗框架与应用根节点 `inert` 生命周期。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节——点击展开</summary>

外壳拥有界面框架与投影；每段内容与文案都属于某个注册方。

### 账本投影

导航是 `settings.section` 账本的投影；导航 label 可以是跟随语言的 thunk，经 `resolveSlotLabel` 解析，并在分区账本更新或 locale revision 变化时重新渲染（`ctx.get('locale')` 可选读取，无硬 locale 依赖）。每行在装饰性的 span 内安放与其 id 匹配的 `settings.section.icon` 贡献；没有贡献时，已知内置分区保留各自的图标，其他 id 使用设置齿轮。引导账本按升序投影；当前注册方会收到该条目的 id、`complete()` 与 `openSection(id)` 回调，完成或跳过当前步骤后，所有权转交给下一项。外壳安装契约声明的 `settings.section.view` Component Factory（`SettingsSectionView`），因此每个展示设置页的面——本面板与插件页的设置区域——都经同一个共享 Factory 渲染所选 `settings.section` 条目的页面主体。

### 连接恢复

外壳是明确的恢复功能消费方，因此直接注入 Connection，而不把生命周期控制放进 `ctx.remote`。它的私有 hooks compartment 绑定 `ctx.connection.state`，组件只接收选出的状态与调用 `ctx.connection.reconnect()` 的注入回调。`ConnectionIndicator` 拥有内联展示并从 `settings` locale namespace 接收全部可见与无障碍文案；2 秒恢复状态计时器归外壳所有。

### 宿主端

宿主端是一个惰性的 Loader 条目：外壳的产品事实与策略完全位于浏览器半边。

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

以下页面覆盖设置界面家族与组合模型。

- [ui-settings](../ui-settings/README.zh.md)——本外壳所依赖 slot 类型与 scope 服务所在的领域底座。
- [ui-sidebar](../ui-sidebar/README.zh.md)——承载 `sidebar.settings` 席位的侧边栏外壳。
- [ui-settings-models](../ui-settings-models/README.zh.md)——贡献 DeepSeek 引导步骤的功能包。
- [settings](../../settings/README.zh.md)——持久化用户设置 seam 及其文件提供方。
- [slot 系统标准](../../../.agents/notes/implemented/architecture/2026-07-22-slot-type-chain-implementation.zh.md)——账本背后的组合模型。

-----

<a id="model-experience"></a>
## 模型体验

无。该包是浏览器端 UI 插件层，不注册任何面向模型的内容。

#### KV Cache 影响

无；该包既不组装也不发送提供方请求。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>


这些限制说明外壳自身提供什么、功能包必须提供什么；它们是当前包约束。

- **额外的通用设置行需要相应功能插件**：外壳提供代码工作工具与当前版本；功能插件提供其他偏好。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者的工作上下文——点击展开</summary>

无。

</details>
