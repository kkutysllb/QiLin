# 移植上游 DSH Timeline 与 Session Auto-Resume 对齐计划

日期：2026-12-17
上游：`dsh-v0.3.0-rc.4` 的 `packages/experimental/timeline` 与 `packages/experimental/session-auto-resume`。差异分析见 `plans/2026-12-17-upstream-timeline-and-session-auto-resume-delta-analysis.md`。
QiLin 基线：`main` `v3.1.13-rc.2`+6 + 现有未提交 rc.4 工作树改动。

## 1. 已确认决定

- 作者要求（2026-12-17）：移植 DSH 的「时间线」和「会话续跑」两个插件（截图标注了两个实验性插件开关）。
- 目标是完整移植两个功能包，作为 QiLin 实验性可选 bundle，默认关闭，Plugins → More → Experimental plugins 列出，打开后可用；不改默认 profile。
- 保留 QiLin 品牌、包名（`@qilin-agent/experimental-*`）与自有版本线（3.1.13-rc.2）；不整包引入 QiLin 不存在的 core/session-store 等重构。

## 2. 红线

- 不改 `vendor/`；不改已发布 Session 格式版本；只新增 Session 插件记录（`plugin:timeline/*`）与 host-only projection（`timeline`、`sessionAutoResumeTurn`）及 storage domain `session_auto_resume`。
- Timeline 插件记录名必须满足 QiLin `verify-plugin-record-callers`：包名用 `@qilin-agent/experimental-timeline`，记录用 `plugin:timeline/*`。
- 不把两个可选包加入默认 web profile / 强制启用；`OPTIONAL_BUNDLES`/`MORE_BUNDLES`/`EXPERIMENTAL_BUNDLES` 三处列表保持一致。
- 客户端文案走 locale（`verify-client-ui-i18n`）；保留上游 8 语言字典并按 QiLin 品牌清理 Harness/DSH 产品名；CSS 使用 QiLin 语义 token。
- 不削弱既有 rc.4 工作树改动；每个子任务写作用域隔离。

## 3. 批次拆分

### B0 预检与脚手架（lead）

- 确认上游两份包源码/依赖/测试清单；建立 `packages/experimental/timeline` 与 `packages/experimental/session-auto-resume` 的目录、`package.json`、`cordis.patch.yml`、`icon.svg`、`locale/{en,zh}.json`、`tsconfig.{host,client}.json`、`tsdown.config.ts`、README 双语占位骨架。
- 等待子任务写入前把统一决策写入本计划（已完成）。

### B1 Session Auto-Resume（host + client）

- 移植 `src/{index,domain,types,client/*}` 与测试；API 映射：`@deepseek-ai/dsh-*` → `@qilin-agent/*`，`dsh-storage-domain`/`dsh-session-projection`/`dsh-typert-protocol`/`dsh-brand`/`dsh-llm` 按 QiLin 导出适配；`CONTINUATION_TEXT` 改成 QiLin 品牌（保留重启语义）；`MessageSourceMap` 在 QiLin `@qilin-agent/llm` 正确声明。
- Client 挂载改用 QiLin `api-remotes`/`api-gateway/client`/`api-remote-access/client`/`client-ui-layout` 等现有导入路径；`RecoveryCard` 适配 QiLin React18 + `Checkbox`（补 `indeterminate` 或本地实现）+ `Button/StateDot` + CSS tokens；保留 `shell.overlay` 和 `$stream` 断线退避。
- Host/Client 测试迁移并跑通；typert 生成配置在 package scripts/build 里就绪，产物 `./remote`/`./typert` 导出。

### B2 Timeline（host + client）

- Host：复制 `src/*`、`defaults.ts`、`policy.ts` 等并 rescope；`@deepseek-ai/dsh-session-store` → `@qilin-agent/session` 的 `appendPluginRecord`/`pluginRecordOf`；`@deepseek-ai/dsh-error` → QiLin `@qilin-agent/util-error`（按实际导出适配）；`ctx.sessionProjections.register`、`ctx.tools`、`ctx.commands`、`ctx.sessions`/`agent.runMaintenance` 按 QiLin 类型修正；报告调用的 `ctx.llm`/model 选择 API 按 QiLin 现有调用方适配（保持配置项与语义）。
- Client：`src/client/*` 全量迁移，import 路径按 QiLin 导出面修正（`client-ui-primitives`/`ui-slots`/`ui-conversation`/`ui-session`/`ui-settings`/`ui-plugin-manager`/`ui-sidebar-right`/`ui-commands`/`ui-tool` 等）；React18/Checkbox/图标/`timeline.css` token 适配；保留侧栏 tab、输入区进度条、任务卡片、设置页、任务/报告讨论/时间轴/导入导出与 `/timeline` 同步。
- 补齐 `SessionProjectionMap`/`PluginRecordMap` 模块声明与 wire schema；迁移上游 Host/Client 测试并跑通（对依赖 QiLin 不存在的测试工具可调整测试夹具）。

