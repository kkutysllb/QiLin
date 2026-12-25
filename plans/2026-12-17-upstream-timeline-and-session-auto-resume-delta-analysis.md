# 移植上游 DSH Timeline 与 Session Auto-Resume 差异分析

日期：2026-12-17
上游取材源：本地 `deepseek-harness` checkout，tag `dsh-v0.3.0-rc.4`（`22a53e17f6`），包 `packages/experimental/timeline` 与 `packages/experimental/session-auto-resume`。
QiLin 基线：`main` 的 `v3.1.13-rc.2`+6，叠加上一轮 rc.4 对齐的未提交工作树改动（`git status` 可见 20 项）。两个功能包在 QiLin 均不存在。

## 1. 硬事实总览

- 上游 `timeline`：约 6.7k 行 Host/Client 源码（`src/*.ts` + `src/client/*`），约 21k 行文件总量（含测试/文档/8 语言 locale/354 行 CSS）。包含自研 model 工具、Session projection、Timed report 调度、讨论/优先级/暂停续跑、checkpoint 导入导出、侧栏页、输入区进度条、设置页、命令 `/timeline` 和任务卡片。
- 上游 `session-auto-resume`：约 1.5k 行源码（Host service + storage domain + projection + Typert Remote `watch`/`decide` + Web recovery card + 8 语言 locale/230 行 CSS），约 2.9k 行文件总量（含 Host/Client 测试与文档）。
- 两者在上游都是实验性可选 bundle：`package.json` 带 `dsh.bundle.patch`（QiLin 对应 `qilin.bundle.patch`）与 `cordis.patch.yml`，默认关闭，由 Plugins → Experimental plugins 打开。
- 两者没有上游版本号之外的依赖变更；唯一需要兼容的架构差异是 QiLin 的 Session/Client/React/package API 与上游命名差异。
- 能力面：Timeline 依赖 Session projection、插件 Session 记录（`appendPluginRecord`/`pluginRecordOf`）、model tools、LLM、system prompt、commands、fs、connection RPC；Auto-Resume 依赖 storage-domain、session-projection、session-controller、agent、typert Remote、client remote-access/workspace/layout slots、storage-json。

## 2. 功能与代码变化清单

### 2.1 Timeline（`@deepseek-ai/dsh-timeline`）

| 子能力 | 上游代码位置 | 关键契约 |
|---|---|---|
| 任务树与工具 | `src/tools.ts`, `src/tasks.ts`, `src/receipts.ts`, `src/error.ts` | 注册 `timeline_tree` / `timeline_tasks` / `timeline_pull` / `timeline_read` / `timeline_reply`；校验参数、写 `plugin:timeline/*` 记录、返回进度/receipt、presentationMeta `timeline`；worker 只能向父 agent 报告。 |
| Session 状态与 projection | `src/projection.ts`, `src/records.ts`, `src/storage.ts`, `src/checkpoint.ts` | 注册 `timeline` projection（wire view 供 Client），按 Session 记录重放；Activity 时间片、报告、注释、优先级、控制、导入导出；写入前 `ctx.sessions.flush`。 |
| 定时报告 | `src/reports.ts`, `src/periods.ts`, `src/summary.ts`, `src/policy.ts` | 依据 `intervalMs` / `rollupFactors` 调度分层 LLM 报告；`no-activity` 报告；重试、并发、超时、响应字节上限、模型选择；写 `plugin:timeline/report` / `failure`。 |
| 引导与提醒 | `src/guidance.ts`, `src/prompt.ts`, `src/reminders.ts` | system prompt 指导/当前 plan、超迭代提醒、讨论回复通知、report 生成。 |
| 委派归属 | `src/delegation.ts` | `timeline/installation` 作用域事件、最近安装者拥有 agent；限制 worker 使用规划工具。 |
| 命令与导入 | `src/command.ts`, `src/checkpoint.ts` | `/timeline @file [--continue] [--copy]`；通过 `ctx.commands.register`、`agent.ctx.get('fs')` 读取 checkpoint。 |
| Host RPC 与配置 | `src/storage.ts`, `src/config.ts`, `src/defaults.ts` | `connection.rpc.handle('timeline', ...)` 修复 owner 校验；`Config` 支持 volatile 字段、`timeline/uiLanguage`、prompt 默认值；通过 settings 读取 display language。 |
| 客户端 | `src/client/*`（`index.ts`, `Panel.tsx`, `TaskTree.tsx`, `TaskCard.tsx`, `TaskDock.tsx`, `Settings.tsx`, `Schedule.tsx`, `Details.tsx`, `ReportDetails.tsx`, `Progress.tsx`, `Annotations.tsx`, `Markdown.tsx`, `TimeScale.ts`, `clock.ts`, `store.ts`, `actions.ts`, `locales.ts`, `timeline.css`） | 注册 `tool.call.toolview` key `timeline_tasks`、`plugins.bundle.config`、右侧栏 tab `timeline`、`conversation.input.dock` 进度条；连接 RPC 同步浏览器语言；settings/configForms；session projection `timeline` 观察；任务/报告详情与讨论、时间轴、导入导出、任务操作。 |

