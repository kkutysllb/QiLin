---
description: "qilin Web 客户端的共享 Workspace 浏览器与选择器插件：分组或扁平的会话行、添加、编辑、重排序、搜索、fork、归档，以及目录流选取 slot。"
kind: "package-reference"
---

# @qilin-agent/client-ui-workspace

[English](README.md) | 中文

## 概述

本包让用户浏览分组或扁平的 Session 列表、为新 Session 选择 Workspace，并通过添加、编辑、重排序、置顶、搜索、fork、归档和删除 Workspace 来管理 Workspace 与 Session。待处理交互显示为警告点，活动定时任务显示为闹钟标识，subagent 来源的 Session 则保持隐藏。规范化后仍有差异的文件夹路径会保留为独立 Workspace。添加 Workspace 需要已组合的目录选择器；没有时添加动作不可用。新建任务页携带运行模式标签：每个标签记住自己的 preset 并提供其他 preset，包括 coding preset。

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

用侧边栏浏览 Workspace 及其 Session、重排它们并新建会话；在 Session Intent 主视觉区用选择器为新会话选择 Workspace。打开的 Workspace 默认显示五条非空白 Session，并在首条提示词落地前把当前选中的空白**新会话**作为一条临时额外行。**展开其余**会显示隐藏条目；关闭再打开 Workspace 会恢复该折叠投影。

### 重排序与视图选项

**最近更新**在分组和单列表视图中都按普通 Session 的最近一次用户提示词或 steering（中途引导）时间降序排列。**手动排序**会冻结当前显示顺序，并在活动变化时保持已有位置；新发现的普通 Session 追加到末尾，多条同时到达时按最近更新时间降序排列。返回最近更新会丢弃所有手动位置；再次进入手动排序时，则冻结当时的最近更新顺序。浏览器默认采用最近更新，并在重新加载后记住所选模式。拖拽普通 Session 会在浏览器本地应用移动并选中手动排序。当前选中的空白**新会话**始终固定在首位且无法拖拽；首条提示词落地后，它成为可拖拽的普通行，在手动排序中保留首位，在最近更新中按当前时间戳排列。折叠分组的拖拽边界按渲染行确定，并把来源行放在中间隐藏行之前，因此拖拽不会隐藏来源行。真实 Workspace、Ungrouped 与单列表的 Session 显示顺序都保留在浏览器本地；Workspace 分组的拖拽顺序仍由 Host 持久化。在单列表中，属于已置顶 Workspace 的 Session 会作为一个整体排在前面，但不会获得 Session 级置顶标记，也不会改变已保存顺序。

### 会话折叠

每个 Workspace 按分组水印显示其 Session 的连续前缀。基准为 5 个非空行，且当前选中的空白行始终显示。水印会升到足以覆盖前 50 行内每个运行中、等待中、有未读完成或当前选中的 Session，以及任意行上的搜索定位目标；水印不会自行回落。**展开其余**每次抬升一个基准步长，剩余行数不足一个步长时直接全部展开；**收起**或折叠该分组（含任一祖先）会重置水印。折叠祖先下的分组在隐藏期间不抬升水印。

### 工作区层级

选择**添加工作区**并选取目录，即可注册工作区并打开 Session。**视图选项 → 分组方式**默认为**按工作区**，将工作区作为同级分组显示：置顶的 Workspace 在前（最近置顶的优先），随后是位于 Git 工作树内的未置顶 Workspace、其余 Workspace，最后是未分组的 Session。除非用户手动折叠，已置顶的 Workspace 会连同其 Session 默认展开；置顶区块与未置顶 Workspace 之间有一条分界线。未分组区没有背后的 Workspace，因此该行不提供「新建会话」控件。每个项目行在图标前用徽章标出自己的类型——仓库为**编码**，普通目录为**普通**——并相应显示分支图标或文件夹图标。仓库始终排在前面，不同 Host 列出的顺序如何；同类项目内部沿用 Host 自己的项目顺序，因此拖动项目只会在同类项目之间重排。首页保留全部已置顶 Workspace，再用最近使用的未置顶 Workspace 补足到 10 个——活跃度取该 Workspace 内最新的 Session 更新时间，没有 Session 时取 Workspace 自身的最后修改时间——其余折叠在**更多 {n} 个工作区**之下；该展开/收起状态在浏览器中记住。选择**按工作区树**后，每个 Workspace 会位于最近的已注册祖先之下，之后添加的 Workspace 也会自动归入。每个 Workspace 保留自己的 Session 和行操作，子 Workspace 显示在父级自己的 Session 之前。祖先默认展开，已有的折叠偏好除外。保存的折叠状态也会隐藏当前 Session；如果后代 Workspace 包含当前 Session，祖先文件夹图标仍保持高亮。各层级的高亮和点击区域保持整行同宽，仅内容缩进。拖拽 Workspace 仅重排同级项目；落在后代行上时，由最近的兼容祖先接收，因此无需先折叠父级就能将其他工作区拖到其后。选择搜索结果会展开全部祖先。分组方式和展开状态保存在当前浏览器中；切换模式会保留各 Workspace 的展开偏好，单列表视图保持平铺。

