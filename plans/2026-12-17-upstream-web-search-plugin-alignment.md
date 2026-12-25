# 对齐上游 DSH 网页搜索插件计划

日期：2026-12-17
上游：`dsh-v0.3.0-rc.4` 的 web 能力族与 `packages/client/ui-settings-web-search`。差异分析见 `plans/2026-12-17-upstream-web-search-plugin-delta-analysis.md`。
QiLin 基线：`main` `v3.1.13-rc.2`+8（工作树干净）。

## 1. 已确认决定

- 作者要求（2026-12-17）：「下一步，对齐 DSH 的网页搜索插件」，截图指向 Plugins 内置插件页的「网页搜索」卡片（当前仍是旧标题/旧设置页）。
- 目标：把 QiLin 的网页搜索/获取插件族对齐到 DSH rc.4 的 provider 注册表、Search/Fetch provider 菜单、独立设置页与就绪度门控行为，使内置插件卡片变成「网页搜索与获取」并具备 Search/Fetch 两个 provider 菜单。
- 按仓库既有边界（AGENTS.md 与 2026-11-12 计划 B3/D9）：**不移植** `deepseek-account`/`deepseek-auth` 账号认证、`searchBilling`/`fetchBilling` 计费菜单和账号选项；认证继续用 QiLin `ctx.credentials` + `DEEPSEEK_API_KEY`。
- 删除上游已移除的 `web-search-exa` 与 `web-search-perplexity` 包及引用（D9 的下一个发布周期已到）。
- 保留 QiLin 本地模型词汇（`web-search-deepseek` 默认 `deepseek-flash`，不改为上游 `deepseek-v4-flash`，除非 QiLin 模型目录已同步改名）。

## 2. 红线

- 不改 `deepseek-account`/`deepseek-auth` 边界；不把账号/计费控件引入 QiLin UI。
- 不重写 QiLin `web-fetch-http` 传输层为上游版本（QiLin 已有本地 `network.ts`/代理/公网策略实现）；只补 provider 元数据/就绪接口所需部分。
- 不修改既有无关基线问题；所有新门禁错误需修复，既有红项记录在案。
- README 双语对、i18n 记录、locale 元数据、生成目录与锁文件同步；不把上游品牌/URL 带入产品文案。

## 3. 批次拆分

### B1 web seam（Host）

- 更新 `packages/web/web/src/types.ts`/`index.ts`：`WebProviderInfo`/`WebProviderList`、`title`/`description`/`ready`、`WebSearchSource.summary`、`web/providers-changed` 事件、`searchReady`/`fetchReady`、`listProviders` `@Remote`、`TypertRemoteService`、providerInfo 投影；导入 `@qilin-agent/package-manifest` `LocalizedText`，保持 QiLin 包名/注释/README 双语。
- 包 manifest 增加 `./types`、`./typert`、`./remote`、`locale/*.json` 导出/发布文件；tsconfig/host reference；接入 `packages/api/remotes`（import + mount `webRemote`）与 `api/remotes` 类型导出；运行 `pnpm run gen-typert`。
- 测试：补充 provider listing/description/ready/事件/listProviders/route ready 覆盖。

### B2 官方 DeepSeek providers（Host）

- `web-search-deepseek`：provider `description`（多语言，无账号措辞）+ `ready()`（credentials/launch env 存在性检查，不读值/不联网）；保留现有 config 与记录事件；locale 元数据 8 语言；测试补 ready 与描述。
- `web-deepseek-api`：配置拆分为 Search/Fetch 独立 endpoint/credential 引用（`searchBaseURL`/`searchApiKeyEnv`/`fetchBaseURL`/`fetchApiKeyEnv`），保留 `count`/`searchRequestsPerSecond`/`sendOriginalQuestion` 及 QiLin 兼容的 `apiKey` 字面值（若与配置目录/旧测试冲突，以兼容旧配置为先并在文档记录）；不加入 `searchBilling`/`fetchBilling`；provider 增加 `description`、`ready()`（Search/Fetch 各自）；无账号时缺密钥诊断文案去掉账号分支；更新 base bundle 配置与 README/测试。
- `web-fetch-http`：补 provider `description` 元数据（多语言）与必要 `title`（如有）；不替换本地 `network.ts`/transport 实现；8 语言 locale 元数据；测试适配。
- 删除 `web-search-exa`、`web-search-perplexity` 目录及所有引用/依赖/配置/文档/生成目录项；替换 `tool-web` 集成测试里对 Exa 的依赖。

