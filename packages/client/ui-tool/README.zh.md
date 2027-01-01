---
description: "qilin Web 客户端的 Client 工具展示插件：完整调用树的组合、按工具名称键控的视图 slot，以及内置原子工具卡片。"
kind: "package-reference"
---

# @qilin-agent/client-ui-tool

[English](README.md) | 中文

## 概述

`qilin-client-ui-tool` 是 qilin Web 客户端的 Client 工具展示插件：它渲染对话中的每一次工具调用。`ui-conversation` 通过 `conversation.chat.node` 的匹配 key 分发每个已排序的 `tool-call` Conversation Node；本包渲染其中的 root 及其 coding dispatch 子调用，并把每个原子调用通过 keyed slot `tool.call.toolview` 分发。没有注册的工具名称使用通用卡片。业务 UI 包只注册 wire 工具名称和原子视图——它们不配对会话事件、不重建 transcript（文本记录），也不拥有 root/subcall 拓扑，因为运行时仍对 call/result 配对、生命周期与递归 `subCalls` 投影拥有最终决定权。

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

工具调用在对话中显示为卡片：一个根调用树带其嵌套子调用，每个原子调用由所属视图渲染。用户看到运行中、成功、失败与中断状态，这些状态只来自冻结的调用/结果切片，并可通过宿主回调打开文件或检查调用。

`list_agents` 摘要统计记录结果中的子代理数量。展开列表仍保留根代理 `lead`，但不计入该数量。非空结果中没有标明根代理时，摘要显示代理总数。

程序调用（`run_code`、`cua_run_code`）显示为一行。发起第一个子调用之前，该行显示程序的描述；此后该行依次显示子调用所属的活动、子调用数量（有多个子调用时以文字接在活动名之后，如“读取文件 ×2”）和描述：多数内置工具都属于一个活动，活动名是固定的简短短语（如“读取文件”“运行命令”“操作电脑”），因此读取一个文件和一张图片的程序显示“读取文件”，并使用该活动的图标；操作电脑与操作浏览器两个活动都使用光标图标；子调用属于不同活动，或使用没有任何活动覆盖的工具时，显示“工具调用”。该行初始折叠；工作步骤展示设为“完全展开”时始终展开，不能折叠。调用失败时在描述之后显示“失败”，被中断时显示“已停止”；行宽不足时截断描述，其余部分保持完整。展开后先列出“源代码”行（可展开查看程序源码和输出，失败时显示第一行错误），其后是各子调用。子调用超过 24 个时只列出前 20 个，其后是说明折叠数量的“显示更多”行；每次点击该行列出的数量翻倍，直到全部列出；折叠后再展开时恢复为只列出前 20 个。QiLin 另为 `workflow` 与 `ralph` 循环工具注册专属视图，程序行不包裹它们。

折叠的 `web_fetch` 行把其 http(s) URL 显示为链接，在新浏览器标签页中打开；带有已分类网络故障错误码的失败抓取以本地化的原因和建议作为失败摘要，其输出保留记录的消息。已结束的前台命令若返回非零退出码、终止信号，或明确记录为无退出码，描述保持普通文本，并在其后显示带红点的中性胶囊；运行中、成功和后台调用不显示胶囊。

`subagent` 与 `subagent_fork` 的创建行逐步显示 `description` 的首行，准备结束后回退到 `prompt` 的首个非空行。创建回执从结果 metadata 读取 `kind: activation` 与 `name`；含 `subagentId` 的历史 metadata 还会显示智能体 Session id，仅缺少 metadata 的历史结果使用文本解析。

派发前，模型已给出名称的调用显示为不可展开的一行，使用工具自己的图标与标题。通用行显示为 `工具调用 · <工具名>`。read/write/edit 在 `file_path` 闭合且解码无误后显示可打开的路径；write/edit 从内容到达起在该路径后显示 `NKB`。失败和停止的行省略大小与差异统计。`tool/call` 才启用既有调用展示；参数块结束本身不代表开始执行。

### 注册业务工具视图

拥有该视图的业务包将其 wire 工具名称注册进 `tool.call.toolview`：

```text
ctx.slots.inject('tool.call.toolview', () =>
  ctx.slots.register({
    name: 'tool.call.toolview',
    key: '<wire tool name>',
  }, BusinessToolRow))
```

