---
description: "qilin Web 客户端的主题、字号与字体设置：--qilin-* token 样式表、ThemeRuntime 状态、「通用」设置字体行与插件前引导。"
kind: "package-reference"
---

# @qilin-agent/client-ui-theme

[English](README.md) | 中文

## 概述

`qilin-client-ui-theme` 让 Web GUI 用户在设置中选择 `light`、`dark` 或 `system`，在组合提供多套配色时选择配色包，并分别设置正文、代码与侧栏终端的字体和字号。回环客户端把这些值存入 `ui-theme` 设置命名空间，本地提供方默认将其持久化到 `$QILIN_HOME/settings.yaml`。插件通过 `prefers-color-scheme` 解析 `system` 并发布不可变的 `ThemeSnapshot`；ui-layout 把每份快照应用到 document。本包还提供 `--qilin-*` token 样式表，并注入同步引导，使所选调色板、字号与字体在外壳加载前生效。第三方主题可通过 `ctx.theme` 注册别名 token 覆盖；插件也可注册可选配色包，叠加在用户的浅色/深色选择之上。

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

用户从设置（「通用」分区）的各行中切换配色方案、配色包与正文排版；在回环浏览器上，这些选择都会跨重启持久化。功能插件通过 `ctx.theme` 消费当前快照，并在 CSS 中读取 `--qilin-*` token；它们不自行管理主题状态。

### 排版

插件在「通用」分区注册外观偏好方块与正文字号步进器。步进器之后有一个「更多字体设置」按钮，展开其下方区域——每次打开设置都保持折叠——内含正文、代码、侧栏终端三个角色的字体行，以及代码与终端字号步进器。明/暗/跟随系统的选择由账户菜单负责，两者共用同一服务。正文字号步进器接受 10 至 22 px 的整数，默认值为 14 px。它以相同增量调整会话标题与基础文本，包括用户气泡与 composer 草稿；流内行的标题、摘要与表格跟随比正文低一档的字号，小号文本保持固定字号。代码步进器（10–16 px，默认 11）设定代码块字号；行内代码大 1 px，小号工具输出变体使用相同字号。终端步进器（10–20 px，默认 13）设定侧栏终端的单元字号；变更后保留 shell 与输出并重新 fitting 网格。每次通过的变更都经 Host settings API 写入。连续快速变更按操作顺序携带命名空间 revision 串行写入，最新写入被拒时重新加载持久值。非 loopback 页面把这些选择都保留在进程内。

表面密度是外观中的独立选项——紧凑、标准或宽松——持久化在同一命名空间的 `density` 字段里。它会发布 `body[data-qilin-density]`，token 表由此派生 `--qilin-density-gap`、`--qilin-density-control-height` 与 `--qilin-density-font-delta`；组件以标准值作为回退读取，因此尚未迁移的表面保持现有布局。

Desktop 的固定快捷键 `Cmd`/`Ctrl` + `+`（或 `=`）和 `Cmd`/`Ctrl` + `-` 会一起增减正文、代码与终端字号各 1 px，各自不超过自身的取值区间。两个操作显示在快捷键参考中，并在主页面及其文本输入框内生效；终端输入保留自身的按键处理。Web 保留浏览器的缩放快捷键。

### 字体

三行分别独立设置正文字体（界面与会话正文）、代码字体（代码块、行内代码及其他 `--ds-font-family-code` 文本）与侧栏终端字体。每个输入框接受逗号分隔的字体族名，失焦或回车提交；留空恢复内建字表。服务会规范化每个列表——丢弃引号、反斜杠、尖括号与控制字符，除 CSS 通用族外每个名字加双引号——并存入 `textFontFamily`、`codeFontFamily` 或 `terminalFontFamily`。用户字表排在该角色内建字表之前，机器上缺失的字体回退到默认。输入框接受任何已安装字体名；它不枚举本机字体。

### 配色包