### B3 `tool-web` 就绪度与结果格式

- 更新 `search.ts`/`fetch.ts`/`index.ts`/`trust.ts`（按需）：`summary` 支持、`searchSummaryMaxChars`、默认 `searchMaxResults=10`/`searchMaxQueries=10`、`ToolArgsError`/`ToolContextUnavailableError`、新版 guidance 文案。
- 新增 `readiness.ts`：以 QiLin 现有 `ctx.tools.restrict()` + Agent/Session 路由信息 + `ctx.agents` / `credentials/*` / `web/providers-changed` / `session/event` 事件实现按 Agent 的 `searchReady`/`fetchReady` 门控；处理初始 Agent、新建 Agent、异步竞态、失败告警限频、插件卸载清理；验证工具列表、schema 与 systemPrompt guidance 一致。
- 更新 `packages/web/tool-web/tests`（含 readiness/汇总截断/默认值/错误分类/集成）与 README 双语、locale 元数据、tool-catalog。

### B4 客户端独立设置页

- 新增 `packages/client/ui-settings-web-search`（`@qilin-agent/client-ui-settings-web-search`）：移植上游 `WebSearchCard`/`web-search-card-controller`/`locales`/CSS/测试，适配 QiLin React18/primitives/图标与包名；保留 provider 菜单、描述、搜索计数、legacy Messages 面板、凭据状态/写入、provider 列表失败重试、事件刷新与保存顺序；移除 billing/账号控件与文案，YAML 高级覆盖字段用只读提示（Tag/文案）表示。
- 旧 `packages/client/ui-settings-plugins`：移除 WebSearchCard、web-search-card-controller、webSearch* locale 文案、相关测试与注册；保留 Bash/Git/AgentLoop/PluginsNavIcon；更新其 README/i18n 与依赖注入。
- 新包接入 `packages/bundle/web-app/cordis.patch.yml` 与 `package.json`、tsconfig.base/tsconfig.client、tsdown、8 语言 `locale/*.json`、README 双语；更新 `packages/bundle/base` web 配置（如需要）、client slot catalog、plugin packages/config catalog、apps/web e2e/测试期望中的页面标题与菜单。

### B5 文档、生成目录与验证

- 更新受影响包的 README/README.zh/i18n（web 族、tool-web、ui-settings-web-search、ui-settings-plugins 及 web 子系统文档）；运行 `verify-translation-pairing --write`。
- 重新生成/校验：`gen-tsconfig-paths`、`gen-typert`、`gen-config-catalog`、`gen-tool-catalog`、`gen-client-catalog`、`gen-plugin-packages`、`gen-module-graph`、`gen-kylin-catalog`（若新增 service/event/type link 需要）、`gen-third-party-notices`、`pnpm install --offline`。
- 验证：受影响包聚焦 vitest（web seam/providers/tool-web/ui-settings-web-search/ui-settings-plugins 及相关 e2e 单元）、`tsc -b tsconfig.host.json`/`tsconfig.client.json`、变更文件 oxlint、`pnpm run build`；门禁 `verify-remote-assembly`/`verify-typert-face-dependencies`/`verify-plugin-packages`/`verify-package-dependencies`/`verify-client-ui-i18n`/`verify-css-tokens`/`verify-client-catalog`/`verify-config-catalog`/`verify-tool-catalog`/`verify-default-product-isolation` 等；记录既有基线红项。
- 六维审计与执行状态回写本计划。

## 4. 风险与完成标准