### B3 官方 bundle 注册与文档

- `packages/util/official-bundles/src/bundles.ts`：`MORE_BUNDLES`/`EXPERIMENTAL_BUNDLES` 加入 `@qilin-agent/experimental-timeline`、`@qilin-agent/experimental-session-auto-resume`（顺序放实验性列表尾部/与上游视觉顺序一致）。
- `packages/boot/app-boot/src/profile.ts`：`OPTIONAL_BUNDLES` 加入两项；检查 app-boot/official-bundles/plugin-manager 现有断言并更新。
- 为新包补 `README.md`/`README.zh.md`（按 QiLin 名称/品牌），`README.i18n.yaml`；必要时复制上游 `docs/DETAIL*.md` 等，但只记录 QiLin 实际边界。
- 运行/检查生成器：`gen-tsconfig-paths`、相关 client/plugin catalog、`gen-official-bundle-catalog`（确认不受影响或更新）。

### B4 验证与收尾

- 新包聚焦 vitest（Host/Client 全部）；相关现有包测试（official-bundles、app-boot、plugin-manager、client modules/catalog）。
- `tsc -b tsconfig.host.json`、`tsc -b tsconfig.client.json`、`pnpm run build`。
- 相关门禁：`verify-plugin-packages`/`verify-package-meta`/`verify-cordis-config`/`verify-client-ui-i18n`/`verify-css-tokens`/`verify-remote-assembly`/`verify-typert-face-dependencies`/`verify-package-dependencies`/`verify-runtime-closure`/`verify-source-artifacts`/`verify-default-product-isolation`/`verify-translation-pairing` 等；记录既有基线红项。
- 六维审计结论追加到本计划（死代码/冗余/安全/功能断点/接线遗漏/业务逻辑断点）。

## 4. 风险登记、延期登记与完成标准

风险：
- Timeline 客户端依赖面大：React 18、QiLin 特有 slots/context 接口、上游 19 组件属性差异。由子任务先做编译修复与测试，lead 统一跑 build 收口。
- Timeline 报告调用 `ctx.llm` 的 API 与上游不同：按 QiLin `llm` 现有 stream/messages 路径适配，保留超时/并发/字节上限/模型选择配置；若某字段 QiLin 无对应（如 reportReasoningEffort）按 QiLin model selection 能力映射或保留可选并记录。
- Auto-Resume 依赖 typert 生成：需确保 `pnpm run gen-typert` 能识别新包 `@Remote` 并产出可导入的 `./remote`；客户端 `remote.$mount` 与 `remoteAccess.whenAccess` 沿用现有 experimental 客户端模式。
- 两个包新增大量测试可能首次失败；需区分上游测试假设（如存储/路径/品牌）与真实缺陷。
延期：不移植上游 `dsh-session-store` 拆分与账号/IM/CUA 等其他功能；不添加默认 profile 启用。
完成标准：两个新包可构建、Host/Client 测试通过、官方实验性插件列表可显示并开关、插件能加载（Host service/Remote/Client slots 正常）、类型检查/构建/相关门禁通过或明确记录既有基线失败、计划末尾写入执行结果与六维审计。

## 5. 批次执行状态

 - B0：已完成。两份计划落盘；两个新包按 `@qilin-agent/experimental-timeline` / `@qilin-agent/experimental-session-auto-resume` 建立。
 - B1：已完成。`packages/experimental/session-auto-resume` 完整移植 Host service、storage domain、projection、Typert Remote `watch`/`decide` 与 Web `RecoveryCard`；CONTINUATION_TEXT 改为 QiLin 文案；本地 TriStateCheckbox 替代上游 `indeterminate`；`zod` 精确锁定 4.4.3 与 QiLin storage-domain 对齐；类型化 domain 句柄绕过 tsgo 条件类型问题；typert 已由 `gen-typert` 生成。测试 4 文件 / 80 项通过。
 - B2：已完成。`packages/experimental/timeline` 全量移植 23 个 Host 模块与 19 个 Client 模块；`session-store` 映射为 `@qilin-agent/session` 插件记录；报告调用适配 QiLin durable `modelSelection` + `ctx.llm.prepareCall`；工具描述恢复为 QiLin 实时 accessor；React 18/`DisclosureRow`/图标/CSS 全部使用 QiLin token 与组件约定；`timeline_tasks` 引导段改为 Markdown 独立段落；报告摘要校验先限制分组基数再逐行校验，保持有界诊断。测试 30 文件 / 398 项通过。
 - B3：已完成。两个包已加入 `official-bundles`（`MORE_BUNDLES`/`EXPERIMENTAL_BUNDLES`）、`app-boot` `OPTIONAL_BUNDLES`、`apps/cli` runtime dependencies；tsconfig paths/host/client references、`pnpm-lock` 同步；生成并更新 config/tool/client-slot/persistence/plugin-packages/module-graph/kylin-inspect 目录与 `THIRD_PARTY_NOTICES`、`docs/tool-catalog.zh.md` 对照；两个 README 对的 i18n 记录已写入。
 - B4：已完成（见下节与验证记录）。