配色包是一组命名的 `--qilin-*` 别名 token，叠加在用户选定的明暗方案之上，因此 `light`、`dark` 与 `system` 仍是用户的选择，而同一产品可以提供多套调色。插件用 `ctx.theme.registerSkin({ id, label, tokens })` 注册配色包；每个 token 都要写明两套方案，`label` 是提供方自有的多语言文本，按活动语言链解析。已注册的配色包在两套及以上时列在外观行的三宫格下方——只有一套时它是产品自己的调色，没有可选项——`setSkin` 把选择写入 `ui-theme` 命名空间的 `skin` 字段。若当前组合没有注册选中的提供方（例如插件被禁用），生效值回落到底色调色板，而持久值保留，重新启用后即恢复用户的选择。配色包叠加在显式的 `ctx.theme.overrideTokens` 层之下，部署强制覆盖的 token 仍然优先。

### 注册主题

组合可以通过 `ctx.theme` 注册带别名 token 覆盖的第三方主题 id；覆盖层按注册顺序折入活动快照的 token 中。移除其中一个绝不会覆盖最后一个持久化的内置偏好。第三方主题 id 仍是进程内扩展，不会跨越内置 settings schema。组件经渲染器绑定的 `useTheme` 标准 prop 获得活动主题快照——主题可观察对象上的 selector 钩子，因此换皮肤或密度时读取方无需额外订阅布线即可重渲染；本包还与其他偏好默认值一起导出 `DEFAULT_DENSITY`。别名层携带随皮肤自适应的模块与卡片表面 token，如 `--qilin-alias-bg-module-platform`、`--qilin-alias-card-fill` 与 `--qilin-alias-card-fill-hover`，各内置皮肤将其解析为自己的静态值。

### 插件前调色板

当主机组合包含 HTTP 服务器时，宿主侧会把已注册的 `ui-theme` 设置或 schema 默认值嵌入每份 index 响应。配色包提供方的宿主侧会把画布底色注册到 Host 的 `themeBoot` 注册表，因此选中配色的底色在浏览器插件加载之前就已生效。head CSS 会在任何脚本运行前选择文档画布的配色方案，其中 `system` 偏好使用 `prefers-color-scheme` 查询；随后，body 脚本会在加载页面和应用脚本之前设置 `body[data-ds-dark-theme]`、`body[data-qilin-density]`、`--qilin-content-font-size`、`--qilin-code-font-size`、`--qilin-terminal-font-size` 以及每个非空的 `--qilin-font-family-<role>` 字表，因此首帧绘制就采用所选调色板、密度与正文、代码字号，且 `ThemeRuntime` 从已保存的字号、字体与密度出发，而不是先渲染默认值。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节——点击展开</summary>

服务拥有主题、配色包、字号与字体状态并发布快照。ui-layout 呈现器应用这些快照，token 样式表则拥有颜色与会话文本尺度。

### 样式表

`src/styles/` 下有七张样式表，由 ui-theme 的动态客户端 entry 依次导入：`base.css`、`corner-shape.css`、`design-platform.css`、`focus.css`、`scrollbar.css`、`gradient-shadow-text.css` 与 `shiki.css`。`base.css` 拥有间距、字号与圆角标尺以及三个 `body[data-qilin-density]` 块；`design-platform.css` 拥有强调色静态值与别名。`tests/tokens-v1.client.spec.ts` 锁定标尺取值，并断言两组强调色相对各自底色的对比度不低于 4.5:1。客户端 bundle 将其编译并注入为插件持有的全局样式，因此卸载与 HMR 会随 ui-theme 一同移除。`scrollbar.css` 是 `--qilin-alias-scrollbar-*` token 的唯一消费方，必须排在声明这些 token 的 `design-platform.css` 之后。