层级仅使用已注册的规范路径，不扫描项目，也不解析符号链接别名。嵌套不会改变 Session 的工作目录、日志或 Workspace 归属。删除父 Workspace 后，子 Workspace 仍保持注册，并归入下一个已注册祖先；没有祖先时显示在根层级。

### 搜索

折叠搜索是视图和添加操作旁的一枚区头按钮：激活后输入框会扩展并占据区头。**视图选项**菜单携带归档筛选（**隐藏已归档** / **显示已归档** / **仅看已归档**）；该选择与其他视图偏好一同持久化，并同时驱动列表与搜索——搜索结果按对应的 `archived` 选项返回，仅看已归档的空列表会提供回到默认视图的入口。

非空白查询会以单一扁平结果列表替代任一浏览模式——不区分大小写的标题和 Workspace 子串匹配项会立即显示，查询词就地标注；经 250 ms 防抖的 `session/searchStream` 请求则会随 Host 索引的扫描进度加入经过排序的内容命中，每条摘要片段就地标注其匹配区间。每次新查询或筛选变更都会中止前一条流。`done` 帧报告 `complete: false` 时保留此前各页，骨架尾部持续呼吸，并按配置的重试停顿（退避至 `searchRetryMaxMs`）自动重试直至索引就绪；流失败时当前命中仍会显示并给出失败提示；`done` 帧报告无可用搜索索引时显示仅元数据的提示。当 Host 报告命中数超出当前窗口时，**展开更多结果**控件请求下一个更大的窗口（`expanded`，以已交付的 id 作为 `seen`，并带 `continuation`）；合并窗口的上限是 Host 的 `searchExpandedLimit`。已归档的结果行以灰色显示并带恢复控件，按查看者的 `workspace/unarchiveSession` 权限就地取消归档。选择结果会清空并收起搜索、打开 Session，并在当前浏览模式中将其行滚动到可见区域；分组浏览还会按需展开所属 Workspace 和完整 Session 列表。在展开的侧边栏中，打开或收起搜索会以 180 ms 动画一并改变区头的尾部内缩、行内内边距和间距，开启减少动态效果时则立即落位。

### 管理会话

Session 行内的 Rename 操作打开一个以该行显示标题预填的对话框；确认未修改的标题是有意允许的——这正是把当前自动标题钉住、不再被重新生成覆盖的手势。Rename 使用临时 `workspaceOperation` reference，fork 标题设置则由 Session Controller 使用临时 `controllerOperation` reference；两者都等待该 reference 的首次历史打开。Archive 不经确认对话框直接提交（行菜单与悬停按钮都可触发），归档集合回声落地后，该行从所有分组视图中消失。Fork 在源会话最后一个已完成轮次处 fork，在客户端递增继承的持久化标题后再打开子会话。Workspace 行内的 Delete 操作会打开确认框，说明保留边界；成功后该分组被移除，其 Session 则留在 Ungrouped 下。Workspace 行菜单以「编辑工作区」开头——编辑工作区对话框持有该 Workspace 的名称与其已保存环境的目录列表：可添加目录、移除目录、把某一目录设为主目录（至少保留一个），宿主报告缺失或不是目录的目录会以「不可用」标记替代其路径；保存会写入变更的名称与目录列表，被 Host 拒绝的保存会让对话框保持打开并说明原因。Workspace 行菜单接着提供「置顶工作区」或「取消置顶工作区」，最多可置顶五个工作区；第六个会被 Host 拒绝并显示提示。菜单还提供「归档所有会话」，依次归档该工作区中所有未归档成员；全部成员都已归档时该项禁用。Session 行菜单依次提供置顶/取消置顶、重命名、标为已读/未读（仅未归档 Session，通过 Host 阅读记录）、分叉会话、复制 Session ID 以及归档/取消归档；同一组操作也贡献给共享右键菜单。

