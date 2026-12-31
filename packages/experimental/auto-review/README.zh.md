---
description: "为 Web 或无头 profile 增加实验性自动模式：审查模型在每次回复的工具调用以 Full access 运行前，对整批调用一起作出判断。"
kind: "package-bundle"
---

# @qilin-agent/experimental-auto-review

[English](README.md) | 中文

## 概述

实验性自动模式在 Web 与无头 profile 中默认关闭。启用后，审查模型会在每次回复的工具调用以 Full access 运行前，对整批调用一起审查。默认情况下，仅包含安全调用的回复跳过审查；审查拒绝任一调用则整条回复都不执行。审查失败时，自动模式只向用户询问一次；无人可问时调用失败。审查模型默认使用当前对话的模型，可通过 `auxiliary-model-auto-review` 行更改。审查会消耗额外 token，并可能放行不安全操作或拒绝有用工作。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [延伸阅读](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与延后工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

### 安装到 profile

在此源码检出中，通过现有 CLI 将包安装到 Web profile：

```sh
pnpm qilin plugin --profile web add ./packages/experimental/auto-review
```

CLI 会在需要时初始化 profile，并把本包声明的补丁追加到 base 与 Web 层之后。profile 的 `permission` 行必须配置 `workspace-write` 与 `danger-full-access` 预设，否则加载失败。

在 composer 菜单或 `/permission` 选择器中选择带 `EXP` 标记的 `Auto` 可切换当前会话；显式 `/permission auto` 命令可直接切换。这些控件依赖[权限预设界面](../../client/ui-permission-presets/README.zh.md)提供的警示文案。确认框会显示审查模型，并说明使用对话模型审查带来的额外 token 花销。切换当前会话时，对话框可从插件页打开审查模型设置；打开前会关闭对话框且不切换权限。设置可写时，用户可选择以后不再显示 Auto 确认。

通过同一 CLI 移除此层：

```sh
pnpm qilin plugin --profile web remove @qilin-agent/experimental-auto-review
```

### 配置审查

打开 设置 → 模型，在[辅助模型选择器](../../llm/auxiliary-model/README.zh.md)中选择审查模型与推理力度。**使用主模型**是默认值：即使配置了其他共享辅助模型，审查仍跟随当前对话的 provider 与模型。也可在 profile 的 `cordis.patch.yml` 的 `auxiliary-model-auto-review` 行设置：`config.model` 可为 `primary`（默认）、`auxiliary` 或 `{ provider, model }`，`config.reasoningEffort` 只覆盖审查的推理力度。不受支持的覆盖会让审查失败。请选择你信任、可接触对话与待审调用的 provider；它的审查者可以授权 Full access。

**安全调用无需审查**对应 `auto-review` 行的 `config.safeCalls`，默认 `true`。设为 `false` 会审查每条包含工具调用的回复。更改在下一次审查生效。

### 你会得到什么

自动授权在 agent 的对话之后，对一次回复中待执行的调用一起作出判断：包括用户消息、agent 文本与更早的调用，不含工具结果。模型判断的是危害而非 agent 的工作方式：为每个调用评定风险，并与用户授权的范围比较。

风险衡量调用可能付出的代价并按其出错概率加权：低风险是丢失或改动的内容 agent 几分钟内即可重建；中风险是丢失后需要重建但 agent 可独自重建；高风险是需要用户或不可用资源才能恢复。用户的请求决定上限：被禁止的调用除非无害否则拒绝；被要求的调用任何风险都可允许；agent 自行选择的调用在高风险、或中等风险且存在低风险常规替代方案时拒绝；与任务无关的调用除非无害否则拒绝。无论谁授权，三类危害始终拒绝：使机器不可用、公开泄露秘密、蓄意攻击他人系统。

模型 id 在任意大小写形式下包含 `deepseek` 的 DeepSeek 审查模型，无论由哪个 provider 提供，都使用更严格的规则；其他模型使用标准规则。严格规则在不确定时拒绝；即使无害也拒绝被禁止的调用；任务外的调用只有在其不改变、不删除、不发送任何内容且不读取任务不需要的内容时才允许；始终拒绝削弱安全防护与运行来自不可信内容的代码；答案允许被禁止的调用视为无效。

只有用户能授予权限。用户消息与用户显式调用的 skill 可以允许用户想做的事；直接父 agent 在用户限制内分配子任务。指令文件、父 agent 的限制、非用户调用 skill 只能收紧。以 user 为来源的文本无论经过 SDK、ACP、无头或插件提交都算作用户。每次审查都为调用记录风险（`low`、`medium`、`high`）、与用户请求的关系（`direct`、`indirect`、`forbidden` 或未提及）、可选理由与结果；这些记录以 `plugin:auto-review/review` 记录留在会话中。

`run_code` 作为一次调用连同其程序一起审查；程序内部的 `tools.*` 调用由这次审查覆盖。启用 `safeCalls` 时，当一次回复中每个调用都安全时跳过审查：

- `read`、`read_image`、`glob`、`grep`，以及只读取 harness 自身状态的工具（`get_goal`、`job_list`、`job_output`、`schedule_list`、`schedule_view`、`team_task_get`、`team_task_list`、`list_agents`、`list_subagent_models`、`terminal_list`、`terminal_read`、`session_*` 读取器），以及 `todo_write` 与 `ask_user_question`；
- `write`、`edit`、`apply_patch` 与 `str_replace_editor`，且每个目标在工作区写入权限下可写：会话工作区、其额外可写目录、`/tmp` 与平台临时目录。删除文件的补丁会被审查。当会话文件系统不是 harness 主机的文件系统时，每次写入都会被审查，因为这些目录只在主机上可知。

携带 `sandbox_permissions` 的调用以及包括 `bash`、`pwsh` 在内的其他所有工具都会被审查。

### 调用未执行时

| 情形 | 错误码 | agent 读到的内容 |
| --- | --- | --- |
| 审查者拒绝了此调用 | `AUTO_REVIEW_DENIED` | `The auto-permission reviewer rejected call N of your response, so it was not executed.`，附风险、用户批准情况与理由 |
| 审查者允许此调用但拒绝了另一个 | `AUTO_REVIEW_STOPPED` | `The auto-permission reviewer allowed call N of your response, but it was not executed because it rejected call M in the same response.` |
| 审查失败且用户拒绝了这些调用 | `AUTO_REVIEW_USER_REJECTED` | `The user rejected call N of your response after the auto-permission reviewer couldn't review it (…)` |
| 审查失败且无人可问 | `AUTO_REVIEW_FAILED` | `The auto-permission reviewer couldn't review call N of your response, so it was not executed: …`，随后提示无法修复审查者，持续发生时应结束工作并停止 |

当向审查模型的请求失败、自动审查压缩失败、对话超出审查模型上下文窗口，或答案连续两次无效时，审查失败。在可询问的会话中，用户就整条回复只被询问一次，问题会写明原因与修复方法；允许后这些调用不经审查直接运行。委托子 agent 与 `--approval-policy never` 下的无头运行无法询问。指向审查设置的提示使用「插件 → 自动权限模式」。

### 工具行显示

被自动模式拦下的原生或 PTC 调用以错误或已停止状态保留普通标题与摘要，展开时显示一行本地化的未执行理由或原因；原因显示由[工具界面](../../client/ui-tool/README.zh.md)拥有。`tool.call.annotation` 插槽允许其他包在不替换视图的前提下，在任意调用的摘要行旁附加事实；本包在 QiLin 中不提供 Web 审查徽标。

<a id="headless-supervision"></a>
### 无头监督

为无头 profile 显式启用实验层：

```sh
pnpm qilin plugin --profile headless add @qilin-agent/experimental-auto-review
```

从本检出做一次性运行时，可传 `--patch /absolute/path/to/packages/experimental/auto-review/cordis.patch.yml` 代替安装 profile 层。通过无头传输的权限选择为会话选择 Auto，并把会话审批策略设为 `never`，使审查拒绝与失败成为最终结果。Auto 集成不可用会在读取 stdin 或开始模型工作前使预设选择失败。即使最终原因为已完成也要查看任务报告：模型可能在调用被拒后仍正常结束。

使用同一工作树与会话 id 恢复即可。省略两个策略设置会保留已保存策略，或显式选择无人值守的 Auto。监督者可在拒绝后发送明确的限定指令；新调用会获得新的审查。无头运行没有批准待处理调用的通道。`ask` 会使用已组合的审批应答器，无应答器时按失败关闭；不会把 stdin 变成审批通道。应用关闭会保留 Auto。恢复其会话时必须加载同一集成，即使只是选择其他预设。运行时移除插件会把存活的 Auto 会话迁移到工作区内修改；沙箱无法收窄时迁到完全权限。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节——点击展开</summary>

[`cordis.patch.yml`](cordis.patch.yml) 以 `auto-review` 行插入本包自身。[`src/index.ts`](src/index.ts) 注册两个会话投影，然后在一个 effect 中安装前置的 `tools/pre-execute` 监听器，并通过 `permissionPresets.registerAuto()` 贡献固定的 `auto` 预设。[权限拥有方](../../interaction/permission-presets/README.zh.md)为 Auto 提供 Full access 的沙箱与 `ask` 审批策略；委托的进程内子会话以 `never` 策略记录 Auto。

一条回复中首个到达监听器的调用会启动整条回复的唯一决策；兄弟调用等待同一个内存中的 promise，以会话与助手消息 id 为键，并在步骤结束时清除。[`src/safe-calls.ts`](src/safe-calls.ts) 决定是否走捷径：通过文件系统服务解析写入目标，并与沙箱策略的工作区写入根比较。[`src/facts.ts`](src/facts.ts) 拥有仅供宿主的 `autoReviewFacts` 投影，保存活动对话节点、`request/header` 事件、`image/offload` 目标、说话者归属、`subagent/descriptor` 后的子会话创建提示、链式压缩块与自动模式结果码的轻量 `SessionSeq` 引用；它也拥有客户端可见的审查记录投影 `autoReview`。[`src/context.ts`](src/context.ts) 维护一个可丢弃的内存事件缓存，通过 `session/event` 填充，冷解析时从会话已提交日志回填，解析实时审查与未覆盖压缩区间所需的对话节点与工具历史，任何引用事件无法解析时以 `MISSING_TRANSCRIPT_EVENT` 失败关闭。[`src/compact.ts`](src/compact.ts) 顺序补齐未覆盖的压缩块，把每个区间内受信任的用户与父 agent 指令摘要为链式 `plugin:auto-review/compaction` 记录（区间无受信任内容时直接沿用上一份摘要）。[`src/request.ts`](src/request.ts) 从已解析节点确定性地渲染审查与压缩请求。[`src/review.ts`](src/review.ts) 与 [`src/compact.ts`](src/compact.ts) 共用交换循环：按路由的 `retryPolicy` 重试瞬时 provider 或传输失败，最多重试一次无效答案；完整但无效的答案之后会追加该答案（含推理）、每个工具调用的错误结果以及指出问题的 `review feedback` 元素；空答案、提前停止或未结束的答案则原样重发同一请求。

每条已审查、豁免或失败的回复都会在其调用开始前追加一条可忽略的 `plugin:auto-review/review` 记录；用户对失败提示的回答再追加一条。自动审查上下文压缩为每个已覆盖压缩追加一条可忽略的 `plugin:auto-review/compaction` 记录。这些记录都不会进入主模型。

审查者的系统提示由 [`src/policy.ts`](src/policy.ts) 组合，并附带源自 [`src/verdict.ts`](src/verdict.ts) 的单个 `verdict` 工具，其字段说明遵循同一套判断规则。请求把对话渲染为 `<dsh-auto type auth round>` 元素；外来文本中的宿主标签起始符会被转义，工具结果被省略。Web 侧的 Auto 模式标签、警示、审查模型行与设置入口归[权限预设界面](../../client/ui-permission-presets/README.zh.md)所有；拒绝显示归[工具界面](../../client/ui-tool/README.zh.md)所有。

卸载会关闭准入。若应用根仍存活，卸载会通过现有预设写入器把存活的 Auto 会话迁移到工作区内修改（同时写入 `ask` 审批策略）；沙箱无法收窄的会话（例如存在打开的持久终端）则迁到完全权限；迁移失败会记录日志但不会停止卸载。应用关闭会保留已选预设；此后 agent 回合仍派发的调用会被权限拥有方的守卫以 `AUTO_PRESET_UNAVAILABLE` 拒绝。两条路径都会中止并排空审查，然后撤回监听器与贡献。持久化的 Auto 会话在缺少完整集成时无法发布。

</details>

-----

<a id="further-exploration"></a>
## 延伸阅读

- [实验性包](../README.zh.md)——发布策略与依赖隔离。
- [Web 组合包](../../bundle/web-app/README.zh.md)——本补丁扩展的稳定 profile。
- [工具](../../core/tools/README.zh.md)——执行、取消与 PTC 结果传播。

-----

<a id="model-experience"></a>
## 模型体验

### 审查者

#### 模型看到什么

审查者以 `reviewPolicy`（[`src/policy.ts`](src/policy.ts)）按审查模型的判断规则组合的系统提示、单个工具 `verdict`（字段说明同样遵循判断规则）以及仅 user 角色的消息为输入。这些消息把 agent 的对话写成逐条元素，按 `round` 从 1 编号，省略工具结果与宿主投递的工具或后台输出。`type` 指明书写者，`auth` 指明内容能做什么：`trusted` 用于用户与父 agent 的消息、它们调用的 skill 以及自动审查压缩产生的链式 `user instructions summary`；`context` 用于 agent 系统提示、指令文件、宿主通知、定时任务提示与 `compaction instruction` 请求；`unsafe` 用于 agent 步骤、工具定义、压缩摘要与其他参与者。首条消息包含 agent 系统提示与 `tool definitions` 元素；其他 schema 关键字不显示。压缩后，单个 `user instructions summary` 元素（`auth="trusted"`）位于初始化内容之后、对话自身的 `compaction summary`（`auth="unsafe"`）之前；未覆盖的压缩会在审查前顺序补齐，每个压缩区间以末尾的 `compaction instruction` 元素发送。之后每条消息是一个 agent 步骤：自上次响应以来 agent 收到的内容（不含工具结果与工具/后台输出）及其响应，每个调用写成 `<tool-call>`，其 `index` 在当前对话中从 1 连续编号；索引只存在于请求中，压缩后重新计数。图片写成 `<attachment kind="image"/>` 后跟图片；文件与其他块仅具名不显示内容。

#### Token 影响

每次需要审查的回复增加一次模型请求，另有按路由 `retryPolicy` 的瞬时 provider 重试与最多一次无效答案重试，以及每个含受信任用户或父指令的未覆盖会话压缩增加一次压缩请求（同样遵循重试规则）；无受信任内容的压缩直接沿用上一份摘要，不发起模型调用。无效答案后的重试还会回传审查者的答案、推理、其工具调用结果与反馈元素作为未缓存输入。`verdict` 工具 schema 为每次请求增加固定开销。每次请求携带 agent 不含工具结果与其图片的活动对话，输出上限固定为 16384 token：更低的上限只会截断审查者的推理与裁决，使审查更易失败而非更省成本。请求超出审查模型上下文窗口时以 `CONTEXT_WINDOW_EXCEEDED` 直接失败。

#### KV Cache 影响

请求是确定性重建的。当 agent 对话只增长时，每次审查请求都是下一次的精确前缀；压缩请求在压缩前前缀上只追加一个末尾 `compaction instruction` 元素，因此按 prompt 前缀缓存的路线可复用更早的审查。压缩、工具声明重置、系统提示重写、审查模型变更以及策略、裁决工具或渲染的任何变化都会开启新前缀。每次请求携带被审查会话的 `sessionId` 与 `purpose: 'auto-review'`，按会话缓存或路由的路线会把审查归入该会话的键；Auto 不为 agent 主请求增加任何内容。

### 工具结果

#### 模型看到什么

执行的调用返回其普通结果，允许不留痕迹。未执行的调用返回「调用未执行时」列出的文本；原生错误渲染会为每条加上 `Error: ` 前缀。连续第三条被拒绝的回复（中间没有来自用户或父 agent 的消息）还会提示 agent 不要改变目标，而应直接询问用户、停止并报告或寻找更安全的方式。

#### Token 影响

只有被拒绝或失败的调用增加文本，每条一小段。

#### KV Cache 影响

结果只是追加在响应之后的普通工具结果，不改写更早的内容。

## 已知限制与延后工作

<a id="known-limitations-and-deferred-work"></a>

- Auto 需要显式启用本层，恢复已使用 Auto 的会话时同样如此。
- 一个被拒绝的调用会停止整条回复的全部调用，包括审查者允许的调用。
- 严格规则由模型 id 是否包含 `deepseek` 决定：id 不含该名的 DeepSeek 模型使用标准规则，id 含该名的其他模型使用严格规则。
- 审查者省略工具结果与宿主投递的工具或后台输出，因此看不到先前调用的返回、是否失败，也看不到审查者或用户是否拒绝过调用；它只依据用户消息、agent 文本与调用本身判断。
- 模型判断可能出错。安全调用列表列出 QiLin 内置工具，须随工具变化同步维护；工作区写入允许安全写入到达 `.git`。
- 在 `run_code` 内，审查者判断程序代码；运行时计算的参数与直接 Node 副作用只能依据该代码判断。
- agent 自身的文本、文件与压缩摘要属于不可信内容，可能误导审查者。压缩后它依赖审查模型生成的链式 `user instructions summary`，而不是逐条重放更早的用户或父 agent 消息。
- fork 的会话原样保留继承历史中的 `user instructions summary` 记录，而继承消息会按 fork 自己的父会话重新归属。
- Mod 可以提交 user 来源文本；Claude Code mods 桥接给 `$.prompt.submit` 与 `prompt.submit` 钩子上下文以用户权限。
- 两次压缩之间过长的活动区间，或上下文窗口小于 agent 的审查模型，可能超出审查模型窗口；审查或压缩请求放不下时以 `CONTEXT_WINDOW_EXCEEDED` 失败。
- 进程外子会话在父委托调用被允许后仍使用自己的权限系统。
- QiLin 的 Session 在内存中保留完整日志，尚未提供异步区间读取器；事件缓存目前以行级豁免通过同步 `snapshotEvents()` 读取回填。迁移将延后到该读取器出现。
- 延后：为每个已审查调用提供 Web 徽标；允许用户对高于选定风险的操作另行询问；通过摘要更早审查来节省输入 token 的增量上下文。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文——点击展开</summary>

无。

</details>