`design-platform.css` 承载组件样式读取的 `--qilin-*` token。`dsw-compat.css` 将 dsh 时代的 `--dsw-*` 词汇保留为只读别名，供已安装的 dsh 时代插件样式表使用：每条别名都解析到生效中的 `--qilin-*` token，而主题、配色包与覆盖层里以 `--dsw-*` 拼写提供的 token 名称会在注册时规范化到对应的 `--qilin-*` 目标。每个名字都解析到方案块已经拥有的 token，因此调色板变更仍只有一处；需要按明暗取值的条目——第四级背景层、文件 diff 调色板、done 状态与 violet 静态色——与同类条目一起放在明暗两个块里。两条机检门把词汇表封闭起来：`tests/compat-alias-resolution.client.spec.ts` 要求每条 compat 别名都能解析且不留白名单；`tests/token-resolution.client.spec.ts` 拒绝客户端源码中任何既无 fallback 又无定义的 `var()`，其解析来源包括主题表、组件表、客户端程序注入的 token，以及唯一一份具名 vendor 清单（pdf.js 的 `--min-font-size`）。

[`focus.css`](src/styles/focus.css) 为 `:focus-visible` 提供兜底声明，通过 `var(--qilin-focus-ring-color, var(--qilin-alias-state-business-primary))` 指名环色、通过 `--qilin-focus-ring-width` 指名标准宽度，但从不指名 outline 样式——自行禁用 outline 的控件保持不绘制，未声明环的控件保持标准几何而不是 Chromium 的 `auto 1px`。两套调色板都把该蓝色解析为一致取值；组件 outline 与 focus-ring 阴影使用同一颜色表达式，包括绘制在后代与伪元素上的环。`--qilin-focus-ring-width`（2px）是标准宽度；稠密表格与工具栏可以保留 1px，偏移量仍由组件自己决定。