Session 行的**复制 Session ID**操作关闭菜单并直接复制完整 ID 到剪贴板，不 retain 会话、不加载历史、也不调用 Host；它位于归档/取消归档之前。复制成功经提示槽反馈；失败时可从菜单重试。会话页头也提供 More 菜单，包含同一「复制 Session ID」操作。

Session 菜单里位于归档之后的最后一项是「删除」，显示为错误色，并且仅在 Host 的 Session 存储支持删除且访问权限允许 `workspace/deleteSession` 时出现；subagent 与侧聊 Session 没有行，因此这一项只删除普通 Session；其他插件的菜单通过 `uiWorkspace.requestSessionDelete` 触发同一确认框与提示，侧聊插件即以此处理侧聊会话。确认框对普通会话询问「删除此会话？」，来源为 `side` 的 Session 则询问「删除此侧聊会话？」，并说明它来自的主对话不受影响；按下删除后确认框立即关闭。确认删除后，本窗口会从列表、搜索与最近视图中隐藏该 Session，并把显示它的主视图移到其所属 Workspace 的新建会话页；删除完成后，它的 subagent 与侧聊会话也会被隐藏，其他窗口会随 Host 移除这些 Session 而丢弃它们。在主视图中归档或删除 Session，或发现 Host 不再存储它时，会打开列出它的 Workspace 的新建会话页；没有任何 Workspace 列出它时，主视图保持空白。删除成功，或该 Session 已在别处被删除时，会显示「已删除」且不提供撤销；如果该 Session 仍在使用中，或因其他原因删除失败，提示会说明原因，该 Session 会在所有窗口中重新出现。

提示按类型键控：browser 只发布一条 `{ kind, seq }` 提示，`shell.overlay` 条目按类型把它派发到 keyed `workspace.toast` 槽，每种内置类型各自注册本地化显示数据。包内同一个 Factory 经共享 Toast primitive 渲染所有提示，因此新增一种提示只需注册其显示数据。

工作区置顶同样是 Host 持久化状态：已置顶的 Workspace 排在项目列表最前，连同其 Session 默认展开并显示图钉标记（点击图钉即可取消置顶），最多置顶五个，置顶区块与未置顶 Workspace 之间有分界线，取消置顶会清除置顶时间戳。会话置顶是注册表全局事实，而非浏览器的本地排序：行菜单与悬停按钮切换它，被置顶的行领在其分组与单列列表之前，并在尾随格绘制标记；Host 调用会把该 Session 提到每个拥有它的已保存手动排序之前。取消置顶不改动这些已保存位置。已归档的 Session 不可置顶，归档会在同一次持久化写入中丢弃它的置顶。

标题宽于所在行时，静止状态以省略号裁切。把指针停在行上，标题会以恒定速度跑马灯滚动到远端——例如 fork 递增后的标题——并在揭示时不显示省略号；滚动期间两端裁切边各以 12 px 渐隐，指针离开后标题一步回到开头。溢出不超过 8 px 时标题保持不动；开启减少动态效果时直接跳到远端而不滚动。

### 待处理交互

Session 行渲染运行时的实时 `pendingInteraction` 分类：审批显示**等待审批**，计划审阅显示**计划待审**，普通问题显示**等待回答**。每个待处理交互都使用一枚琥珀色警告点，优先级高于运行指示器。

### 活动 Schedule 标识

分组与平铺 Session 行以及搜索结果会在 `SessionSummary.projectionValues.schedule` 为非空数组时显示一枚轮廓闹钟。标识位于标题之后；普通行的更新时间仍位于标识之后，搜索结果则没有更新时间。它不是按钮，没有独立 pointer 行为或 Tab stop，点击所在区域仍会打开整行。本地化 tooltip 与文本相同的读屏标签均为**有活动定时任务**。

对于 cold Session，该值有意采用尽力而为语义。身份匹配且可用的 projection-cache 行可以在不打开 Session 的情况下预热闹钟；cache 缺失或陈旧可能造成短暂漏显或残留。标识只表示当前列表值包含尚未 dispatch 或 delete 的 Schedule 记录，不表示 Schedule 运行时当前 live 或能够唤醒该 Session。

-----