### 2.2 Session Auto-Resume（`@deepseek-ai/dsh-session-auto-resume`）

| 子能力 | 上游代码位置 | 关键契约 |
|---|---|---|
| 持久标记与领域 | `src/domain.ts`, `src/types.ts` | storage domain `session_auto_resume`（global `settled`，tables `running`/`runs`）；host-only projection `sessionAutoResumeTurn`（最新 turn 状态与 title）；`CONTINUATION_TEXT`；`UNFLUSHED_CODE`。 |
| Host 服务 | `src/index.ts` | `SessionAutoResume extends TypertRemoteService`，注入 `agents`, `sessions`, `storageDomain`, `sessionController`, `sessionProjections`, `typert`；观察 `session/event` 维护 marker；启动扫描按 `policy`/`unsettledPolicy` 选择 resume/ask/off；`settleMs` settle timer、`concurrency` 队列、`selectionLimit`；恢复走 `sessionController.resolveAgent()`，判断 `wasInterrupted`，`followup(createUserMessage(...source 'session-auto-resume'))` 后 `ctx.sessions.flush()`，记录 resumed/failed/unflushed；`@Remote watch(signal)` 流与 `@Remote decide(decision)`；reports 写入 `runs`；错误码 `session/not-found`、`session/writer-held`。 |
| 客户端 | `src/client/index.ts`, `src/client/mount.ts`, `src/client/RecoveryCard.tsx`, `src/client/RecoveryCard.module.css`, `src/client/locales.ts` | 通过生成的 `@.../remote` contribution `ctx.remote.$mount`；`remoteAccess.whenAccess('sessionAutoResume/watch', ...)` 跟随 `ctx.remote.$stream`，断线指数退避 1s→30s；`shell.overlay` 注册 recovery card；选择/全选/批量决策、进度、失败原因（本地化 code）、历史 run、点击打开 session；8 语言字典。 |

## 3. 发布说明/上游未明说但代码需要处理的点