指针模态下，主题只在被标记 `data-qilin-pointer-focus` 的当前聚焦控件上匹配 `:focus-visible:not(:read-write)`，将环色设为透明。切换输入模态不会让这条规则重算整页样式。后代与伪元素继承该值；该规则不清除 `box-shadow`，因此 elevation 与选中态边框不受环可见性影响。匹配 `:read-write` 的可编辑文本控件在点击时保留自己的焦点反馈。[输入模态](../ui-primitives/README.zh.md#input-modality)决定键盘焦点样式何时恢复；它不会移动 DOM 焦点。

`base.css` 只抑制被[primitive 焦点助手](../ui-primitives/README.zh.md)标记 `data-dsh-automatic-focus` 的聚焦元素 outline；普通键盘焦点样式、边框、阴影与错误状态保持不变。

`corner-shape.css` 平滑所有圆角：在 `@supports (corner-shape: superellipse(1.5))` 内定义 `--qilin-corner-shape` 并把 `--qilin-corner-radius-scale` 提高到 `1.3889`（`1 / 0.72`），再通过通配选择器把形状应用到所有元素及其 `::before`/`::after`，因此不支持 `corner-shape` 的引擎保持普通圆弧。圆角令牌写成普通圆形尺寸并乘以该比例，守卫之外该比例保持 `1`；组件内的字面半径使用 `calc(Npx * var(--qilin-corner-radius-scale, 1))`，3px 及以下的绘制细节保留原始像素。正圆形状——`border-radius: 50%` 的圆、`999px` 胶囊，以及缩放后达到元素高度一半的有限半径——因超级椭圆会使其变形，须在所属组件样式表中把 `corner-shape: round` 与半径声明配对；继承了父元素半径的规则还须声明 `corner-shape: inherit`。corner-shape 样式表 spec 跨全部包样式表强制这些配对与继承。

`gradient-shadow-text.css` 从 `--qilin-content-font-size` 派生 `--qilin-content-font-delta`，并以该增量移动 Markdown 标题与基础文本阶梯。它同时在 `body` 上以 `0px` 声明 `--qilin-content-leading`，阶梯里每一档行高都再加这一项，因此呈现器发布的行距调整只移动每档所占的行，不改变尺寸关系。它同时派生低一档变量 `--qilin-content-font-size-secondary`（设置 ≤14 时为设置值 −1，>14 时为设置值 −2；默认设置下为 13px）及配套的 `--qilin-content-font-delta-secondary`，供表格变体与比正文低一档的流内行使用。紧凑的小号文本变体保持固定字号。代码变体（`--qilin-font-markdown-code`、`-code-block`、`-code-block-small`）的字号与行高按 `--qilin-code-font-delta`（`--qilin-code-font-size` 与 11 px 之差）移动。阶梯之外，用户气泡与 composer 草稿直接读取正文档变量对，流内行的标题及摘要读取低一档变量对。该表还持有阴影阶（`--qilin-shadow-lv*`）与 elevation token：`--qilin-elevation-stroke` 经可重绑的 `--qilin-elevation-stroke-color` 画 1px 描边，`--qilin-elevation-panel`/`--qilin-elevation-prominent`/`--qilin-elevation-soft`（输入框专用的更大模糊、更低透明度档）在该描边之下叠一层紧凑柔光，因此高层级表面设 `border: 0`，不再有占布局的轮廓；派生 token 逐元素重声明，使表面对描边色的重绑真实生效。该表为共享菜单材质声明 `--qilin-menu-backdrop-filter`（40 px 模糊、150% 饱和度），`design-platform.css` 为它配上按明暗主题划分的 `--qilin-menu-surface-fill`。

### 滚动条重新绑定

`scrollbar.css` 在 `body` 上把 `--qilin-scrollbar-thumb` 与 `--qilin-scrollbar-thumb-hover` 绑定到 l1 基础表面 token；高层级表面（菜单、浮层、对话框）在自己的容器上把它们重新绑定为 l2 token；这组变量的另一个合法目标是 `transparent`（ui-sidebar 在指针不在栏内时就这样重新绑定自己的列）。WebKit 系浏览器还会读取 `--qilin-scrollbar-width`、`--qilin-scrollbar-thumb-border` 与 `--qilin-scrollbar-track-margin`；滚动表面可以重新绑定它们，以在较窄的可见滑块外保留一条较宽的可拖拽轨道，或让轨道从圆角两端内缩。两条渲染路径在构造上互斥：Firefox 走 `@supports not selector(::-webkit-scrollbar)` 内的标准细滚动条，WebKit 系引擎走伪元素，因此几何与 hover 定制只经由伪元素这条路径生效。

### 偏好持久化

在 loopback 浏览器上，服务先以 schema 默认值立即提供自身，随后加载 `ui-theme` 命名空间，并把每次通过的主题、配色包、密度、字号或字体变更经 Host settings API 写入。收到推送的设置变更时或重连后都会重新拉取该命名空间。自身写入未落定期间，服务会忽略重新拉取的节，早期写入的回显不会回滚更晚的变更；写入落定后服务再采纳持久节。非 loopback 页面不会创建该 Host-backed scope。该持久化边界由 [Host 支撑的偏好笔记](../../../.agents/notes/implemented/bug-fix/2026-08-06-host-backed-web-preferences.zh.md) 拥有。

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

以下页面覆盖布局呈现器、token 消费方与样式规则。

- [ui-layout](../ui-layout/README.zh.md)——应用解析后主题快照的呈现器。
- [ui-sidebar](../ui-sidebar/README.zh.md)——滚动条重新绑定约定的消费方。
- [ui-conversation](../ui-conversation/README.zh.md)——为 composer 席位消费 `--qilin-scrollbar-width` 的消费方。
- [Web 样式](../../../docs/web-styling.zh.md)——Web 客户端组件的权威样式规则。
- [Host 支撑的偏好](../../../.agents/notes/implemented/bug-fix/2026-08-06-host-backed-web-preferences.zh.md)——持久化边界决策。

-----

<a id="model-experience"></a>
## 模型体验

无。该包是浏览器端 UI 插件层，不注册任何面向模型的内容。

#### KV Cache 影响

无；该包既不组装也不发送提供方请求。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>


这些限制定义主题扩展表面与颜色权威；它们是当前包约束。

- **第三方主题是扩展点，不是产品**：注册主题意味着覆盖同名别名变量；目前不会验证一组覆盖是否完整。
- **token 样式表是颜色值的唯一权威来源**：设计系统中缺失的值会有意不补入；一律采用最接近的语义 token，设计负责人批准的新增值须在同一变更中以一个静态尺度层级与一个语义别名的形式进入。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者的工作上下文——点击展开</summary>

无。

</details>
