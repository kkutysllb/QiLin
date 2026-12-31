---
description: "qilin Web 客户端的侧边栏外壳插件：品牌行、New Session 操作、折叠控件、可感知滚动的区域席位与底部固定的页脚席位。"
kind: "package-reference"
---

# @qilin-agent/client-ui-sidebar

[English](README.md) | 中文

## 概述

qilin Web 客户端的侧边栏让用户识别当前构建、启动新会话、将导航折叠为 56px 轨道、浏览 Workspace 与 Session，以及打开 Settings。它把页脚固定在底部，并在隐藏空闲滚动条时避免浏览器行发生位移。New Session 优先使用显式选择的 Workspace，其次使用当前 Session 所属的 Workspace，再其次使用最近活跃的 Workspace；如果都不存在，则打开空白的 New Session 页面。部署可以替换品牌标记或名称，同时保留导航控件和轨道几何。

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

侧边栏是导航外壳：用户看到品牌、启动新会话、折叠轨道并到达 Settings。功能插件填充它的席位——ui-workspace 填充 `sidebar.workspaces`，ui-account 填充 `sidebar.footer.action`，ui-settings 以设置面板填充 `sidebar.settings`。

### 品牌与 New Session

展开的品牌行把 `sidebar.brand.mark` 与 `sidebar.brand.name` 渲染为两个独立的 single slot；收起轨道则渲染同一个 mark slot。没有占位者时，外壳使用麒麟印章和本地化的本地构建标签。完整构建把版本胶囊锚定在文字标的右上角；胶囊显示 `version`，并以 `version[-commit][-dirty]` 作为提示文字，该串由 `QILIN_CLIENT_VERSION`、可选的 7 位 `QILIN_CLIENT_COMMIT_HASH` 与 `QILIN_CLIENT_GIT_DIRTY=true` 组装；缺少版本元数据时不显示胶囊。New Session 优先使用作用域操作明确指定的 Workspace，否则使用当前 Session 所属 Workspace，再否则使用最近活跃 Workspace；一个 Workspace 都没有时则清空选择，进入空白 New Session 页面。

### 全局面板入口

插件在 root 作用域的 `sidebar.panellist` list 中注册图标组件，提供 `id`、可选 `order`，以及字符串或随语言变化的 `label`。同一分区的行会归并到该分区首次出现的位置，共用一个表头；未声明分区的行归入「扩展」。同一个 id 寻址布局中 root 作用域 `main` keyed slot 的组件；选择不存在的主面板条目会抛错，并保留当前选中态；当该 id 命中一个已生效的 settings.section 分区时，该行通过设置外壳的打开通道直接展开对应设置页，主内容列保持不变。标签提供普通可见文字、无障碍名称和折叠提示。展开的导航行间距为 2px。每一行通过 `usePanelInfo` 读取自己的选中态；DOM 焦点移到搜索框或目录选择器时，显示的面板及其列表项选中态不变。没有面板注册项时，列表及其间距均不渲染。默认组合不注册示例面板。

插件还可以在 root 作用域的 `sidebar.panellist.trailing` list 中用同一个 `id` 注册非交互的行尾内容，例如计数。它收到 `wide` 与 `active`。展开的行把它排在标题之后，没有内容的行保留完整标题宽度；指针悬停时，它停在行尾，占据取消固定操作的位置，并在这行被悬停或持有键盘焦点时让位于该操作，就像会话行的时间让位于行操作那样；在取消固定操作始终显示的触屏设备上，它保留在该操作之前。收起轨道把行尾内容显示在图标右上角。它渲染在行按钮内部，因此不能包含交互元素；其文字会成为按钮的无障碍描述，装饰性部分必须 `aria-hidden`。