## 6. 六维审计结论

- 死代码：新包无 `TODO`/`FIXME`/`console.log`/`debugger` 残留；ohLint 与 `tsc -b` 均通过；没有手工保留的 `lib/` 占位（已由构建生成真实产物）。
- 冗余代码：复用 QiLin 现有 session plugin record、session-projection、storage-domain、Typert protocol 与 client slot/store；没有重复实现 session-store 或 UI primitives；`gen-tool-catalog` 仅修复已有 manifest 扫描误收 `tool-registry-native`/`tool-testkit` 两个非工具包的问题。
- 安全漏洞：Timeline 的 raw RPC 保持 owner 校验，storage 测试覆盖非 owner 被拒绝；Auto-Resume 只通过 `@Remote` 暴露 `watch`/`decide`（沿用 gateway 认证面），恢复前校验 `wasInterrupted`，continuation 先持久化 unsettled 标记，错误路径保留 marker/report；checkpoint/报告/摘要输入均由 zod 校验且有界。
- 功能断点：Timeline 5 个工具、`/timeline` 命令、projection、定时报告、提醒、委派、侧栏/进度条/设置/任务卡全部存在；Auto-Resume 的 marker、settle、policy、决策队列、恢复与失败报告、RecoveryCard 全部存在；`scripts/optional-bundles.spec.ts` 与 plugin-manager 测试通过。
- 接线遗漏：两个包的 `qilin.bundle.patch`、`qilin.client` 元数据、icon、8 语言 locale、双语 README/i18n、tsconfig、CLI 依赖、official bundle 列表、生成的 catalogs 与 tool-catalog 中文对照全部已接入；唯一未完成的是 `gen-kylin-catalog` 因仓库既有 60 条未分类类型报错无法写入生成区（本轮新增的 `timeline` / `sessionAutoResume` / `TimelineInstallation` / `SessionAutoResume*` 分类已补齐，日志中不再出现本轮包）。
- 业务逻辑断点：报告模型选择改用 QiLin `modelSelection` 投影与 `ctx.llm.prepareCall`；工具限制在 QiLin `tools.restrict` 语义下保留对 `todo_write` 的屏蔽；Timeline checkpoint 格式、记录名与 `/timeline` 协议保持上游兼容；已修复 `zod` 双版本、`await createLiveSession` 同步调用、`ConfigFormSnapshot.mode` 与摘要诊断基数额度等适配问题。

## 7. 验证记录

- `pnpm exec vitest run packages/experimental/timeline packages/experimental/session-auto-resume`：34 文件 / 478 测试通过。
- `pnpm exec vitest run ...gen-tool-catalog.spec.ts`：1 文件 / 10 测试通过（工具名清单与本次新增的 5 个 timeline 工具对齐）。
- 相关集成：`scripts/optional-bundles.spec.ts`、`app-boot` official-bundles/profile、`plugin-manager` manager、official-bundles tests：5 文件 / 262 测试通过。
- `pnpm exec tsc -b tsconfig.host.json` 与 `tsconfig.client.json`：通过。
- `pnpm exec tsx scripts/run-oxlint.ts <changed/new files>`：0 warnings / 0 errors。
- `pnpm run build`：通过（459 client artifacts；两个新包的 Host/Client/typert 产物均已生成）。
- 门禁通过：`verify-package-meta`、`verify-client-ui-i18n`、`verify-remote-assembly`、`verify-typert-face-dependencies`、`verify-plugin-record-callers`、`verify-default-product-isolation`、`verify-source-artifacts`、`verify-tool-catalog`、`verify-config-catalog`、`verify-plugin-packages`、`verify-client-catalog`、`verify-persistence-catalog`、`verify-module-graph`、`verify-kylin-inspect-catalog`、`verify-official-bundle-catalog`、`verify-dependency-catalog`、`verify-remote-method-names`、`verify-third-party-notices`、`verify-package-readme-model-experience/summaries/limitations`、`verify-css-tokens`、`git diff --check`，以及 10 个受影响文档对的 translation pairing。
- 既有基线红项（与本次改动无关）：`verify-cordis-config`（cua-macos/cua-windows 依赖未声明）、`verify-package-dependencies`（cua 16 条）、`verify-client-packages`（ui-session-status 违规）、`verify-kylin-catalog`（60 条既有未分类类型导致生成器无法写盘）、`verify-doc-budgets`（packages/README.md 1003>994）、`verify-md-wrap`（ui-sidebar README 折行）、`verify-md-links`（connectors/mcp/frame-forwarding 断链）、`verify-translation-pairing` 全量中的 2 处既有不同步、`verify-export-jsdoc`（2 条既有缺失）。