`ctx.uiWorkspace.openSession(target)` 会同步替换其拥有的 `mainView` reference，并让主区域返回 Conversation，而不等待 `reference.ready`，因此历史加载会显示在已经选中的 Session 视图内。目标可以是已知 Session id，也可以是持久的直接父子 subagent 地址；显式地址不要求预先加载 parent catalog。`openWorkspace(id, beforeOpen?)` 和 `forkSession(id)` 仅在请求未被后续导航替代时打开结果；新会话使用 `openWorkspace`。可选的同步准备回调在目标被 retain 后执行，并且仅对仍有效的 Workspace 请求执行，因此过期请求不会搬移 composer 草稿。后续导航或 owner 释放会阻止晚到的 UI 提交，但不取消底层 Session 创建。归档主 Session 会释放其 reference 并清除主选择。选择失败时保留当前全局面板。Session 行读取 `usePanelInfo`，在全局面板活跃时不显示 Session 选中样式；仅把焦点移到搜索框或目录选择器不会离开该面板。

离开主视图时，导航通过 `recentViews` reference 保留该 Session 已加载的历史窗口（默认上限 10；空白、已归档、已移除、运行中、等待交互与未读完成 Session 不计入淘汰）。切回最近访问的 Session 时会复用常驻的 Session 作用域与已加载事件窗口，而不是重新从磁盘打开，因此对话无需点击「加载更早」即可直接恢复显示；置顶 Session 在非置顶 Session 之后才被淘汰，被淘汰的 Session 只有在主视图再次离开它之后才会重新进入。

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节——点击展开</summary>

本包是一条组合：两个目标 slot 都由其他插件声明，因此 `apply` 使用 `slots.inject()` 在各自的声明生命周期内完成注册，并在目标 slot 的声明恢复后重新注册。

### 目录流子 slot

每个注册各自声明一个**目录流子 slot**（`single` kind：`conversation.hero.workspace.directoryFlow`／`sidebar.workspaces.directoryFlow`），由组合的选择器包 client half 填入其选取交互——`-native` 后端的无渲染 OS 选择器驱动，`-browse` 组合下则是应用内浏览对话框。平铺显示的**添加工作区…** 操作仅在当前界面的 slot 被占用时渲染；slot 为空意味着该组合没有目录选择能力。本包持有触发与接纳：占用方通过 slot 的属主交互约定（`open`/`busy`/`onPicked`/`onCancel`/`onError`）每次打开上报一个所选路径，owner 通过对象层接纳它，并等待 Workspace 列表投影刷新后才选中已提交的 Workspace。Host 以 `workspace/installation-directory` 暂不创建某个目录时（该目录位于应用更新会整体替换的安装目录内），owner 显示自己的询问对话框，而不是文件夹错误对话框：**仍要添加**带上 `acceptInstallationDirectory` 重发请求，**重新选择**重新打开目录流，关闭对话框则不添加；在用户作答之前，接纳保持 busy。编辑工作区对话框在所选文件夹加入目录列表前用 `insideInstallationDirectory` 询问 Host：位于安装目录内的文件夹会显示同一对话框，**仍要添加**把它加入列表，之后的保存带上 `acceptInstallationDirectory`，**重新选择**重新打开选择器，关闭则不加入；无权调用 `workspace/checkResources` 的读者改为在 Host 拒绝保存时被询问，此时以**取消**代替**重新选择**。

### 英雄区运行模式 chip

chip 占据会话英雄区的 `conversation.hero.agentPreset` 槽位，把工作台 owner 的每标签预设记忆变成一次可见的选择：菜单按标签顺序列出该标签的随附预设，其后再列出两个标签词汇都未点名的新增预设（用户副本）；roster 不可用、读取失败、或可选不足两项时 chip 自行隐藏。一次选择记录该标签的新任务预设——下一个任务在创建时显式点名它——并立即改绑屏幕上的空白会话，因为轮次开始后 Host 会锁定会话组合。注册优先级低于默认值，刻意重新启用已退役 `ui-agent-preset` seat 的组合（e2e 通道的被测对象）得以保住该槽位。

### 视图状态

Workspace 与 Session 行采用侧边栏根节点继承给本区域的属性：展开态行内边距减去底色内缩决定前置单元格，标签间距决定单元格间隔，内缩本身由一条透明边框承载，因此悬停底色保持内缩而内容不移动；Session 行不在行上留该间距，而是在标题外边距上留同样的值。行尾操作按钮以 13 px 间隔排在 16 px 控制格上，每个按钮以 -4 px 补偿外边距承载居中的 24 px 点击热区。时间标签左收 1 px 以与操作条边缘对齐，区头标签保留 1 px 左偏移，Session 插入标记补偿该透明边框。粗指针（触屏）上仅悬停可见的操作条始终显示，归档动词把位置让给菜单与置顶动词（仍保留在行菜单里），被点按的行不会残留悬停底色，Workspace 行可用 Enter 或空格切换折叠。