当 root 作用域的 `sidebar.panellist.actions` list 存在注册项时，导航地标内的面板行之后会出现一个同样式样的**更多**按钮；收起轨道把它的标签作为提示显示。点击打开菜单，菜单行来自该 list 的注册项。每个注册项收到 `entries`（按注册顺序的可自定义面板，含 `id`、`label`、`pinned`、`active`；Plugins 永不列出）、`onOpen(id)`（选中该面板）、`onPinnedChange(id, pinned)` 与 `onDismiss()`（关闭菜单）。侧边栏只在内存中保存一份未固定面板 id 列表，所有 Session 共用；Plugins 始终显示。展开的列表行在悬停或键盘聚焦时，尾端会出现一个取消固定控件；它只在「更多」菜单存在时出现，收起轨道没有该控件。取消固定只隐藏该行：主面板、其注册与当前选中态都不变，该行移入「更多」菜单；菜单按注册顺序列出未固定面板，在其中重新固定会把该行放回注册顺序中的原位置，而不是列表末尾。未注册的面板 id 会留在内存列表中，直到插件重新加载。

### 折叠行为

实时收起时，展开内容在当前宽度淡出，上方控件共用一次淡入并左移进入 56px 轨道，由布局的栏滑动结束整段动画。页面初始即为收起状态时会静态渲染轨道；减少动态效果模式会禁用两段过渡。固定在底部的页脚席位只共用淡入时序，不发生横向位移。窄窗口中该列呈现为抽屉：内容保持挂载，整列成为模态对话框，Escape 或遮罩可将其关闭；抽屉持有的焦点交还给页眉的 `[data-sidebar-opener]` 控件，而收起为 56px 轨道时交还给轨道自身的切换按钮。

侧栏收起时，顶部展开按钮承载可选、不可交互的 `sidebar.toggle.badge` slot。占用方提供状态和提示内容，不增加操作，也不改变按钮的导航行为。

实时收起时，展开内容在当前宽度淡出，上方控件共用同一段透明度渐变，并向左平移进入 56px 轨道，由布局的栏滑动结束整段动画。页面初始即为收起状态时会静态渲染轨道；减少动态效果模式会禁用两段过渡。固定在底部的 `sidebar.settings` 控件共用相同的透明度渐变时序，但不发生横向位移。

在 Windows Electron 中，`html[data-windows-titlebar]` 将两种状态下的侧栏开关固定在顶栏左上角，仅在展开态与新建会话按钮左边缘对齐。展开态品牌位于顶栏下方、新建会话按钮上方，按钮上方额外留出 8px。收起后，品牌和侧栏内容隐藏，新建会话按钮排在侧栏开关与 Desktop 菜单之间。框架在文档根元素上标记收起态。只有 Desktop 菜单宿主会收到 `--qilin-windows-menu-start: 84px` 以避开新建会话按钮；展开态下 preload 默认使用 48px。顶栏图标按钮采用紧凑控件圆角的 28px 控件，图标为居中 16px，并从窗口拖拽区域中排除。

### macOS 桌面

在 `html[data-platform='darwin']`（仅由桌面载体的 preload 设置）下，展开的侧边栏列顶部有一条 52px 的顶部条：避开 hiddenInset 红绿灯并承载收起按钮；顶部条给自身打上 `data-window-drag`，于是它自己的盒子就是窗口拖拽区（唯一的 darwin drag 规则由 ui-web base.css 声明，收起按钮经其交互规则排除在外），其下方的品牌按钮保留 New Session 快捷入口；收起时整列隐藏而非保留轨道。本包向会话头部的 `conversation.session.header.leading` 座注册 `HeaderLeadingControls`——打开侧边栏与 New Session 两个控件，纯由 CSS 依据 AppFrame 发布的 `data-sidebar-collapsed` 属性仅在列隐藏时显示。设计依据（历史记录）见 [macOS 隐藏标题栏 Agent Note](../../../.agents/notes/archived/feature/2026-09-13-macos-hidden-titlebar-vibrancy.md)。

### 滚动条

栏内的滚动条是一种指针可供性：只要指针不在栏内，外壳就把滚动条间接层重新绑定为 `transparent`；指针离开后滑块再保留 2 秒，因此没人指向的列表不会带着滚动条。避免行位移的空间预留属于滚动区域本身（ui-workspace），所以显示滑块不会引起重排。

### 点击分析

在桌面端，官方导航控件在执行动作前上报 `sidebar_menu_click`，携带 `menu_name` 与 `position`。没有分析服务时，控件只做导航。通过其他方式选中面板不上报，侧边栏也不上报曝光事件。