owner 载荷为 `ToolCallOwnerProps`：`callId`、`toolName`、`phase` 判别字段及对应阶段的 `block`、可选 `cwd` 与 `home`、经 Gateway 授权的 `loadImage` loader（供结果携带持久图像的视图使用），以及普通的 `openFile`/`inspect` 回调。PTC dispatch 块保留事件的 `parentCallId`；根会话调用没有该字段，因此后代调用都走同一条按 key 分发路径：已注册视图的调用（如 `read_image`、`web_search`、`web_fetch`）也会在嵌套处渲染对应卡片，未注册的后代调用则保持通用压平形式。路径摘要先相对会话 cwd 缩短，再把剩余的 POSIX Host home 写成 `~`；`filePath` 与 Host 打开优先使用操作发生时记录的绝对结果路径，显示标签仍保留原始参数。成功的旧根调用结果继续回退到原参数；运行中的相对路径等待结果。注册项会收到常规的会话 slot 运行时共享数据，但不会收到 React 节点或运行时服务。 通用结果输出保留块的顺序，并以附件名称或 ID、尺寸和字节数展示图片引用。

### 注册调用注解

拥有调用相关信息（例如审查结果）的包向 `tool.call.annotation` 列表 slot 注册条目，即可在每个调用的摘要行旁显示该信息，而无需替换调用视图：

```text
ctx.slots.inject('tool.call.annotation', () =>
  ctx.slots.register({ name: 'tool.call.annotation', id: '<owner id>' }, Annotation))
```

owner 载荷为 `ToolCallAnnotationOwnerProps`：该调用的 `callId` 和 `toolName`。调用树为每个调用渲染一次列表 slot，并通过 `DisclosureAccessoryProvider` 把结果提供给头部行之后、展开触发区域之外的 accessory 座位；基于 `DisclosureRow` 构建的行无需自行放置即可显示，其他行结构不显示，程序调用的条目显示在其头部行而不是其披露的行上。条目只渲染不高于该行的紧凑行内元素，或什么都不渲染。

### 内置视图

每个注册视图都接收[工具 slot 类型](src/client/contract/slots.ts)声明的显式 `preparing`、`start` 和 `result` props。通用行在三个阶段使用同一个 `ToolRow`。行模型统一选择标题，并组合通用工具名前缀与已有参数摘要，不按生命周期阶段改变前缀；专用标题不附带英文名。准备阶段的共享参数解析入口直接返回无调用，不解析部分 JSON。write/edit 将准备态和派发后阶段拆成两个组件，只有准备态组件调用 `useToolCallArgumentsPartial`，start 与 result 共用派发后组件。Bash、Skill、Cordis 等自定义 renderer 分别处理准备态，其依赖参数的组件接收 `StartedToolCallViewProps`。

本包拥有 generic fallback，以及 shell/pwsh、read、read_image、write/edit、运行中的 `str_replace_editor` `create`／`str_replace`、grep/glob、web、todo、question 与 coding dispatch 的内置展示。结构化卡片直接从第一方原始 event 字段派生；Host `presentCall` 与 `presentResult` 值不会进入 Client。运行中的原子工具行以同一道高光从左到右扫过标题、分隔符、摘要与后缀；已完成行保持静态。运行中与已完成的前台标准 `bash`/`pwsh` 和 `terminal_send` 调用，无论位于根还是 coding dispatch 子调用中，都在通过相同的参数、结果和错误检查后使用 terminal 卡片。持久 `bash`/`pwsh` 调用仅在运行中使用 terminal 卡片。以已识别的 spill 策略提示结尾的 shell 输出，在 shell 行中使用可展开的 generic 输出，在 Details 中使用 generic 输出；位置被改变或被省略的退出标记无法证明成功。已完成的持久 shell 结果保持 generic 展示，因为 reset 与部分输出诊断不一定描述单个进程的退出状态；根调用的持久 shell 结果可展开，合法的主动后台 `bash`／`pwsh` 调用使用 terminal Start 展示；成功启动回执后，静态仅命令卡片保留 command 和 cwd，不显示输出或执行状态。启动失败保留通用参数与错误展示，后台 `terminal_send` 仍为 generic。Inspect 保留原始参数及回执，后续 job 输出不接回此卡片。该回执不报告任务的退出状态。已结束的前台命令若返回非零退出码、终止信号或明确记录为无退出码，描述保持普通文本，并在其后显示带红点的中性胶囊；描述超出可用宽度时显示省略号，为胶囊预留空间。运行中、成功与后台调用不显示胶囊。带有 `AUTO_REVIEW_DENIED`、`AUTO_REVIEW_STOPPED`、`AUTO_REVIEW_USER_REJECTED` 或 `AUTO_REVIEW_FAILED` 的原生或 coding dispatch 失败会以错误或停止状态保留调用的标题和摘要，展开时显示一行归一化后的“未执行”理由或原因；原因缺失或只有空白时使用本地化 fallback 文案。程序调用在其标题行保留描述，并与其他程序调用一样显示“失败”或“已停止”；其源代码行即该通用行。Session 与 SDK 错误详情保留原始理由。成功的问题行按稳定 id 配对调用中的问题与结果中的回答，展开后显示可读的问答行。已取消或已中断的问题行显示其裁决与原始问题，不虚构回答。不受支持、格式错误或含糊的输入回退为压平的工具输入／结果文本。`ui-skill` 展示了业务包自行拥有的 `skill` 注册项。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节——点击展开</summary>