Workspace 列表基线就绪后，浏览器持久化的展开状态和手动 Session 顺序记录只保留当前 Workspace id、Ungrouped 和单列表记账。`WorkspaceView.sessionIds` 提供真实 Workspace 的成员关系，而不提供 Session 显示顺序。视图操作要求显式传入当前各记账的顺序。单列表的成员筛选和排序使用 Session id，行渲染只计算一次状态指示。进入手动排序会从当前显示结果一次性记录每个有效记账；对账会保留仍属于该记账的已保存成员、移除已经离开的成员，并按最近更新时间追加新发现的成员。尚无 Session 摘要的新成员会等摘要到达后再加入，而已经保存的位置在摘要暂时缺失时仍会保留。Workspace 重连期间，手动排序会将已观察到的空白 Session 记录到已保存的单列表及已知分组顺序首位，不移除其他已保存成员；完整成员对账等待 Workspace 基线到齐。即使侧边栏收成窄栏或搜索替代列表主体，这项对账也保持挂载。最近更新直接从每份当前列表快照派生，不读取或写入已保存位置；时间相同时按 Session id 稳定排序。共享侧边栏投影会隐藏持久化 Session 摘要中带有 `origin: 'subagent'` 的行；每个可见普通行都会在经不间断的 subagent 谱系可达的任一后代运行时继承蓝色活动指示器。同一项纯派生逻辑还会为分组、平铺与搜索节点读取列表 projection value 中的 Schedule key；本包只使用纯类型依赖 `@qilin-agent/schedule/client`，不会导入 Schedule 运行时或 `ui-schedule`。

行动效由 [AnimatedRows](../ui-primitives/src/AnimatedRows.tsx) 负责。分组树与平铺列表都经它渲染，并为每一行写上 `data-row-key`（`workspace:<key>`、`session:<id>`、`overflow:<group>`、`workspaces:pin-divider`、`empty`）；它在改变成员关系或顺序的提交前后测量带键行，以原生动画平移与渐隐，并把离场行作为惰性副本绘制在滚动列表之外。首次加载、拖拽提交、展开溢出和视图选项切换都立即落位，开启减少动态效果时完全跳过动画。

### 悬浮卡片

Workspace 与 Session 悬浮卡片会复制对应行被截断的值：激活 Workspace 卡片会写入其完整目录路径，激活非空白 Session 卡片则会写入其完整显示标题。临时的空白「新会话」卡片保持只读，因为其本地化标签是占位文案，并非会话内容。

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

以下页面覆盖侧边栏宿主、主视觉区界面与选取后端。

- [ui-sidebar](../ui-sidebar/README.zh.md)——承载 `sidebar.workspaces` 子 slot 的侧边栏外壳。
- [ui-conversation](../ui-conversation/README.zh.md)——承载 Session Intent 主视觉区选择器子 slot 的聊天界面。
- [directory-picker-native](../../host/directory-picker-native/README.zh.md)——填充目录流子 slot 的 OS 选择器后端。
- [Workspace Controller](../../api/workspace-controller/README.zh.md)——负责 Workspace、成员关系与 Workspace 分组顺序的 Host 变更和框架无关 Client 投影。

-----

<a id="model-experience"></a>
## 模型体验

无。该包是浏览器端 UI 插件层，不注册任何面向模型的内容。

#### KV Cache 影响

无；该包既不组装也不发送提供方请求。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>


这些限制定义搜索深度、归档界面与选取载体；它们是当前包约束。

- **没有模糊内容搜索或事件深链接**：内容后端采用字面 token/短语匹配，选择结果会打开 Session，而不是匹配的事件。
- **Session 删除无法撤销，取消归档位于设置中**：已删除的 Session 无法恢复；浏览器持久化的视图记录会保留已删除 Session 的 id，但因 id 永不复用而不会再读取它们。已归档会话的查看与恢复仍由「已归档会话」设置页（[ui-settings-unarchive-sessions](../ui-settings-unarchive-sessions/README.zh.md)）负责；删除 Workspace 注册记录不会删除 Session。
- **待处理的用户交互不会聚合到折叠的分组上**：折叠分组内正在等待的行不会点亮分组头指示，只有展开该分组后才可见。
- **原生文件夹选择依赖本地 Host 载体**：在 `-native` 组合下，进程内部署或远程浏览器部署无法打开本地操作系统对话框；可远程的选取是 `-browse` 组合的应用内流程。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者的工作上下文——点击展开</summary>

无。

</details>
