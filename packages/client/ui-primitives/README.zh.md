---
description: "qilin Web 客户端共享的 React UI 原子组件：控件、图标、Markdown 与数学公式渲染，以及终端/读取/差异/搜索/网页输出卡片（零 Kylin）。"
kind: "package-library"
---

# @qilin-agent/client-ui-primitives

[English](README.md) | 中文

## 概述

使用 `qilin-client-ui-primitives`，通过共享 React UI 构建 Web 客户端控件并渲染 agent 输出。它提供标准控件、图标、锚定浮层，以及用于带 TeX 公式的 Markdown、终端输出、文件读取、差异、搜索、网页检索和 JSON 的渲染器。这些渲染器会把原始 HTML 保持为字面文本——除非持有方自己提供一个消毒渲染器，或用 `omitHtml` 直接丢弃——并限制链接、解析 ANSI 转义序列，以处理不受信任的模型输出。组件不 import Kylin 运行时；调用方提供本地化 label，主题相关颜色使用 `--qilin-*` 设计 token。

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

本包是 Web 壳的构建输入。静态 ESM 为 Vite 保留第三方导入和样式；独立消费方自行提供开发依赖（[依赖规则](../AGENTS.md#dependency-declaration)）。

只要 Web 客户端需要标准控件或 agent 输出渲染器，就用这些原子组件拼装功能 UI。它们只经 React 渲染，并从主题取得 `--qilin-*` 设计 token，因此无需导入主题或 slot 系统即可适配任意插件。

<a id="component-catalog"></a>
### 组件目录

在功能包里写控件之前，先查这张表。插件无法导入另一个插件的组件，因此本包是控件唯一可以共享的地方：合适的就复用，有意的视觉差异提升成 prop，而不是另起一份拷贝。

| 导出 | 是什么 |
|---|---|
| `Button` | 可点击操作；`variant` 选择 `primary`、`ghost`、`outline` 或 `toolbar`。 |
| `Switch` | 36×20 的双态开关。`label` 必填，控件不可能在没有名称的情况下发布。 |
| `SegmentedControl` | 由两个及以上等宽分段构成的 tablist，用一个滑动指示块在若干模式间切换卡片或面板；选中值由拥有者持有，`label` 为列表命名。`id` 派生出每个页签的 id（`<id>-<value>`）与它所控制的面板（`<id>-<value>-panel`），面板由拥有者渲染并用 `aria-labelledby` 指回页签；单个分段可 `disabled` 并带 `title`，控件级 `disabled` 会在所示面板有在途写入或请求时锁住全部分段。 |
| `Checkbox` | 带标签的原生复选框，支持受控状态、键盘交互和禁用样式；调用方提供本地化的 `label` 文本。 |
| `Input` | 单行文本输入，用于搜索框与行内表单。 |
| `Menu` | 由条目、分隔线与分组标题构成的下拉菜单，支持嵌套子菜单。打开期间 `↑`／`↓`（以及 Home、End）在列表中走位，Tab 选定聚焦行，Escape 或 Shift+Tab 关闭并把焦点还给锚点；选定一行同样把键盘还给锚点——除非拥有者自己移动了焦点。只拦截位于锚点或列表内的键盘，`autoFocus` 仅决定打开时是否聚焦首行。`search` 在列表上方固定一个受控搜索框并在打开时聚焦，触屏且设置了 `skipAutoFocusOnTouch` 时不聚焦；Enter 激活视口内第一个可用条目，Home/End 在搜索框内移动光标。子菜单里被选中的行显示勾选标记，`submenuBackLabel` 为以单面板形式展示子菜单时的返回行提供文字。 |
| `Pill` | 可选中的胶囊按钮，用于视图切换与筛选器；接受 `active` 与 `onClick`。 |
| `Tag` | 只读胶囊徽章；`tone` 选择八种配色之一。 |
| `PathLabel` | 单行文件路径：目录弱化、文件名为主要信息、悬停时显示完整路径。放得下时左对齐；被裁剪时保留尾部并在左缘渐隐，路径或尺寸变化都会重新判定。 |
| `StateDot` | 状态标记：`done`、`warning`、`ongoing`、`error` 或 `idle`。`ongoing` loading 的动画在挂载时以及每次动画重启（如列表重排）时固定到文档时间零点，所以所有可见 loading 同相动画。它是 `aria-hidden` 的，名称由渲染点提供。 |
| `ConnectionIndicator` | 行内连接恢复控件，覆盖断线、重试与已恢复三种状态。 |
| `DisclosureRow`、`DisclosureAccessoryProvider` | 24px 紧凑折叠行，标题与内容左右排列。Provider 把 accessory 内容（例如调用注解）提供给每个最外层行头部行之后的座位；没有 provider 或内容为 null 的行不渲染空座位，展开的正文也不向其嵌套行提供内容。 |
| `AnimatedRows` | 带键列表的位移动画：移动 200 ms，进出淡变 100 ms。列表内发生指针或键盘输入后才启用，遵循减少动态效果设置，加载或替换视图时直接完成。为行标记 `data-row-key` 并传入对应的 `rowKeys`，为父容器设置定位以承载不可交互的退出层；`role` 与 `label` 由调用方提供。 |
| `useRowDragPreview` | 使用不可交互的离屏行副本生成原生拖拽预览。传入设置表面底色的类名；拖拽来自子级手柄时，将行元素传给 `start`；`clear` 与卸载会移除副本。 |
| `CommandText` | 一行命令文本：仅在横向溢出时才获得 Tab 停靠、group 角色与可访问名。 |
| `Modal` | 页面遮罩之上的居中对话框。`tone="warning"` 在标题中显示琥珀色警示图标并去掉正文的额外上边距。 |
| `RiskConfirmation` | 以显式复选框把关的敏感操作确认；可选 children 渲染中间内容，`remember` 额外显示不把关确认按钮的跳过复选框。 |
| `OnboardingSurface` | 首次运行的引导舞台，期间保持应用根节点 inert。 |
| `Tooltip` | 克隆锚点上的悬停文本，可置于右、下、上三个方向；`openOnClick` 为点击阅读者钉住气泡，`focusDelayMs` 延迟键盘弹出。 |
| `HoverCard` | 指针可停留、可选中的悬停预览；可选带复制按钮。紧凑卡片支持 `side`（默认 `end` 或 `start`）、`gap` 与 `surface`（默认 `dark` 或跟随应用主题的 `theme`），其定位会钳制在视口内。 |
| `MarqueeText`、`useHoverMarquee` | 静止时以省略号裁切的单行文本，以及驱动它滚动的 hook：把返回的指针处理函数展开到所属行上，指针停在行上时被裁切的文本以 30px/s 移到末尾并停在那里，同时淡出仍遮挡文字的边缘；离开时立即回到起点。`hold` 让文本在没有指针时保持滚动。溢出不超过 8px、触屏指针与放得下的文本都不动；减少动效时直接显示末尾。 |
| `ImageLightbox` | 共享图片浮层，支持焦点恢复与 Esc 关闭。 |
| `Toast` | 顶部居中的瞬时横幅，保持时长由所有者的 `holdMs` 决定。 |
| `JsonTree`、`JsonBlock` | 只读 JSON 查看。 |
| `MarkdownText`、`MarkdownDelegateProvider`、`CodeBlock` | 不可信 GFM 与 TeX 数学、owner 委托的 HTTP(S) 导航，以及高亮代码。`CodeBlock` 可通过 `lineNumbers` 开启行号；复制的源码不含行号栏，`contentRef` 则向需要把稳定源码包装节点用作滚动区的 owner 提供该节点。每条源码行在三个渲染分支里都是一个 `span.line`，支持悬停的指针落在哪一行，该行就整行加上交互底色——只改背景，因此选择、复制与行号计数器都不受影响；`prefers-reduced-motion` 下取消淡入。键盘停靠点仍只有 `pre` 一个，而不是逐行一个：一行不是控件，几百行的代码块否则会把读者的整段 Tab 走位耗在这一块里。调用方提供自己的语言与复制工具栏时，设置 `showHeader={false}`。 |
| `TerminalBlock`、`ReadBlock`、`DiffBlock`、`SearchBlock`、`WebBlock` | 与各类工具结果意图对应的 agent 输出卡片。 |
| `useClipboardCopy` | 复制当前文本并显示一秒成功反馈，阻止写入期间及成功反馈期间的重复操作，卸载时清除重置计时器；迟到的写入结果不会更新已卸载控件。 |
| `FailureNotice`、`useRetryNotice`、`RetryLabel` | 带「重试」动作的内联失败提示：`useRetryNotice` 在重试之间持有一条失败消息并在成功或新尝试时清除，`RetryLabel` 渲染带 busy 与 failed 状态的标签，`FailureNotice` 用 `alert` 角色和可选详情子内容包装两者。 |
| `UserMessageBubble` | 用户消息的背景、圆角、内容内边距、字体与换行规则。传入 `fit` 后，气泡贴合文字、行内标签和引用标签排版后最宽的一行，并保留缩进、制表符与连续空格。超过 12,000 个 UTF-16 码元的文本用一个 Range 整段测量。`UserMessageBubble.Group` 在同一帧内先测量所有受影响的气泡，再统一平移。接收原生 div props；行对齐、宽度、内容和操作由调用方拥有。 |
| `QuotePreview` | 单条引文：引号标记、限宽文本、复制控件，以及持有方指明来源时的跳转控件。持有方提供摘要时，正文与浮层都改用摘要；提供移除动作时，引号标记变成整条引文的移除控件。被裁切的引文在悬停时展开全文。 |
| `SettingsForm`、`SettingsValueField`、`SettingsSecretField` | 基于 `SettingsFormModel` 的分阶段配置表单：字段如实报告读者输入，保存是草稿变成文档变更的唯一入口。 |
| `icons/*`、`QilinSeal`、`ReferenceIcon`、`LinkIcon` | 字形与品牌标识，包含评审评论与变更文件使用的 `IconEyeOutlineRegular` 与 `IconFilesDiffOutlineRegular`。`LinkIcon` 用于 14px 的可点击链接分类及已知站点标记。 |
| `FileTypeIcon`、`classifyFileType`、`fileExtension` | 按类别着色的 28px 文件或文件夹图形，以及它背后共享的不区分大小写文件名映射。代码与配置文件使用细分的全彩技术图形；链接前置图形使用 `LinkIcon`，图片内容使用图片预览。 |
| `InlineEditor` | 面向排队消息与目标等短草稿的自动聚焦多行行内编辑器。高度随文字增长、宽度自适应，到六行后滚动；Enter 保存，Shift+Enter 换行，IME 组合期间的 Enter 不生效，Escape 取消。调用方提供本地化的 `label`，并在抬升表面上重绑滚动条。 |

有四组容易混淆：

- **`Tag` 与 `Pill`。** 11px 胶囊尺寸的只读徽章用 `Tag`；胶囊可选中（`active` 与 `onClick`，视图切换与筛选器就是这样用的），或者必须落在 24px 文本行上时用 `Pill`——`TerminalBlock` 把退出状态渲染成静态 `Pill` 正是后一种情况。这里尺寸和是否可交互同样是判据，两者不可互换。
- **`Pill` 与 `SegmentedControl`。** 一排 `Pill` 是一组彼此独立的筹码——每个自己切换，可以同时有多个处于激活态。`SegmentedControl` 是若干互斥模式中的一个选择，画成带单个指示块的 tablist，并自带页签键盘模式（方向键在分段间走位，只有选中的那个位于 Tab 序列中）。
- **`DisclosureRow` 与卡片。** 该行以固定 24px 把标题与内容左右排列。把名称叠在描述之上的卡片是另一种布局，属于功能包——`ui-settings-plugins` 的 `PluginCard` 是先例，并记录了原因。
- **`FoldToggle` 与对外导出面。** 它是包内组件，未导出；输出卡片用它做头尾折叠。

需求确实特殊时，在自己的包里写自己的组件没有问题。不可以的是复制这里已有的控件——而当第二个包需要同一个控件时，它就该住进本包（[决定](../../../.agents/notes/implemented/architecture/2026-09-05-shared-client-control-primitives.zh.md)）。

### 控件与图标

上面的目录说明每个导出的用途；本节讲 props 本身看不出来的行为。`ic_ds_*` 图标集填充行内图标 slot，`QilinSeal` 印章是品牌标记。上游字重后缀图标名（`Icon*OutlineRegular`、`Icon*OutlineMedium`）按兼容别名解析到尺寸就近的同名字形，本集没有的两个名字（Users、WorkspaceTree）原样移植上游字形，使引用 `@deepseek-ai/dsh-client-ui-primitives` 的 dsh 社区插件可以正常渲染。`FileTypeIcon` 渲染传统的 28px Excel、folder、HTML、image、Markdown、generic、PDF、PPT、video 与 Word 图形，并为现有 48 个代码和配置类别使用导入的方形技术图形。该导入只替换图形：资源包中额外的类别不会扩展 `CodeFileType`。`classifyFileType` 按完整文件名、前缀、后缀、可选项目上下文、扩展名的顺序匹配；React 文件名优先于 TypeScript/JavaScript，Angular 后缀优先于基础扩展名，只有传入的项目文件包含带 `flutter:` 的 `pubspec.yaml` 时 Dart 文件才使用 Flutter。Markdown 与 SVG 仍分别使用传统 Markdown 与图片图形。办公文件映射包含 XLSM/Numbers 的表格图标、KEY 的幻灯片图标，以及 RTF/ODT/Pages 的文档图标。`fileExtension` 为相邻元数据 label 暴露同一套 basename 与最终点号解析。传统图形使用实色分类底板、白色标记和半透明白色折角；通用文件使用灰色底板与较深灰色折角。调用方可通过 `--qilin-file-type-icon-color` 覆盖底板颜色。全彩技术图形是明确例外，会保留其内嵌调色板。所有图形都是装饰性的，不自带 label。`LinkIcon` 仍是可点击产物链接较小的前置图形——地球、文件夹、代码、图片、文档或纸张，`url` 链接的 `href` 指向已知站点时则改用该站点自己的标记——转写内容常引用的开发者站点（GitHub、GitLab、npm、PyPI、Stack Overflow、MDN、Wikipedia、Hacker News、YouTube、X、Bilibili、知乎、掘金、CSDN），以及主流搜索、视频、社交、购物与参考资料站点（Google、百度、DuckDuckGo、TikTok、Netflix、Spotify、Facebook、Instagram、Reddit、Telegram、WhatsApp、微信、QQ、微博、淘宝、速卖通、eBay、Quora、V2EX、Apple）——`classifyLinkPath` 把共享文件类型折叠进原有六类词汇。`ConnectionIndicator` 可渲染警告色的断联操作（常驻重试图形指明重试动作，断联文案由持有方提供）、spinner 加一至三个点以独立于 retry 时序的 500ms 节奏推进的连接中状态，或成功色的恢复状态。点击任一警告状态都会请求立即重连；没有任何悬停交互会改变文案。药丸出现时淡入、卸载前淡出 150ms，宽度随当前 label 自适应。它的持有方提供可见性、恢复驻留时间、本地化 label 与立即重连回调；该原语不使用原生 title tooltip。`useAnchoredPosition` 把 portal 到 body 的定宽面板锚定到可视视口——滚动、尺寸变化、浏览器缩放和软键盘都会在绘制前重新摆放——并以 `--qilin-anchored-max-width`/`--qilin-anchored-max-height` 发布面板尺寸上限，同时镜像旧的 `--dsh-` 名称供仍读取它们的样式表使用；`useAnchoredMaxHeight` 让底部锚定浮层始终钳制在视口内。`HoverCard` 通过指针离开宽限期让采用 portal 的预览在跨过锚点间隙时仍可触及，并可通过 `copyText` prop 提供复制按钮。`Toast` 的停留时长由使用方通过 `holdMs` 指定，因为横幅该留多久取决于有多少内容要读；同一个值同时驱动它的卸载定时器与样式表的淡出延迟，两者不可能再错位。`rankByName` 是 `/` 菜单命令源与 skill（技能）源共享的候选排序器：查询必须是名字的不区分大小写的有序子序列；前缀命中排最前，其次按对齐分数，再按来源顺序。 `Menu.autoFocus` 聚焦首个启用项，支持上下方向键与 Home/End 导航，并在 Escape 时聚焦 anchor 内的第一个按钮；操作菜单可显式启用。

<a id="rendering-agent-output"></a>
### 渲染 agent 输出

最近的 `MarkdownDelegateProvider` 提供可选的 `openExternalLink` 和 `openFile` 导航回调。嵌套 Provider 替换外层能力，回调变化无需重新构建 Markdown 即可到达已渲染链接。其 `openFile` 使本地 Markdown 链接在落定后可点击。路径支持百分号转义、`#L24` / `#L24-L30` 片段以及 `:24` / `:24-30` / `:24:5` 后缀；范围定位到起始行，列号会被解析但不作为选中位置，存在片段时不再解析后缀。行号为 0、超出安全整数、范围倒序以及不支持的片段都只打开文件而不选中行；文件名中的字面 `?`、`#` 和数字冒号后缀必须百分号编码。以 `./`、`../` 开头、以斜杠或反斜杠开头（含 UNC）的路径，以及 `C:/work/file.ts` 这类 Windows 盘符路径，优先按路径处理；其余能被绝对 URL 解析器接受的目标仍视为 URL——`index.ts:24`、`Makefile:12` 与 `localhost:3000` 都是链接——因此带数字后缀的裸文件引用应写成 `./index.ts:24`。带反斜杠且无 URL 协议（盘符不算协议）的目标，在自身不含 `/`、或反斜杠后紧跟字母或数字时视为 Windows 路径；此类路径保留每个反斜杠（包括紧挨标点的那个），同时仍解码字符引用，因此 `D:\repo\.github` 不会被读成转义的 `.`。悬停提示使用解码后的路径，并在标签为空时提供可访问名称。回调接收解码后的路径和可选行号，渲染器保留标签并显示文件图标。不传回调时，本地链接仍为文本。查询串、格式错误的转义、普通 URL 及控制字符不会传给文件打开器。

`MarkdownText` 渲染不可信的 GFM 与 TeX 公式、阻止不安全的链接与图片，并可把已解析的文件提及转换为显式控件。复制位于同一个 `MarkdownText` 文档内且包含已渲染公式的选区时，每个完整公式会以 TeX 源码同时写入剪贴板的纯文本和 HTML 格式，行内公式用 `$…$` 包裹，展示公式用 `$$…$$` 包裹。删除线需要 `~~`；单个 `~`（如 `10~20`）保持字面文本。外层 `MarkdownDelegateProvider` 会接收普通点击产生的已净化 HTTP(S) URL；带修饰键的点击和 Provider 外的链接保留原生外部 anchor 行为。当 owner 传入 `pathImages` 词表时，本地媒体路径的图片目标只在落定渲染阶段重写为可展示 URL（与 file mentions 相同的流式门）；不传词表时本地目标保持惰性 alt 文本。当段落中还有文字或其他内容时，独占一行源码的图片单独占一行，因此写在下一行源码的图注位于图片下方，软换行和硬换行都是如此；同段中位于这种图片上方或下方的文字与图片相距 8px（紧凑 Markdown 中为 2px），从第二张这样的图片起与前面的内容相距 16px（紧凑 Markdown 中为 4px）。其他图片保持行内排版。加载或解码失败后，图片替换为作者的 alt 文本；alt 为空时显示原始目标路径；`fileImages` 还提供本地化的失败提示前缀。图片源变化后可重新加载。每张已挂载的图片还会在重写后的非 data、非 blob URL 上追加 `load` 查询参数，因为浏览器在同一文档内会复用同 URL 的图片（即使响应带 `no-store`）；因此被覆盖文件的新渲染图片加载的是当前字节。回复流式输出时，它冻结已完成的块、按已完成行推进顶层未闭合 fence，并从保存的 Shiki grammar state 为该 fence 增量高亮。已完成的 token 行进入固定大小的 React 分组，后续分片只 reconcile 正在增长的分组；最终全量解析解决跨文档语法时，未变化的 fence 会保留该 DOM。`TerminalBlock`、`ReadBlock`、`DiffBlock`、`SearchBlock` 与 `WebBlock` 把对应的工具结果意图渲染为带复制控件、溢出处理及适用时 ANSI 处理的卡片。`WebBlock` 把带图片的搜索来源画成缩略图网格；每个图块加载 HTTP(S) 缩略图或原图，加载失败时回退到替代文本，并链接到来源页。`webImagePreviews` 为卡片之外的预览列出每个图块加载的地址与标题。 `DiffBlock` 用错误 token 标记删除行、用成功 token 标记新增行，并各叠加同色 8% 的底色；两侧都按改动文件自己的语言经共享惰性高亮器上色，未知语言保持纯文本，语法包稍后加载完成时同一批行原地重渲染。折叠的头尾两段同样保留颜色与 token。`JsonTree` 与 `JsonBlock` 以只读方式检查 JSON 值；`projectUserText` 把已发送的用户文本投影为行内普通文本段与引用 chip，供消息气泡和排队行使用，并把识别到的凭据画成掩码，优先于与它共享文本的每一类引用装饰。凭据指提供方密钥或令牌前缀、JSON Web Token、私钥块、带凭据地址的口令，其格式见 `src/credential-formats.ts`。只有显示改变——日志文本、复制内容与模型输入保持原拼写，名字本身是密钥的 `@name` token 也不会把密钥原样渲染。`UserTextSecretLabels` 提供逐值显示控件；不传时（如队列预览与 goal 命令回显）保持遮住。同一投影在调用方提供引文文案时把 blockquote 段落渲染为一个引文界面：引文按字面打印，其中的引用 token 不会装饰，凭据仍保持遮蔽。`quoteInsertionOf` 把选区序列化回该形式并带上 `qilin-quote:` 来源标记，输入框与转写因此共用一套扫描器而不是两套。 传入 `UserTextReferences` 时，文件和 skill 引用成为支持键盘操作的预览按钮，复用正文文件链接的悬停和聚焦样式；第一次指针点击可以打开预览，后续点击和已有选区保留原生选择行为。键盘激活在存在选区时仍可打开预览。```` ```mermaid ```` 围栏经懒加载的库以严格安全模式渲染；净化后的 SVG 保留几何、文本、渐变与类名，脚本、事件处理器、`foreignObject` 和 `javascript:` URL 一律剥离，点击或 Enter/Space 在模态中放大显示图示，点击遮罩关闭。渲染被拒时，围栏源码及其复制控件上方显示前几行错误。

`MarkdownText` 默认为 `variant="body"`。次级内容使用 `variant="compact"`：其 13px 字号与 20px 行高跟随内容字号设置，各级标题保持同一字号并使用 600 字重，段落与列表采用更紧凑的间距。正文、链接和代码均保持 tertiary 颜色，以点状下划线区分链接。代码标题栏随代码块滚动。表格和公式仍然启用，使用周围文字的字号，并在可用宽度内横向滚动。两个变体共享解析器与流式缓存。

`DiffBlock` 按行比较新旧内容。它显示实际增删行及两侧最多三行中性上下文，用 `⋯` 分隔远距离改动，摘要和底部统计都不计入共享上下文。若一个片段需要超过 256 次行新增或删除，则停止精确比较；该片段按完整新旧内容显示和统计为粗粒度替换，包含共享行。复制包含完整显示 diff 及其前缀。末尾换行视为行终止符；仅末尾换行不同不会显示为改动。

`JsonTree` 把折叠字符串限制为 `collapsedStringLines` 行（默认三行）。展开后显示原始文本、保留同级逗号，并限制在窗口与外层滚动容器内；尺寸变化和祖先滚动事件会更新此限制。行复制反馈独立于 JSON 值渲染更新；尚未完成的剪贴板写入不会更新另一行或已卸载的树。

`ImageLightbox` 是共享原图浮层，支持焦点恢复与 Esc 关闭。与 `Modal` 相同，其遮罩不覆盖 Windows 顶栏，关闭按钮位于顶栏下方 20px。包内缩略图渲染器由调用方提供加载及失败文案。`HoverCard.inline` 使文件链接保持在文本流内，并使用共享菜单材质、键盘可见焦点，并定位在锚点下方而不遮挡锚点；`above` 改为优先放在上方，在优先的一侧放不下时使用空间更大的一侧。即使焦点位于其他位置，Esc 也会关闭已打开的缩略图；后续 Esc 按键继续传给 owner。`MarkdownDelegateProvider.fileImages` 提供已解码路径解析器与完整图片文案：消息落定后的图片链接支持悬停预览，独立图片支持点击放大。仅包含图片的链接保留单一导航目标。解析器仅恢复完整、未转义、独立成段且带明确图片扩展名的含裸空格本地图片引用；代码与有歧义的目标保持原文。

### 本地化文案

这些原子组件无法读取应用 locale，因此每段面向用户的文案都必须通过 label prop 提供。`HoverCard`、`TerminalBlock`、`JsonTree`、`CodeBlock`、`MarkdownText`、`JsonBlock`、`ConnectionIndicator`、`Modal`、`DiffBlock`、`ReadBlock`、`SearchBlock` 与 `WebBlock` 接收完整的本地化 label。本包不拥有语言回退；遗漏会导致类型检查失败，各功能会把带类型的 `t` 席位映射到 primitive 的 label 接口。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节——点击展开</summary>

本包只做一件事：提供零 cordis、零 slot 知识、仅经 `--qilin-*` token 设置样式的纯 React 原子组件，而所有功能专属的关注点（locale、会话数据、组合）都留在拼装它们的插件中。

### 源码地图

| 文件 | 职责 |
|---|---|
| [`src/index.ts`](src/index.ts) | 原子组件公开导出 |
| [`src/markdown/`](src/markdown/) | Markdown 与数学公式流水线：micromark 解析、KaTeX 排版、增量流式渲染器、`CodeBlock`/`JsonBlock` |
| [`src/TerminalBlock.tsx`](src/TerminalBlock.tsx) | ANSI 转义解析（`anser`）与终端卡片渲染 |
| [`src/CommandText.tsx`](src/CommandText.tsx) | 单行命令的横向滚动区，以及仅在溢出时出现的可访问名 |
| [`src/settings-form/`](src/settings-form/) | 分阶段配置表单、其字段控件，以及背后的草稿/写入模型 |
| [`src/ReadBlock.tsx`](src/ReadBlock.tsx) / [`src/DiffBlock.tsx`](src/DiffBlock.tsx) | 读取与差异卡片 |
| [`src/SearchBlock.tsx`](src/SearchBlock.tsx) / [`src/WebBlock.tsx`](src/WebBlock.tsx) | 搜索与网页检索卡片 |
| [`src/icons/`](src/icons/) | `ic_ds_*` 字形组件与品牌标记 |
| [`src/quote-text.ts`](src/quote-text.ts) / [`src/QuotePreview.tsx`](src/QuotePreview.tsx) | 已发送用户文本引文的双向实现：blockquote 扫描与解码、`qilin-quote:` 来源标记、输入框手势调用的插入序列化，以及带复制与跳转控件的引文界面 |
| [`src/markdown/range-to-markdown.ts`](src/markdown/range-to-markdown.ts) | 支撑 `MarkdownDelegateProvider.selectionRef` 的 DOM 选区到 Markdown 序列化器：从渲染树恢复原始链接目标、围栏 info string、列表标记、表头与 TeX 公式，供选区引用使用 |
| [`src/credential-formats.ts`](src/credential-formats.ts) / [`src/format-tables.ts`](src/format-tables.ts) / [`src/credential-scanner.ts`](src/credential-scanner.ts) / [`src/credential-masks.ts`](src/credential-masks.ts) / [`src/SecretText.tsx`](src/SecretText.tsx) | `projectUserText` 背后的凭据格式、由其派生的查表、扫描、掩码形态，、带显示控件的掩码文本段，以及模型设置页用于 API 密钥的可编辑掩码输入（[`src/SecretInput.tsx`](src/SecretInput.tsx)） |
| [`src/useAnchoredPosition.ts`](src/useAnchoredPosition.ts) / [`src/useAnchoredMaxHeight.ts`](src/useAnchoredMaxHeight.ts) | 浮动面板与浮层几何钩子 |
| [`src/input-modality.ts`](src/input-modality.ts) | 发布在 `<html>` 上的全文档输入模态 |
| [`src/motion.ts`](src/motion.ts) | 共享的 `prefersReducedMotion()` 查询：本包动画与工作区行在开始运动前都会询问它 |

<a id="input-modality"></a>
### 输入模态

[`input-modality.ts`](src/input-modality.ts) 为 tooltip 追踪输入，并把 `data-input-modality` 发布到 `<html>` 上，供菜单和侧栏读取。指针模态下，当前聚焦的控件带有 `data-qilin-pointer-focus`，供 [ui-theme 的焦点样式](../ui-theme/README.zh.md#understand-the-implementation)读取。`pointerModality()` 在指针输入后为 true，在任意按键（包括 IME 组合键）后为 false；`Tooltip` 用它决定焦点是否可以弹出气泡。已发布属性保持 `pointer`，直到出现非组合的导航键（Tab、方向键、Home/End、PageUp/PageDown），或者非组合按键后焦点移动到另一个控件。重新聚焦同一控件不会恢复键盘模态。指针输入、IME 组合键与窗口失焦都会清掉待决按键；没有待决按键的焦点变化不改变模态。这些 listener 与文档同生命周期；Node 导入不安装任何 listener。焦点变化规则观察的是暴露给 window 的事件；组件在 shadow root 内自有的导航不会暴露这些事件。

### 流式 Markdown

回复流式输出期间，`MarkdownText` 增量解析：除末尾两个块外全部冻结为缓存的 React 元素，每个分片只重新解析其后的源文本尾部，因此每分片的工作量跟随尾部而非整个回复。末尾的顶层未闭合 fence 会保留已解析的 code node，只把最后一个已完成行与当前未完成行交给同一套 GFM grammar；闭合 fence 或有歧义的解析会回到普通尾部路径。高亮同样从保存的 Shiki grammar state 续接，并只发布新完成行与可变尾部。`CodeBlock` 把已完成行封入固定大小的 React 分组、复用更早的分组，并在代码与语言未变化时跨定稿保留整棵高亮树。定稿时的全量解析仍会解析跨过冻结边界的引用。

### 几何与溢出

输出卡片共享同一套几何模型：`white-space: pre` 并横向滚动，让按列对齐的内容保持对齐；超过 `maxLines`（默认 16）时折叠为头部切片加尾部切片，由展开按钮控制，长正文不会撑高卡片。`TerminalBlock` 用 `CommandText` 让每条作者写的命令行都可选中、可横向滚动；提示符与状态保持固定。`background` 默认为 false，透传调用的后台标志。后台调用的 `running` 表示启动调用进度：Start 显示该指示，回执使 `running` 变为 false，命令保持静态且不显示状态点或辅助标签。后台调用不显示输出、空输出提示、退出状态 pill 或输出 Copy 控件。只有横向溢出的文本才以具名 group 进入 Tab 顺序，名称取自 owner 本地化的 `commandLine(line)`。`TerminalBlock` 把 ANSI 解析为 React span，并带逐行列缓冲处理光标移动，遵循行内擦除、制表位与字符宽度。

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

以下页面说明这些原子组件在客户端技术栈与设计系统中的位置。

- [ui-renderer](../ui-renderer/README.zh.md)——挂载组装后应用并绑定 slot 数据的 React 渲染器。
- [ui-tool](../ui-tool/README.zh.md)——拼装这些输出卡片的工具调用展示层。
- [ui-conversation](../ui-conversation/README.zh.md)——渲染 Markdown 回复与工具卡片的聊天界面。
- [ui-theme](../ui-theme/README.zh.md)——这些原子组件样式所依赖的 `--qilin-*` token 体系。
- [Web 样式](../../../docs/web-styling.zh.md)——Web 客户端组件的权威样式规则。

-----

<a id="model-experience"></a>
## 模型体验

无。该包是浏览器端 UI 插件层，不注册任何面向模型的内容。

#### KV Cache 影响

无；该包既不组装也不发送提供方请求。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>


这些限制说明原子组件在边缘情况下的行为；它们是当前包约束，不是组件路线图。

- **Diff 搜索有上限，输入处理仍为线性**：编辑距离上限使大量改动的片段采用粗粒度替换，不再精确对齐。规范化、回退行及复制内容仍随输入大小增长；高度限制只约束可见行数，不限制这些分配。
- **已知站点标记是固定列表**：只有列名的主机解析为自己的标记，其余外部主机仍使用地球；要识别任意站点需要通过网络抓取它的图标。
- **流式期间跨边界引用解析被推迟**：定义落在增量冻结边界另一侧的引用式链接或脚注，在回复流式输出期间渲染为字面文本；定稿时的全量解析会将其解析。
- **超长行不着色**：1,000 个 UTF-16 单元及以上的源码行在所有高亮面中渲染为单个纯文本 run，因为 TextMate 的扫描成本随行长超线性增长，一条生成出来的长行足以阻塞页面数秒。语法状态会跳过该行，因此在其上开启或结束的注释或模板字符串会让下一行着色错误。

- **长高亮 fence 会保留完整 token DOM**：流式路径避免重新解析、重新 tokenize 和 reconcile 已完成前缀，但不会丢弃旧颜色或虚拟化 token span。因此最终 DOM 数量仍随 fence 的 token 数增长；嵌套／容器内 fence 与病态的单个超长行仍走通用尾部路径。
- **Perl 匹配规则在本地打了补丁**：Perl 语法加载时，其裸 `/…/` 匹配规则也会在 `,`、`!`、`=`、`=>` 之后以及 `split`、`grep`、`and`、`or`、`not`、`return`、`while` 和 `until` 之后开始，因为内置规则会把 `split /^---\s*$/m, $text` 这类模式当作代码，并将其余源码着色为字符串。这些词以及 `if`/`unless` 仅在前面没有标识符字符、前缀符号（sigil）、`>`、`:` 或 `-` 时才生效，因此 `$split / 2` 和 `$obj->return / 2` 是除法。其他位置的 `/`（例如在 `?`、`[` 或 `print` 之后）仍按除法读取。上游 [textmate/perl.tmbundle](https://github.com/textmate/perl.tmbundle) 语法有同样的规则。若依赖升级改变了该规则，加载语法会抛错，Perl 代码以纯文本显示。
- **公式仅在单个 Markdown 文档内复制为 TeX**：超出其 `MarkdownText` 根节点的选区（例如从用户消息延伸到回复）沿用浏览器原生复制，会将 KaTeX 隐藏的 MathML 文本与可见字形拼接在一起。在单个文档内，非公式内容的纯文本取自 `innerText`，因此与原生复制一样，会包含代码块语言标签和复制按钮文本。
- **字形级图标是重新绘制的近似版本**：鱼形标志与闪光标记来自字体字形，而本地设计数据无法导出其矢量几何；在获得精确导出路径前，使用手工重建版本代替。
- **`Pill` 与 `Input` 没有设计来源**：两个原子组件均自行定义；与其相似的侧边栏搜索字段和视图标签条由消费方组合，不是这些原子组件。
- **`StateDot` 没有 `Active` 变体**：支持的状态为 done、warning、ongoing、error 和 idle。
- **凭据脱敏只识别已公布格式**：自由形式口令、`name=value` 赋值与未登记前缀都保持原样，故投影从不猜测某个值是否敏感；扩展识别就是在 `src/credential-formats.ts` 里加一行。扫描按前缀剪枝且线性：一条只含字面量的 alternation 找出每个格式可能的起点，typed 字符类表把 run 测量变成有界比较，run 终点、下一个数字与下一个密钥块 `END` 行按文本各记忆一次。掩码复用同一段共享标记字符串，私钥块正文与页脚的搜索都限于区间内，故掩码代价随区间长度。
- **面向用户的文案必须由渲染点提供**：这些原子组件是 zero-Kylin 的，拿不到 `ctx.locale`；各功能必须通过原子组件的带类型 prop 提供完整本地化 label（见[决策](../../../.agents/notes/implemented/architecture/2026-08-23-locale-owned-client-ui-copy.zh.md)）。
- **`TerminalBlock` 不是终端模拟器**：它渲染已结束或仍在运行的命令输出，而不是交互式会话：SGR 颜色、回车、退格、行内擦除、制表位与字符宽度会被遵循；绝对光标定位、清屏与备用屏幕序列会被剥离。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者的工作上下文——点击展开</summary>

无。

</details>