本包实现一条分派规则：原子工具视图按 wire 工具名称键控、由所属业务包注册；本包只渲染树与回退。

### 渲染约定

`ToolCallTree` 接收一个 Tool 节点、会话 `cwd` 和导航回调。每个分支接收稳定的 block，并缓存显式阶段 props，因此一个子调用变化不会重渲染未变化的兄弟分支。它通过 `tool.call.toolview` 按工具名分发。已派发的根调用保留递归 `subCalls`，准备阶段没有子调用。调用的 `subCalls` 渲染在 `data-subcalls` 容器内。子调用超过 `SUB_CALL_LIST_LIMIT` 个时，容器只挂载前 `SUB_CALL_LIST_INITIAL` 个分支，其后是一个 `data-subcalls-omitted` 按钮行；被省略的调用不分发工具视图。每次激活该行，挂载的数量翻倍，直到全部挂载。该数量是 `data-subcalls` 容器的本地状态，因此容器重新挂载时会重置。工具的行变体为 `code` 的调用渲染一个 `data-program-call` 标题行，该属性的值是 wire 工具名称，同时带有 `data-state`。`sharedSubCallActivity` 按内置工具名称的硬编码映射和 `subagent_` 名称前缀给出该调用的直接子调用共同所属的活动，标题行的标题和图标取自该活动；其他工具名称不属于任何活动。该行默认折叠，展示策略的 `programCallsOpen` 为真时始终展开且没有开合控件；只在展开时挂载调用自身的工具视图及其 `data-subcalls` 容器，因此折叠的程序调用不分发任何工具视图；准备阶段的程序调用不可展开。折叠的程序调用除标题行外不挂载任何行：标题行的标题、图标和数量就是对程序正在做什么的完整实时说明，其后按调用顺序以 `inline` 小图显示嵌套的 `read_image` 调用返回的图片和嵌套的 `web_search` 结果里的图片，小图不属于该行的展开区域。失败或中断的程序调用不显示小图，该行以状态文字结尾。描述的剩余宽度不足 32px 时，描述连同它前面的分隔点一起不显示。展开的程序调用由各嵌套行显示图片。程序工具自身的行 `SourceCodeRow` 不显示描述，因为描述已由标题行显示。标题行与其他行使用同一个 `useDisclosure` Hook，并随所属 Turn 重置。每个根调用和已挂载的子调用包装层都保留 `data-chat-anchor-key="call:<id>"` 与 `data-chat-call-id` DOM 约定，供分页和选择使用。Tool 节点在三个阶段保持同一个 callId。

slot 注入的 `useToolCallArgumentsPartial` 钩子按需订阅所属 Step 的 `assistant-step` 来源，并选取当前 callId 的原始参数前缀。来源或调用不存在时返回空字符串。同一步骤中的其他调用可能触发快照检查，但选中的字符串未变时不会刷新使用方。不调用钩子的工具不新增订阅，已派发的调用不再提供参数前缀来源。

### 卡片


每张卡片都直接在调用树中查看；选中调用后不会再显示第二个全高视图。行 renderer 为 terminal、read、diff、search 和 web 卡片各复用同一个纯 card model，image 卡片的图库经由工具自有 `tool.call.images` slot 渲染，其下显示完整的记录路径以及每张附件图片的像素尺寸（缩小时附原图尺寸）和字节数。图片行折叠时，同一个 slot 在行尾以 `inline` 小图显示这些图片，小图不属于该行的展开区域；没有插件填充该 slot 时，该行保持纯文字。折叠的 `web_search` 行在卡片有可加载的图片时以同样方式显示它们，经由 root 作用域的 `conversation.images.content` Factory 渲染：每张小图就是对应图块加载的图片，以图块标题命名并链接到来源页。程序发起的 `web_search` 或 `web_fetch` 调用在其 dispatch 记录带有展示 metadata 时使用同样的 web 卡片和预览；read、search 与 diff 卡片仍只用于根调用。只以会话里的图片为输入的搜索，摘要显示为「会话里的图片」，因为调用是用内容 id 或只读路径指代这张图片的。这些 model 校验原始调用参数、结果内容、失败状态、持久 metadata、PTC dispatch 的 `parentCallId` 与会话路径信息。不受支持或格式错误的输入使用压平的工具结果文本。文件路径摘要经属主的 `openFile` 打开文件，chat 视图把它路由到右侧 Sidebar 的文本预览；`inspect` 打开轨迹视图；该视图不可用时不提供此回调，卡片随之隐藏 Inspect。terminal、diff、read、search 与 web 卡片的上限与 fallback 规则仍由 [ui-primitives README](../ui-primitives/README.zh.md) 负责；image 卡片的 fallback 规则由本包内的 card model 自行承载。