- 上游 `timeline` 的 `src/storage.ts` 与 `src/projection.ts` 从 `@deepseek-ai/dsh-session-store` 导入 `appendPluginRecord` / `pluginRecordOf`；QiLin 已把两者导出在 `@qilin-agent/session`，且 QiLin 的 `PluginRecordMap` 归属规则要求 `experimental-timeline` 的包名使用 `plugin:timeline/*`，与上游记录名称一致。
- 上游 `timeline` 客户端大量使用 `@deepseek-ai/dsh-client-*/client` 子路径；QiLin 多数客户端包只有根导出（如 `@qilin-agent/client-ui-slots`、`@qilin-agent/client-ui-primitives`），部分有 `./client`（`ui-chat`/`ui-conversation`/`ui-session`/等），需逐项改 import 路径。
- QiLin React 18.3（上游 React 19.3）：客户端组件需改为 React 18 类型/写法；QiLin `Checkbox` 无 `indeterminate` prop、图标名称集合不同，需补适配（优先在 Timeline 客户端内用现有组件/扩展属性实现，不破坏其他消费者）。
- QiLin 客户端 slot 注册表与 `client-store` 的 `defineStore`/`createSnapshotStore` 与上游同源，但 QiLin 的 `tools.schemas`、`client-ui-tool` 展示模型和 locale 注册方式需按 QiLin 现有实验包（`client-ui-forge`/`client-ui-cot-translation`）的写法对齐。
- QiLin `session-projection` 的 `ProjectionDefinition` 与上游同名字段；需把 Timeline `wire` 映射声明合并到 QiLin `SessionProjectionMap`（key `timeline`），以及 Auto-Resume 的 host-only `sessionAutoResumeTurn` 声明。
- QiLin `Session`/`Agent`/`Sessions`/`sessionController`/`storageDomain`/`storage-json` 均存在，但上游 `dsh-brand` → QiLin `@qilin-agent/brand`，`dsh-error` → `@qilin-agent/util-error`（类名/导出需核对），`dsh-util-crypto` → `@qilin-agent/util-crypto`，`dsh-scope` → `@qilin-agent/scope`，`dsh-llm` → `@qilin-agent/llm`。
- QiLin 客户端连接提供 `ctx.connection.rpc.call(channel, endpoint, payload, signal)` 与 Host `connection.rpc.handle(channel, handler)`，与上游 Timeline 的 raw RPC 通道调用签名一致；`ctx.remote.$stream`/`remoteAccess.whenAccess`/`ctx.remote.$mount` 在 QiLin 已存在（`api-remotes`/`api-gateway`/`api-remote-access`），需按 QiLin 现有 `client-ui-cot-translation` / `client-ui-forge` 的注入与生命周期模式接入。
- QiLin `ctx.uiWorkspace.openSession`、`shell.overlay`、`sidebarRightTabs`、`configForms`、`plugins.bundle.config`、`conversation.input.dock`、`tool.call.toolview` 均存在。
- QiLin 插件清单：需将两个新包加入 `packages/util/official-bundles/src/bundles.ts` 的 `MORE_BUNDLES` 与 `EXPERIMENTAL_BUNDLES`，加入 `packages/boot/app-boot/src/profile.ts` 的 `OPTIONAL_BUNDLES`，并补齐 `icon.svg`、`locale/{en,zh}.json`、`cordis.patch.yml`、`qilin.bundle.patch`、`qilin.client` 元数据与双语 README。
- QiLin 有 `verify-css-tokens`（当前只强制迁移包）、`verify-client-ui-i18n`、`verify-plugin-packages`、`verify-package-meta`、`verify-cordis-config`、`verify-remote-assembly` 等门；新包需通过全部相关门。
- 产品品牌：将上游 `Harness`/`DSH` 文案改为 QiLin 对应文案（保留模型续跑提示中针对重启的业务含义），不引入上游账号/遥测/其他无关环境。

## 4. 与 QiLin 当前能力差异（实现前必须处理）

1. **Session Store 名称**：上游 `@deepseek-ai/dsh-session-store` → QiLin `@qilin-agent/session`（只替换 `appendPluginRecord`/`pluginRecordOf`；QiLin `SessionStore` 仍是 `ctx.sessions`）。
2. **客户端 import/导出面**：QiLin `@qilin-agent/client-ui-*` 的公共入口按包逐一确认；`@qilin-agent/api-gateway/client`、`client-locale/client` 等保留 `/client` 的按 QiLin 导出保留，`ui-primitives`/`ui-slots` 改根导入。
3. **UI 组件**：QiLin `Checkbox` 无 `indeterminate`（需扩展为可选属性或用 `aria-checked=mixed` 的本地控件）；QiLin 图标集合不同（Timeline `TimelineIcon.tsx` 自带 SVG，其他图标按可用图标/内联 SVG 适配）。
4. **样式**：上游 `timeline.css` / `RecoveryCard.module.css` 使用 `--dsw-*` 变量或原始颜色；QiLin 使用 `--qilin-*` 语义 token，需映射并过 `verify-css-tokens`（新包不在迁移名单，但统一使用 QiLin token 以符合既有样式）。
5. **LLM 报告调用**：上游 `reports.ts` 依赖 `ctx.llm` 的 `GenerateOptions`/配置与模型可用性；QiLin `@qilin-agent/llm` 具有相同的 `stream`/model 选择基础但字段需核对（`modelSelection`/`reasoningEffort`/`maxTokens` 等）；在实现阶段按 QiLin `llm` 类型与现有调用方改通。
6. **Typert Remote 生成**：Auto-Resume 的 `@Remote` 方法与 `types.ts` 须纳入 QiLin typert 生成流程（`gen-typert`），`package.json` 暴露 `./remote`/`./typert`/`./types`，Host/Client 各建 tsconfig face，由 `pnpm run build:lib:host`/client 产出；客户端从 `@qilin-agent/experimental-session-auto-resume/remote` 导入生成 contribution。
7. **上游 bundle 结构**：上游两个包自身带 `dsh.bundle.patch`；QiLin 使用 `qilin.bundle.patch`，并需要在 app-boot `OPTIONAL_BUNDLES` 中登记。Timeline 包本身同时是 Host 插件与客户端插件（双 face）；Auto-Resume 同样双 face。