- 风险：QiLin `web-deepseek-api` 旧配置字段用户兼容；若 settings 严格拒绝未知字段，需保留 deprecated 字段解析/迁移，并在代码中标注旧字段不再生效或映射到新字段。
- 风险：QiLin 无 `AgentToolRegistry`/`agent.model`，readiness 用 scoped `tools.restrict` 适配时要避免与其他 scoped restrictions 冲突，并保证 dispose/restart 不泄漏；需测试工具可见性/guidance/执行一致性。
- 风险：移除 Exa/Perplexity 可能影响旧用户自定义配置；按上游与 D9 执行并在计划/README 说明迁移。
- 风险：`web` 新增 Typert Remote 需要 `api-remotes` 生成/挂载与 client package 依赖调整；`ui-settings-web-search` 需要客户端构建/模块表/目录与 e2e 同步。
- 完成标准：内置插件页显示新「网页搜索与获取」页面，Search/Fetch provider 菜单可切换并写入 `web` 配置，legacy/API 设置与凭据可保存；provider list/ready/事件与 tool-web 门控可用；Exa/Perplexity 移除清理完成；相关测试/typecheck/lint/build/门禁通过或仅保留已记录基线红项。

## 5. 批次执行状态

- B1：待开始。
- B2：待开始。
- B3：待开始。
- B4：待开始。
- B5：待开始。

## 6. 执行结果与偏差说明

- B1：已完成。`web` 增加 `WebProviderInfo`/`WebProviderList`、provider `title`/`description`/`ready`、`web/providers-changed` 事件、`searchReady`/`fetchReady`、`listProviders` Remote 与 Typert 产物；`api/remotes` 挂载 `webRemote` 并转发 `web/providers-changed`；8 语言 locale 元数据补齐。
- B2：已完成。`web-search-deepseek` 增加本地化描述、`ready()` 凭据存在性检查与失败引导；`web-deepseek-api` 增加 Search/Fetch 独立 `*BaseURL`/`*ApiKeyEnv` 字段、各自 `ready()` 与描述，保留共享 `apiKey`/`apiKeyEnv`/`baseURL` 兼容回退，不引入账号计费；`web-fetch-http` 增加描述；删除 `web-search-exa`、`web-search-perplexity` 及 python SDK/脚本/目录引用。
- B3：已完成。`tool-web` 增加 `summary`/`searchSummaryMaxChars`、默认 10 结果/10 查询、`ToolArgsError`、无 Agent 的 `ToolContextUnavailableError`、新引导文案，并按 Agent 路由用 `ctx.tools.restrict` 实现 search/fetch 就绪度门控；修复了 Agent 初始路由取 `agent.options.provider`、事件路径使用 selection/header provider 与 `web-search-endpoint-guidance` 中途工具重加问题。
- B4：已完成。新增独立 `@qilin-agent/client-ui-settings-web-search` 包与 8 语言 locale/README，原 `ui-settings-plugins` 移除旧网页搜索卡片；新页面含 Search/Fetch provider 菜单、自动选择说明、provider 描述、Search API 计数、Legacy key/baseURL/maxUses、YAML 只读覆盖标签、provider 列表失败重试与事件刷新；不含账号计费控件；接入 web-app bundle、tsconfig、catalog，更新官方页与 `web-search.expected.md` 浏览器 golden，并让 `web-search-round` 通过 YAML overlay 选择 Search API 对齐上游测试组成。
- B5：已完成。生成/更新 config/tool/client/module-graph/plugin-packages/third-party notices 目录；补齐 web 族、tool-web、新设置包 README/i18n；`api-remotes` 与 web 包 typert 依赖补齐；引入上游 `REPLAY_CREDENTIAL_ENV`（session-snapshot harness、SDK/headless 快照）保持快照中 `web_search` 可见，并刷新受影响的 SDK/headless/web 快照与 sidecar。
- 相对计划的偏差：① 核对上游当前源码后确认默认仍为「未固定 `searchProvider`、按对话模型路由自动选择」（`f47a0a2b52` 已被后续上游保留；基线 pin 只出现在历史提交 `3859913c68`），因此不固定为 Search API；② 不移植 `searchBilling`/`fetchBilling`/账号选项；③ `web-deepseek-api` 保留 QiLin 本地共享字段兼容回退；④ 上游 `docs/subsystems/web.md` 的生成区因仓库既有 60 条未分类类型报错无法由本仓生成器写出，本轮按上游 rc.4 + QiLin 本地 JSDoc 同步手工更新并在 `gen-kylin-catalog.ts` 补齐新类型映射，生成器阻断仍为既有基线；⑤ 旧搜索 provider 按 D9 到期与上游删除执行。