Chat diff 卡片在折叠前保留九行，足以容纳文件标题、一对删除与新增行及两侧各三行上下文。折叠工具行与展开卡片底部采用原语一致的精确或粗粒度替换统计。

Auto 拒绝优先于按工具名选择的专门视图。其通用行保留调用身份、省略原始参数，并且只在显示时归一化存储的理由：去除首尾空白，把行分隔符折叠为空格，结果为空时使用本地化通用理由。Session 与 SDK 错误详情保留原始理由。

记录结果的工具详情覆盖目标和定时任务工具、Cordis 检查、workflow 与 Ralph 报告、Session 事件／搜索／轨迹查询、Agent 与 teammate 控制、后台作业、持久终端以及 LSP 导航。展开内容读取成功的记录结果，为失败或不支持的数据保留通用输入／输出，并保留 Inspect。日期包含查看者的时区，状态反映调用结果而非当前会话状态。Session 轨迹保留后代的缩进。LSP 结果通过 Host 回调打开文件系统路径，其他 URI 则显示为文本。`todo_write` 行与上一条已记录的写入对比清单，区分新增、状态变化、顺序调整、移除与未变化的条目。浏览器适配器消费已记录的 producer 文本与 JSON；Host service 对象和 presenter 回调不会进入 Client。

展开后的状态圆点和文字使用静态语义色。操作回执和任务输出的标题保持中性色，展开时省略标题中的状态。中断回执仅确认已发出中断请求。

terminal model 使用浏览器安全入口 `@qilin-agent/spill-policy/notice` 的 `hasSpillNotice`，而非独立的 UI 匹配规则。[spill-policy README](../../spill/spill-policy/README.zh.md#shared-notice-ownership) 负责提示文本的格式化与识别。该检查保守地选择通用输出；匹配的文本无法证明其来源，回放也不改变已记录的结果字节。

终端提示标签优先使用结果记录的 `cwd`。Bash 调用省略 `description` 时，若结果中的 `cwd` 为绝对路径，则按一次性命令展示；否则沿用通用结果展示，以免为持久 shell 推断退出状态。没有记录元数据的成功根 shell 调用回退到原始工作区与调用参数中的 workdir；嵌套调用与运行中的调用只有在 workdir 为绝对路径时才显示目录。终端发送不会根据 Session 推测进程目录。
</details>

-----

<a id="further-exploration"></a>
## 进一步探索

以下页面覆盖对话宿主、视图 slot 与卡片模型。

- [ui-conversation](../ui-conversation/README.zh.md)——把 `tool-call` 节点分派给本包的聊天界面。
- [ui-primitives](../ui-primitives/README.zh.md)——内置视图所拼装的输出卡片原子组件。
- [ui-skill](../ui-skill/README.zh.md)——`skill` 工具的业务自有注册。
- [Auto review](../../experimental/auto-review/README.zh.md)——结构化拒绝身份与用户可见原因的 owner。
- [Conversation 子系统](../../../docs/subsystems/conversation.zh.md)——业务自有功能如何注册 Conversation node。
- [slot 系统标准](../../../.agents/notes/implemented/architecture/2026-07-22-slot-type-chain-implementation.zh.md)——keyed slot 背后的组合模型。

-----

<a id="model-experience"></a>
## 模型体验

无。该包渲染流式工具身份与已记录调用，不改变模型上下文。

#### KV Cache 影响

无；该包既不组装也不发送提供方请求。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>


这些限制定义分派深度与视图归属；它们是当前包约束。

- **Host 不把 `run_code` 暴露为 coding mode 程序 binding**：生产事件只产生一层分发；递归的运行时/UI 约定支持嵌套。
- **历史嵌套相对位置**：持久化了展示元数据的嵌套 dispatch 使用其记录的目标；缺少该元数据的旧记录回落到调用自身参数，相对目标保持原样。
- **第一方工具视图集中在本包**：它们可以通过 keyed slot 独立迁移到各自所属的业务包。
- **工具文案复用 `ui-conversation` locale namespace**：工具标题、行 chrome 与无 Kylin 的 primitive label 使用该字典；展示转换器模型保留 locale key 或数据，而不是已渲染文案。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者的工作上下文——点击展开</summary>

无。

</details>