## 5. 内置自研插件与第三方启动分诊

- 本轮不修改 skills/MCP 家族；它们无需对齐。
- 两个新包都是可选实验性 bundle，默认关闭；不加入默认 web profile，因此不影响现存 profile 启动。新增 `OPTIONAL_BUNDLES`/`MORE_BUNDLES` 条目只是在 Plugins 页提供开关。
- 第三方插件启动风险低：只新增包/可选行；Timeline 注册的 `timeline/*` Session 记录名称与插件 owner 规则一致；Auto-Resume 注册 storage domain `session_auto_resume` 与 Remote namespace `sessionAutoResume`，无已有冲突。

## 6. 逐包对齐清单与实施顺序

| 包/文件 | 上游处理 | QiLin 处理 |
|---|---|---|
| `packages/experimental/timeline`（新，双 face） | 完整源码/测试/文档/locale/icon/bundle patch | 复制后整体 rescope、替换 `session-store` 与客户端 import、适配 React18/Checkbox/图标/CSS token/品牌文案；按 QiLin `qilin`/`qilin.client` manifest 打包；保留 Timeline 全部功能与测试（Host + Client）；README 双语与 i18n 记录 |
| `packages/experimental/session-auto-resume`（新，双 face） | 完整源码/测试/文档/locale/icon/bundle patch | 同上；保留 storage domain/projection/Remote `watch`/`decide`/recovery card；`CONTINUATION_TEXT` 的 Harness 改为 QiLin（同时更新测试/README 快照/Model Experience）；补齐 typert 生成配置 |
| `packages/util/official-bundles/src/bundles.ts` | 无 | 将两个包加入 `MORE_BUNDLES`、`EXPERIMENTAL_BUNDLES`（顺序置于实验性列表末尾/按上游顺序），更新对应测试若断言列表 |
| `packages/boot/app-boot/src/profile.ts` | 无 | 将两个包加入 `OPTIONAL_BUNDLES`（保持与 official-bundles 一致），并更新相关测试/门 |
| 根构建/路径配置 | 无 | 运行 `pnpm gen-tsconfig-paths`/相关生成器把新包加入 host/client tsconfig references 与 paths，运行必要生成器（client catalog / plugin packages 等）并检查漂移 |
| 文档 | 上游两份 README 及 DETAIL 文档 | 复制并按 QiLin 包名/品牌重写双语 README（`README.md`/`README.zh.md` + `README.i18n.yaml`），保留限制说明；按需添加 plan 记录 |

优先级：B0 预检与 scaffolding → B1 Session Auto-Resume（较小、先验证 storage/projection/Remote 链路）→ B2 Timeline Host（projection/tools/storage/command/guidance/reminders/reports）→ B3 Timeline Client（侧栏/进度条/设置/卡片/RPC）→ B4 官方 bundle 接线与双语文档 → B5 验证与六维审计。

## 7. 开放项与风险

- 无需作者裁决的产品语义：按截图要求移植两个实验性插件，保持默认关闭、在 More 实验性列表出现；界面文案按 QiLin 品牌/现有语言体系。
- 最大风险：Timeline 客户端依赖面广（QiLin React18/超多组件/slots/connection RPC），需要逐文件修复类型与行为；Host 报告调度依赖 QiLin LLM 具体 API；Auto-Resume 的 Typert 生成与 Remote 访问控制需与 QiLin 现有 `client-ui-forge`/`client-ui-cot-translation` 对齐。
- 不移植上游 `dsh-session-store`/`session-data` 等未在 QiLin 存在的核心重构；只移植两个插件需要的等价能力（QiLin 已有 plugin records/projection/storage-domain）。