- 展开的品牌与 New Session 按钮上报 `menu_name=new_session` 与 `position=sidebar`。Windows 标题栏承载收起态 New Session 时，该按钮上报 `position=titlebar`；macOS 红绿灯旁的 New Session 控件同样上报 `position=titlebar`。
- **插件**与**自动化任务**行上报 `menu_name=plugin` 与 `menu_name=cron`，位置为 `sidebar`。其他面板行不上报。
- 每次点击**更多**按钮（无论打开还是关闭菜单）上报 `menu_name=more` 与 `position=sidebar`。
- 第三方「更多」菜单行若为插件或自动化任务调用 `onOpen(id)`，上报 `menu_name=plugin` 或 `menu_name=cron`，位置为 `sidebar_more`。上报发生在注册检查之前，因此已注销面板的请求仍会计数，尽管不会有任何选中。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节——点击展开</summary>

外壳是纯组合：`SidebarRootComponentProps` 组合布局 owner share、全局 `useSessions` 与 `useWorkspaces` 钩子、已声明的品牌、`sidebar.workspaces` 与 `sidebar.settings` 子 slot，以及注入的导航回调。侧边栏声明 `sidebar.panel.trailing` Component Factory，由它拥有 `sidebar.panellist.trailing` list；面板行通过它渲染该面板的行尾内容。面板元数据由列表注册和语言变化派生；选中态属于布局存储；只有命中已生效 settings.section 分区的行改为打开设置外壳。注入的 `trackEntryClick(attributes)` 转发到 `ctx.get('productAnalytics')?.track('sidebar_menu_click', attributes)`，而 `selectPanel` 只负责选中，因此每个控件各自提供入口与位置。

展开态导航的左右外距为 8px，每一行在两侧各内缩 3px 绘制底色，行内图形与标签间隔 6px；新会话底部外边距 10px，内容左右各留 4px。logo 行无底部外边距，内容从侧栏左边缘向内 16px 开始（栏内边距 8px 加行内边距 8px），标记与名称间隔 5px；仅 macOS 非全屏、侧栏展开时顶部开关向右偏移 4px。所有悬停反馈都包在 `@media (hover: hover)` 内，因此触摸或手写笔在任何一次点击后都不会留下粘滞底色；折叠态尺寸独立于以上全部取值。

### Slot 纪律

声明感知的 `slots.inject()` 让替换包无论先于还是后于侧边栏激活都能生效。页脚把 `sidebar.footer.action` 列表堆叠在 `sidebar.settings` 占位者之上，侧边栏向两者共享其栏状态（`wide`）。`/client` 导出接口只包含插件主体（`apply`/`inject`）及约定类型；SidebarRoot、行组件与树派生仍由 slot 注册封装在包内。

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

以下页面覆盖填充外壳席位的各个界面与组合模型。

- [ui-workspace](../ui-workspace/README.zh.md)——渲染到 `sidebar.workspaces` 的 Workspace 与 Session 浏览器。
- [ui-account](../ui-account/README.zh.md)——渲染到 `sidebar.footer.action` 的头像菜单，其中包含 Settings 入口。
- [ui-settings](../ui-settings/README.zh.md)——`sidebar.settings` 面板占位者背后的设置领域底座。
- [ui-layout](../ui-layout/README.zh.md)——折叠所使用轨道与栏状态的布局 owner。
- [ui-theme](../ui-theme/README.zh.md)——外壳所重新绑定的滚动条 token 间接层。
- [slot 系统标准](../../../.agents/notes/implemented/architecture/2026-07-22-slot-type-chain-implementation.zh.md)——席位背后的组合模型。

-----

<a id="model-experience"></a>
## 模型体验

无。该包是浏览器端 UI 插件层，不注册任何面向模型的内容。

#### KV Cache 影响

无；该包既不组装也不发送提供方请求。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>


这些限制定义外壳拥有什么、其占位方拥有什么；它们是当前包约束。

- **Session 状态点渲染由 ui-workspace 持有**：本外壳没有可用的 done/error 通知数据源。
- **Workspace 浏览行为由组合持有**：分组、排序、搜索与行状态都属于 ui-workspace，不属于此外壳。
- **「New task completed」未读标记是本地查看状态**：完成时间 > 上次查看时间这一事实永远不会到达宿主。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者的工作上下文——点击展开</summary>

无。

</details>
