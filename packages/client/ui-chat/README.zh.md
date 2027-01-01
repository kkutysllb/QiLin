---
description: "渲染会话对话节点、历史图片、操作、本地化和滚动状态的浏览器 Chat target。"
kind: "package-reference"
---
# @qilin-agent/client-ui-chat

[English](README.md) | 中文

## 概述

从已记录的 Session 对话渲染浏览器聊天：历史图片、本地化操作、恢复的滚动位置，以及折叠完成回合过程行但保留最终答案的紧凑视图。本地 admitting（准入中）与 steering（引导中）提交在 Host 接受后显示，并在权威 Session 记录到达时原子交接；排队提交留在 Chat 之外，Host 投影的 admitting 行仅在 Chat 中渲染。本包不组装或修改模型请求。文件提及提供方接收所查看的 Session 与收尾回合所有者，文件手势在开始时基于该 Session 的实时目录解析路径。

## 目录

- [引用预览](#reference-previews)
- [引文](#quoted-excerpts)
- [Markdown 围栏与文本手势](#markdown-fences-and-text-gestures)
- [额度提示宿主](#quota-notice-host)
- [隐藏的 Chat 行](#system-prompt-row)
- [轮次 token 用量](#turn-token-usage)
- [已完成轮次的页脚](#completed-turn-footer)
- [轮次过程折叠](#turn-process-folding)
- [分组渲染](#grouped-rendering)
- [轮次触发提示](#turn-triggers)
- [工具调用节点](#tool-call-nodes)
- [滚动归属](#scroll-ownership)
- [模型体验](#model-experience)
- [已知限制与暂缓事项](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="reference-previews"></a>
## 引用预览

已发送的普通文件附件保留草稿卡片的大圆角令牌（`--qilin-radius-lg`）。

Chat 在节点列表外通过一个 `MarkdownDelegateProvider` 提供文件及 HTTP(S) 导航。Assistant Markdown 文件链接在消息落定后可于右侧栏打开，包括未修改文件的引用。相对路径在手势发生时按当前查看的 Session 的当前工作目录解析，因此在目录移动之前写下的相对路径会跟随这次移动；绝对路径仍使用同一 Session 的文件系统访问，无论 Session 在哪个目录都指向同一个文件。打开文件时用解析出的绝对路径作为地址，因此 Session 移动后侧边栏 tab 仍显示该文件。[支持的 Markdown 行号引用](../ui-primitives/README.zh.md#rendering-agent-output)定位到指定起始行，并复用现有文件标签。文件缺失时显示预览错误状态。

独立的 Markdown 图片以内嵌预览显示，点击打开共享图片浮层；消息落定后，绝对本地路径按原样加载，相对路径与相对文件链接一样按 Session 的当前工作目录解析。图片文件链接保持点击打开侧栏，鼠标停留或键盘聚焦时显示缩略图，Esc 关闭缩略图。图片加载失败时保留本地化状态与图片说明；不执行重复图片过滤。

Assistant Markdown 中的 HTTP(S) 链接在普通点击时会在该类型已注册时打开新的右侧 Sidebar Browser tab，否则改用系统浏览器；带修饰键的点击保留原生外部链接行为。已发送的文件引用及消息日志确认调用的 skill 也可在右侧栏打开预览。文件路径使用当前查看的 Session；skill 名称由该 Session 当前的输入触发源解析。两者悬停或聚焦时均使用正文文件链接的虚线下划线。会话、目录和命令标签仍只作为引用展示。

<a id="quoted-excerpts"></a>
## 引文

已发送的用户消息可以携带 Markdown blockquote。每一段连续的 `> ` 行渲染为一个引文界面而不是字面标记：引文文本、一个按其字符原样写入的复制控件，以及——当该段首行以 `[quoted](qilin-quote:<node-key>)` 指明来源时——一个把对应 Chat 行滚动进视窗的跳转控件。被引用的消息不在已加载窗口内时，跳转不做任何事。扫描、解码与插入序列化位于 [`ui-primitives` 的 quote-text](../ui-primitives/src/quote-text.ts)；本地化控件文案与跳转由 Chat 拥有，因为只有它知道已渲染的行。引文内被识别的凭据保持遮蔽：该段仍是纯文本而不是变成引文界面，因此引文永远不会打印出气泡本应遮蔽的值。

<a id="markdown-fences-and-text-gestures"></a>
## Markdown 围栏与文本手势

transcript 中的每个代码围栏按语言经 `conversation.chat.markdown.fence` hoc slot 派发，最内层内容是普通代码块。Chat 注册了 `math` 层（文档落定后渲染行间公式，流式期间保持源码块）和 `diff`/`patch` 层（统一 diff 行，按文件语言的语法着色）；没有对应层的语言渲染普通代码块。助手正文与展开的推理体是文本手势来源：Chat 针对渲染后文本校验浏览器选区（`text-selection`），拥有区域级的定位与关闭（`text-interaction`），并把每个手势交给会话交互注册表分发给已注册消费者；获选的消费者在 transcript 上方的 `conversation.chat.text-interaction` keyed slot 中渲染。选区引用经本流程 `MarkdownDelegateProvider.selectionRef` 读取：正文序列化回 GFM + TeX Markdown，标题、列表、带 info string 的围栏、表格、链接、图片与公式都保留原始结构；细节块（推理正文）及序列化器无法恢复的来源保持纯文本投影。

<a id="quota-notice-host"></a>
## 额度提示宿主

一次活跃的额度失败（`turn/end` 错误中的 `QUOTA` 或 `ACCOUNT_QUOTA`）经由挂在 `shell.overlay` 上的宿主发布一条全框架提示，离开 Chat 面板也不会消失；只有 main-view 引用保留该 Session 时才发布，历史替换与翻页从不发布，`shell.quota-notice` chain 消费者可以认领自己渲染的提示码。关闭会清除全部 hold；`keepOpen` hold 会抑制后续失败且不重放。

每个终态轮次失败都渲染内联红点行，文案由 [`failure-copy.ts`](src/client/chat/failure-copy.ts) 按稳定的失败码选择：本地化的原因，再接下一步建议。没有专属文案的失败码按内部错误展示。已记录的 provider 或运行时消息若补充了事实，文案下方的折叠「详情」控件会显示它，并在消息上方列出失败码；`AUTH` 与 `ACCOUNT_TOKEN_INVALID` 的消息永不进入该行，因为提供方可能在其中回显被拒绝的凭据。自动重试行只显示原因，因为重试链仍可能自行恢复。

<a id="system-prompt-row"></a>
## 隐藏的 Chat 行

Chat 在所有展示档位下都不渲染 `system-prompt` 与 `permission` 命令行，同时把每一条已记录的 Context 保留为可折叠的披露行——工作区指令、技能目录、快照提示、中转、回忆与工具注册变更都在内。展开某一即查看模型当时收到的内容，按 producer 声明的 form 呈现；缺失或不可读的 form 回退到不透明正文。过滤不改变已记录的 Session 事件，也不影响 Trajectory 检视：被丢弃的 Node 仍被记录并可寻址，只是由 [`orderedVisibleChatNodes`](src/client/conversation-nodes/chat-snapshot-builder.ts) 在排序、分组与渲染之前应用规则。非人工的轮次触发仍作为独立、带边框的提示行展示，并使用对比中性的背景；其他命令行仍留在 Chat 中。

-----

<a id="turn-token-usage"></a>
## 轮次 token 用量

只有当已加载窗口包含 `turn/start`，且每次已启动的模型尝试都报告安全、精确的用量时，已完成轮次才显示可展开的用量行。该行会省略不可用的可选用量桶。记账不完整或相互矛盾时，整个详情都不显示，避免把部分总量冒充完整结果。

Assistant 回复结算后，已完成轮次的页脚只保留用量入口：轮次总耗时由轮次过程控件的标题承担，实时回复完成后与重新打开历史后都不显示 TTFT 和解码速度。Session Stats 药丸从其持久化投影独立读取计时。

<a id="completed-turn-footer"></a>
## 已完成轮次的页脚

已完成轮次的操作页脚位于前方正文或扩展内容下方 20px。

-----

<a id="turn-process-folding"></a>
## 轮次过程折叠

每个思考行初始都折叠，包括流式输出期间和仅含思考的回复。点击该行可展开或收起完整 Markdown；后续回答文本、工具调用和流结束都保留用户的选择。展开的思考采用紧凑的次级排版：标题只加粗，不改变字号、行高或颜色。折叠摘要保持单行，在流式输出期间跟随最新思考行，结算后显示第一行。

「设置 → 通用设置」提供持久化到 `ui-chat` 命名空间的「简洁」/「标准」/「详细」/「完全展开」对话显示偏好，默认使用「标准」。「完全展开」保持所有过程行可见且不渲染轮次过程控件。轮次打开期间，上下文注入、推理、Assistant 内容、工具行与重试行始终展开。到 `turn/end` 时，最后一个步骤只有在包含非空文本、图片或未知可见块且不含工具调用块时才成为最终答案边界；边界之前的上下文注入、推理、较早 Assistant 内容、工具行与重试行随后默认收起。运行中的轮次不渲染控件，其状态由实时的过程行承担；结算后的控件标题展示轮次状态而非计数：「用时 {duration}」「已完成工作」「已停止」或「处理失败」。停止或失败的轮次保持过程可见、不整轮收起：停止不显示耗时，重启恢复关闭的中断轮次另渲染一条本地化的停止行，说明 QiLin 进程已退出，且不带错误码；失败的轮次在消息旁保留「重试」动作，经会话服务重跑该已结束轮次而不重发提示词，已登出的轮次在账号恢复前没有该动作；因输出 token 上限结束的轮次改为保留「继续生成」动作，经同一服务发送一条排队的后续提示词，未接线的提示行则在文案里保留手动输入的替代说法；轮次仍在运行期间点出的「重试」会等待会话落定：该行先显示「重试已排队」，运行中的轮次结束后自动重跑失败的轮次，无需再点一次；向上滚动进入 transcript 顶部区间时，每次接近只加载一次更早分页，仍有更早历史时保留「加载更早」控件，分页取回中或没有保留历史的会话不会触发；覆盖整个轮次的非 subagent 工具调用数、最终答案之前带回复内容的 Assistant 消息数和 subagent 委派数只保留在控件的数据属性上供测试断言。轮次既无外部过程也无内联推理时没有可折叠内容：控件渲染为禁用、不提供折叠动作。摘要下方的通栏分隔线将其与正文或展开后的过程行隔开。用户与 steering 消息、错误、最大 token 与 turn-tail 行留在过程组外；关闭时没有最终答案的轮次保留全部过程证据。该偏好会改变会话本体的渲染：「简洁」档隐藏已结算思考预览与分组标题中的运行活动细节；各档都把已结算的工具明细保留在行展开开关之后、只按读者点击展开；仅「完全展开」档另外不折叠已完成的轮次。「性能与用量」设置单独控制编写区统计对话框与轮次用量入口：其「简洁」档只保留速度与缓存命中读数。新的过程控件插入时不会改变既有行的相对顺序：开场人工输入从首次投影起便位于控件和过程行之前。只要已加载轮次结束即可折叠：更早的未加载历史不再阻止过程控件出现。每个分组标题列出其排序后的活动类别与运行中的活动，而不再由正文行承担该信息。稳定 Chat Node Seat 会让每个 renderer 保持挂载，隐藏成员不产生消息流间距；只有中间没有独立输入时，收起控件才与正文相隔 8px。完成后的收起不依赖是否跟随尾部，因此正在上方阅读的用户可能看到 transcript 重排。若自动收起会隐藏当前键盘焦点，则过程组保持展开且焦点留在原处；手动收起会先把焦点移到过程控件，再隐藏成员。会话作用域存储只记录用户手动展开的「轮次 + 正文步骤」generation；不同正文 generation 默认收起。

只有包含非空白字符的文本和推理块才计入 Assistant 的可见内容。流式追加复用每个块的可见状态；块替换和最终消息重新计算可见性，同时保留原始文本。尝试结束且没有可见内容时，已发布的 Assistant Node 保留其 key 并隐藏；同一 Step 的重试再次产生可见内容时重新显示。

输入框从 [`sessionStats`](../../session/session-stats/README.zh.md) 读取活动统计，从 `tokenUsage` 读取用量。每个控件在对应的投影提供读数后才显示。即使模型已经报告输出 token 数，两种模式也都要等到首次收到 `step/end` 后才会显示活动统计。加载更早的消息或压缩历史均不会改变全会话总数。

输入框统计信息由两个 `conversation.composer.dock` 列表条目组成：`activity`（order 0，轮次数、步骤数与输出速度，以及 LLM 耗时、工具耗时与 TTFT）和 `usage`（order 1，token 总量与缓存命中）。其他插件以相同的 id 和相同的 `order` 注册即可替换某个胶囊；dock 按 `order` 排列各行，更低的 `priority` 决定由替换者渲染：动态插件会自动获得，静态组合的插件需显式传入。以新 id 注册则新增胶囊。每个胶囊在 `data-composer-stat` 中携带其 id。按下 Escape，或在已打开的对话框之外发生 pointerdown 或点击时，该对话框会关闭，因此用指针或键盘激活另一个胶囊会切换对话框，而不会叠加两个。读数被省略号截断时，带对话框的胶囊在对话框未打开时于悬停或键盘聚焦时以提示气泡显示完整读数，没有对话框的读数在悬停、点击或轻触时显示。会话统计对话框的标题行显示轮次数与步骤数。

-----

<a id="grouped-rendering"></a>
## 分组渲染

独立输入之间的连续推理、工具与 Assistant 行会组成活动分组，由 Chat 的一个分组定义拥有。分组座位只订阅自己的成员数组，每个成员继续使用原有的键控 Node 来源与 renderer。`groupPart` 选择 renderer 自有的部分，每个部分拥有独立的 DOM 锚点。`isVisibleChatNode` 在排序与分组前只移除系统提示词与 `permission` 命令 Node；已记录的 Context 保留披露行与自己的分组。展示档位只改变分组的可见性，不改变成员的父级。[业务规则参考](src/client/conversation-nodes/README.zh.md)负责分段、展示档位标题与活动摘要的完整定义。

工作步骤展示下方的设置行提供[独立的收起时机设置](src/client/conversation-nodes/README.zh.md#collapse-timing)，通过相同的 Host profile 配置保存。

Chat Builder 按节点发布 `bottomSource`：节点可见且属于已加载的最新交互段时为 true，而不只是列表最后一行。节点通过 `groupTree` 声明自己在分组树中的位置；含 `exchange` 节点的轮次开启一个交互段，交互段持续到下一个开启轮次。交互段起点移动时，只有进入或离开该交互段的轮次中的节点收到通知。Group 读取其首个成员的位置。待发送消息去重与收起判断仍由 Chat 视图处理，不进入 Builder。


-----

<a id="turn-triggers"></a>
## 轮次触发提示

从 next-turn 收件箱认领的非人类输入会显示为独立的触发提示行，而不是上下文行。当该轮次没有 next-turn 认领、或其 next-step 批次中没有人类输入时，第一步的 next-step 认领同样符合条件。标题可识别定时任务、后台任务、目标、agent 与团队消息、子代理结算、webhook 以及 Cordis 运行器结果；未知来源保留通用归因。提示行默认折叠，展开与过程折叠互不影响。

-----

<a id="tool-call-nodes"></a>
## 工具调用节点

`tool-call` Chat Node 在同一个 callId 下拥有准备、派发与结果三个阶段，因此模型在参数完整前已给出名称的调用只出现一次，并在 `tool/call` 到达时保持同一身份。实时工具 delta 与推理共用按帧合并的发布节奏；持久调用和结果立即发布。原生与嵌套结果保留事件中的展示元数据，使历史文件与命令标签使用执行时的位置。重复具名 delta 在投影调用、锚点、位置及可见性均未变化时保留 Tool 节点及其数据引用。历史窗口不会把已结束的 Assistant 消息重新展开为实时 delta，因此回放直接呈现 start → result。

-----

<a id="scroll-ownership"></a>
## 滚动归属

采用完成时收起时，Chat 会在历史前插与 renderer 重新挂载时恢复语义锚点。`ChatViewport` 持有滚动容器的 DOM 操作、把每次投递归属到读者或程序化写入的账本，以及所有落位写入。没有读者移动的贴底投递会立即更新跟随归属，避免后续布局变化使其底部位置失效；读者移动即使位于跟随阈值内，也保持待处理直到采样周期或 `scrollend`，防止布局增长抵消小幅滚动操作。读者跟随底部时，transcript 关闭原生滚动锚定（`data-chat-following-tail`），`ResizeObserver` 追随新的底部，并且无需读取行几何就选中最后一个已加载轮次。读者离开底部后，布局变化会把其采样行重新对齐，再由阅读线几何选择活跃轮次；分页保留一个语义行及其分组内层滚动容器，并优先补偿内层滚动区间。滚轮、触摸、指针、按键与页内查找意图会释放该保留，轨道自身的滚动不会传到 transcript。轮次导航预览位于 Markdown 代码块粘性头栏上方，而导航外框始终处于 composer 上方的 transcript 区域内。轮次轨道占用正文列左侧的留白，只有该留白放得下轨道时才显示；正文变窄会隐藏轨道，聚焦的刻度随轨道消失时焦点回到 transcript。职责拆分：`use-chat-viewport` 负责几何与落位，`use-chat-reading` 负责跟随意图、读者采样与活跃轮次，`use-chat-navigation` 负责轮次跳转与前插锚定，`use-chat-scroll` 在每次提交后协调三者；`ChatView` 只渲染它们发布的结果。

延后折叠实验在过程行淡出并收起期间暂停自动跟尾和浏览器滚动锚定。底部空间保留可滚动范围，最终正文与新输入一起向上移动。过程行收起后，以原生平滑滚动揭示尚未露出的输入，不保证固定续滚速度。读者手势取消等待中和进行中的跟随动画；卸载 Chat 时取消其等待回调和行过渡。启用减少动态效果偏好时，可见性和定位立即变化。

折叠协调状态由各自的 viewport 持有，空间预留和空闲回调不会广播到其他 Chat 视图。ChatView 通过本次渲染的 `hookContext`，向 `conversation.chat.flow` 交接一次动画能力。Flow 绑定组内容与组头的行为 hook，负责节点和图片渲染，并共享既有 Chat store 与 Session 节点来源。布局节点和行内思考接收绑定后的 hook，不接收动画控制器，也不改变内容的父级。通用的可搜索隐藏在绘制前生效，并负责焦点保护及 beforematch；ChatView 直接渲染 `SessionSnapshot.inbox`，本地仅保留 Turn 进度选择器。 `ChatView` 用 `UserMessageBubble.Group` 包裹 flow 插槽，使启用贴合的用户气泡共享同一个测量观察者；`UserContent` 为纯文本气泡开启 `fit`。折叠批次运行时输入框座位带有 `data-input-fold`，禁用其高度过渡，使会话记录一次性落位。


-----

<a id="model-experience"></a>
## 模型体验

无，因为本包在浏览器中渲染已记录的对话状态，不注册任何面向模型的内容。

#### KV Cache 影响

无；Chat 呈现不会组装或修改提供方请求。

## 已知限制与暂缓事项

<a id="known-limitations-and-deferred-work"></a>

- **transcript 只反映已加载的 Session 窗口**——只有会话控制器加载前一页事件后，更早的 transcript node 才会出现。轮次导航比窗口更宽：轨道把已加载的轮次与宿主 `turnOutline` 投影合并，每个已开始的轮次都有固定间距刻度（相隔 10px；轨道做虚拟化，只挂载其自身视窗附近的刻度，阶梯高于外框时在框内滚动并以渐变淡出标示可滚方向，且不吞掉 transcript 的滚轮输入），激活未加载刻度会先把历史分页拉到该轮次的 `turn/start` seq 再落到它的行上。没有该投影时（未挂载 `qilin-session-turn-outline` 的装配），轨道回退到仅显示已加载轮次。
- **导航预览按卡片尺寸截断**——提示词一行（50 字符）、回复至多三行（120 字符），已加载与未加载 Turn 一致；未加载 Turn 的回复要等该轮落定后才随大纲到达，进行中的轮次在此之前只预览提示词（或仅轮次号）。
- **向输入框插入引用尚未接线**——Chat 已声明 `conversation.chat.text-interaction` keyed slot，并通过会话交互注册表把消息文本上的选区与右键手势分发给已注册消费者，但尚无插件注册提供引用插入的消费者，`InputActions` 也没有 `insertQuote` 动词。`InputActions.insertText(text, span)` 仍是可用入口，`quoteInsertionOf(fragment)` 产出确切的草稿文本，因此引文通过键入或粘贴进入消息。


<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文——点击展开</summary>

无。

</details>