## 7. 六维审计结论

- 死代码：已删除 `web-search-exa`/`web-search-perplexity` 两包及引用；无新增 TODO/FIXME/debugger；oxlint 0 错；`web-search.expected.md` 删除后已按新页面重建。
- 冗余代码：复用 QiLin 现有 `TypertRemoteService`/`@Remote`、`tools.restrict`、primitives `SettingsForm`/`Menu`/`Tag` 与已有 credentials/web 事件；未引入上游账号栈或第二套设置表单；设置页从旧包拆出而非复制两套卡片。
- 安全漏洞：`ready()` 只检查凭据存在性，不读取密钥值、不发起网络；provider 描述与错误消息全部走本地化；Web API 认证继续使用 `ctx.credentials`/启动环境，不新增账号 token；远程事件转发限定在 `web/providers-changed`。
- 功能断点：`web` 的 provider 列表/事件/就绪度、`web-deepseek-api` 的 Search/Fetch 独立配置与能力路由、`web-search-deepseek` 的 `ready()`、`tool-web` 的 summary/默认值/门控、独立网页搜索设置页及 provider 菜单均已接通，相关聚焦测试与浏览器用例通过。
- 接线遗漏：新设置包已接入 `bundle/web-app`、package.json、tsconfig base/host/client、tsdown、8 语言 locale 与 README；web Remote 已进入 `api/remotes` 与 typert 生成；全部目录与文档配对已再生/核对。
- 业务逻辑断点：修复了 Agent 尚未有请求头时把 `deepseek-search-api` 当默认路由、从而在 `deepseek-official` 路由上先隐藏后重加 `web_search` 的时序缺陷；排除旧搜索 provider 与旧设置页开关语义；保留 QiLin「无账号栈、仅 API Key」口径并在本计划登记。

## 8. 验证记录

- `pnpm install --offline --frozen-lockfile`：通过。
- `pnpm exec vitest run packages/web packages/client/ui-settings-web-search packages/client/ui-settings-plugins packages/api/remotes packages/test-support/session-snapshot packages/bundle/base`：37 文件 / 869 测试通过，1 skipped。
- `pnpm exec tsc -b tsconfig.host.json`、`tsconfig.client.json`：通过。
- 变更面 `run-oxlint`：0 warnings / 0 errors。
- `pnpm run build`：通过（461 client artifacts）。
- 浏览器用例：`plugin-config.e2e.ts` 9/11 通过（官方页与网页搜索/获取 provider 选择用例通过；2 个失败为既有基线：子智能体字段说明文案与社区 fixture 行未出现）；`web-search-round.e2e.ts` 6/6 通过；`ptc-round`/`replay-round-trip`/`cordis-tool-round` 通过；快照刷新/回放验证 `web-search-endpoint-guidance` 与全部 28 个 SDK 场景通过。
- 门禁通过：`verify-package-meta`、`verify-client-ui-i18n`、`verify-tool-catalog`、`verify-config-catalog`、`verify-client-catalog`、`verify-plugin-packages`、`verify-module-graph`、`verify-remote-assembly`、`verify-typert-face-dependencies`、`verify-default-product-isolation`、`verify-source-artifacts`、`verify-third-party-notices`、`verify-css-tokens`、`verify-package-readme-model-experience`、`git diff --check`；13 个受影响文档对翻译配对通过。
- 既有基线红项（与本轮无关，仍存在）：`verify-cordis-config`（cua-macos/cua-windows 4 条依赖）、`verify-package-dependencies`（cua 16 条）、`verify-export-jsdoc`（2 条既有缺失）、`verify-kylin-catalog`（60 条既有未分类类型，本轮新增 web 类型已补齐）、`verify-type-equiv`（20 条 agent-team/forge 既有漂移，本轮 `WebSearchSource` 已修复）、`verify-doc-budgets`（packages/README 1003>994）、`verify-md-wrap`（ui-sidebar README）、`verify-md-links`（connectors/mcp/frame-forwarding）、`verify-translation-pairing` 全量中的 2 处既有不同步；快照刷新中 6 个 headless 既有失败（cordis inspect 未知工具、background job id 归一、upstream-skills 未激活告警）与浏览器插件页 2 个既有失败保持原状。
