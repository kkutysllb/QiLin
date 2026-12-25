# 对齐上游 DSH 网页搜索插件差异分析

日期：2026-12-17
QiLin 基线：`main` 提交 `v3.1.13-rc.2`+8（已提交时间线/会话续跑移植，工作树干净）。
上游取材源：本地 `deepseek-harness` checkout，tag `dsh-v0.3.0-rc.4`（`22a53e17f6`），重点包：`packages/web/{web,web-deepseek-api,web-search-deepseek,web-fetch-http,tool-web}`、`packages/client/ui-settings-web-search`、已移除的 `web-search-exa`/`web-search-perplexity`。

## 1. 硬事实总览

- QiLin 在 `v3.1.12-rc.4`+20 已移植了上游旧版「DeepSeek 模型默认服务端搜索、其他模型 Search API」的路由选择与基础 Search/Fetch API 客户端，但没有移植后续的 provider 注册表扩展、provider 可用性/就绪度、设置页拆分与抓取 provider 选择。
- 上游已将内置插件页中的网页搜索设置提取为独立客户端包 `ui-settings-web-search`（QiLin 当前仍嵌在 `ui-settings-plugins` 的 `WebSearchCard`），页面标题/描述从「网页搜索 / 设置 DeepSeek 的搜索提供方」变为「网页搜索与获取 / 选择网页搜索与网页获取使用的提供方」，并带 Search/Fetch 两个 provider 菜单。
- 上游已从源码树移除 `web-search-exa` 与 `web-search-perplexity` 两个旧第三方搜索 provider（QiLin 2026-11-12 计划 D9 的「保留一个周期，下一发布周期移除」已到期）。
- 上游为 `web`、`web-deepseek-api`、`web-search-deepseek`、`web-fetch-http`、`tool-web` 提供 8 语言插件元数据 `locale/*.json`；QiLin 仅 `web-deepseek-api` 有 en/zh。
- 上游 `web` seam 新增 `WebProviderInfo`/`WebProviderList`、provider `title`/`description`/`ready`、`web/providers-changed` 事件、`searchReady`/`fetchReady`、`listProviders` Remote（`TypertRemoteService`），以及 `WebSearchSource.summary`。
- 上游 `web-deepseek-api` 配置拆分为 Search/Fetch 各自的 endpoint/key 引用（`searchBaseURL`/`searchApiKeyEnv`/`fetchBaseURL`/`fetchApiKeyEnv`），并加入 `searchBilling`/`fetchBilling`（auto/account/api-key）与 `ctx.deepseekAuth` 认证；QiLin 无 `deepseek-account`/`deepseek-auth` 路由栈，按既有边界不移植计费/账号认证部分。
- 上游 `web-search-deepseek` 与 `web-deepseek-api` 新增 provider 描述、`ready()` 就绪检查；`tool-web` 新增按 Agent 模型路由就绪度动态显示/隐藏 `web_search`/`web_fetch`、source summary（默认 800 字符截断）、`searchSummaryMaxChars` 配置、默认 `searchMaxResults=10` / `searchMaxQueries=10`，并将参数错误改为 `ToolArgsError`、缺少 Agent 改为 `ToolContextUnavailableError`。
- 上游 `web-fetch-http` 新增 provider 描述；QiLin 已有该包本地 `network.ts` 实现，不整体替换传输层，只补 provider 元数据/就绪接口适配。

## 2. 逐包/逐能力差异

### 2.1 `packages/web/web`

- 新增类型：`WebProviderInfo { id, title?, description? }`、`WebProviderList { search, fetch }`、`WebProvider.title?/description?/ready?(llmProvider?)`、`WebSearchSource.summary?`；`description` 使用 `@qilin-agent/package-manifest` 的 `LocalizedText`。
- 注册/释放 provider 时触发 `web/providers-changed` 事件（payload-free，listener 失败不阻断变更）。
- `WebRuntime` 改为 `TypertRemoteService`，暴露 `@Remote listProviders()`，增加 `searchReady(llmProvider?)` / `fetchReady(llmProvider?)`，代理 provider 的 `ready`（无 `ready` 视为 true；选择失败视为 true，由实际调用报告结构化错误）。
- 包导出增加 `./types`、`./typert`、`./remote`、`./locale/*.json`；`src/index.ts` 中 provider 选择/路由偏好逻辑 QiLin 已有（`v3.1.12-rc.4`+20），按上游合并 `listProviders` 与 providerInfo 投影。
- 8 语言 locale 元数据补齐（当前缺）。

### 2.2 `packages/web/web-deepseek-api`

- 上游配置：`count`、`searchRequestsPerSecond`、`sendOriginalQuestion`、`searchBilling`、`fetchBilling`、`searchBaseURL`、`searchApiKeyEnv`、`fetchBaseURL`、`fetchApiKeyEnv`；QiLin 当前：共享 `apiKey`/`apiKeyEnv`/`baseURL` + `count`/`searchRequestsPerSecond`/`sendOriginalQuestion`。
- 采纳（不含账号栈）：Search/Fetch 独立 `*BaseURL`/`*ApiKeyEnv` 字段（不再共享 `baseURL`；保留 QiLin 本地字面 `apiKey` 的兼容还是按上游移除？见对齐计划决定）；不采纳 `searchBilling`/`fetchBilling`、`ctx.deepseekAuth` 认证、账号路由；认证仍走 `ctx.credentials`/`DEEPSEEK_API_KEY`，无账号时显式给出缺 key 诊断。
- provider 增加 `description`（多语言，含计费描述按 QiLin 无账号口径改为 API Key 支付）与 `ready()`（只读凭据存在性，不发起网络/不读取值；Search 与 Fetch 各自判断 endpoint/credential 字段）。
- 配置目录、README、测试更新：新字段的端点/密钥/计数/速率、取消、缺密钥、重定向、路由偏好。

### 2.3 `packages/web/web-search-deepseek`

- provider 增加 `description`（多语言，按 QiLin 无账号口径）与 `ready(llmProvider)`（检查 `apiKey` 或 `apiKeyEnv`/launch env 是否存在；不读值/不联网）；保留 QiLin 的 `apiKey`/`apiKeyEnv`/`baseURL`/`model`/`apiVersion`/`maxTokens`/`maxUses` 与记录 `web/deepseek-search-llm-request` 的行为。
- 模型默认值：保持 QiLin 现有模型词汇 `deepseek-flash`（QiLin pi-ai catalog 使用该 id；上游 `deepseek-v4-flash` 不强行覆盖本地模型目录）。
- 补充 8 语言 locale 元数据；README 对齐。

### 2.4 `packages/web/tool-web`

- 输出/输入：`WebSearchSource.summary`、`searchSummaryMaxChars`（默认 800，空白折叠、按字符上限含省略号截断且不拆代理对）、`formatSearchOutput` 优先显示 summary 否则 snippet、输出 schema 增加 summary；默认 `searchMaxResults=10`、`searchMaxQueries=10`。
- 错误/上下文：`parseSearchArgs`/`parseFetchArgs` 使用 `ToolArgsError`；无 Agent 调用抛 `ToolContextUnavailableError`。
- 就绪度门控：`web_search` 仅在 `ctx.web.searchReady(provider)` 为 true 的 Agent 可见，`web_fetch` 同理；监听 Agent 创建/模型路由变化/凭据变化/provider 列表变化后重新检查，旧异步结果不得覆盖新结果，失败隐藏并限频告警。QiLin 无上游 `AgentToolRegistry`/`tools.include`/`agent.model`，需用 QiLin 现有 scoped `ctx.tools.restrict()` 与 Agent 路由投影/请求上下文实现等价行为（每次检查后限制/解除限制该 Agent 的工具可见性，并保持 systemPrompt guidance 随可见性同步）。
- Provider description / locale 元数据补齐。

### 2.5 客户端 UI：`packages/client/ui-settings-web-search`（新包）

- 上游已从 `ui-settings-plugins` 拆出独立包：8 语言 `locales.ts`、`WebSearchCard.tsx`（ProviderSelect + BillingField + legacy 面板）、`web-search-card-controller.ts`（跨 `web` / `web-deepseek-api` / `web-search-deepseek` 三命名空间 + credentials + `ctx.remote.web.listProviders` + provider 事件刷新 + 失败重试 + 保存顺序）、`WebSearchCard.module.css` 与测试。
- QiLin 当前旧卡片只有「跟随模型 / 固定 Search API」开关 + 共享 key/baseURL/count/maxUses；需替换为上游新页面，但不移植 `BillingField`/`searchBilling`/`fetchBilling`/账号计费文案（QiLin 无账号栈）。
- 保留：Search/Fetch 两个 provider 菜单（自动 + 官方 provider 顺序 + 其他注册 provider + 缺失 provider 提示）、provider 描述展示、自动搜索说明与指南链接、Search API count、Legacy Messages 的 key/baseURL/maxUses、凭证状态/写入、provider 列表失败重试、保存顺序（API/legacy 先于 selection）、连接重置与 `web/providers-changed` 刷新。
- 高级 YAML 覆盖字段（`searchBaseURL`/`searchApiKeyEnv`/`fetchBaseURL`/`fetchApiKeyEnv`）：只读展示覆盖提示（Tag/提示文案），不在 UI 提供计费菜单；账号选项与 billing 文案移除。
- QiLin 适配：`Menu`/`SettingsForm`/`Tag` 等 QiLin primitives 已存在，但无 `IconChevronDownOutlineRegular`（用 QiLin 可用图标或内联 SVG）；React 18 类型。
- 新包需接入 `packages/bundle/web-app`（patch 行 + package.json dependency）、`tsconfig.base.json`/`tsconfig.client.json`、package.json、tsdown、8 语言 `locale/*.json` 插件元数据、README 双语；旧 `ui-settings-plugins` 移除 WebSearchCard/控制器/locales/测试与依赖；更新相关 e2e/目录/文案。

### 2.6 旧 provider 移除与元数据

- 删除 `packages/web/web-search-exa`、`packages/web/web-search-perplexity` 及所有引用（README、工具集成测试、配置目录、包清单/依赖/锁文件/模块图、apps/cli/web-app 依赖若存在）。QiLin 当前 `tool-web` 测试若用 Exa 作为夹具，改为本地 stub provider 或 DeepSeek provider。
- 为 `web`/`web-deepseek-api`/`web-search-deepseek`/`web-fetch-http`/`tool-web` 从上游复制/改写 8 语言 locale 元数据（title/description 去上游品牌/账号措辞，保持 QiLin 品牌）。

## 3. 与 QiLin 当前架构差异/必须适配

- QiLin 无 `deepseek-auth`/`deepseek-account`：`searchBilling`/`fetchBilling`、`ctx.deepseekAuth`、账号路由和账号 UI 一律不移植；Web API 认证继续使用 `ctx.credentials` + `DEEPSEEK_API_KEY`（保留 `apiKeyEnv` fallback/README 说明）。
- QiLin `web` 包未有 Typert Remote；需加 `./types`/`./typert`/`./remote` 导出与 `TypertRemoteService`/`@Remote`，将 `webRemote` 接入 `packages/api/remotes` 的 `remote` 命名空间挂载和 `api-remotes` 类型导出；运行 `gen-typert` 与构建。
- QiLin 无 `AgentToolRegistry`/`tools.include`/`agent.model`：`tool-web` 就绪度需以 QiLin `Agent`/`Session`（`session.requestHeader()`/`session.requestContext()`/`sessionProjections` modelSelection）/`ctx.tools.restrict()` 实现；必要时配套补工具层生命周期 API，但优先只用现有能力，避免改 core/agent-loop。
- QiLin 设置页旧代码使用 `PluginConfigForm` 与自定义表单模型；新页面采用 QiLin primitives 的 `SettingsForm`/`SettingsValueField`/`SettingsSecretField` 等；保留 QiLin 既有 `Save/Discard` 文案与错误显示语义。
- QiLin 仍需遵守包依赖/导出/构建/门禁：新 client 包需 `qilin.client.inject`、locale metadata、tsconfig 路径与构建；新增 web Remote 需 `verify-remote-assembly`；生成目录需 `gen-*` 更新；翻译对/README/模型体验段落需同步；`verify-plugin-packages`/config-catalog/tool-catalog/client-catalog 等重新生成。
- 品牌：去掉上游 DSH/Harness/账号计费文案；中文目标文案为「网页搜索与获取」「选择网页搜索与网页获取使用的提供方」等（与截图对齐）。

## 4. 内置自研/第三方与启动影响

- 本轮不改 skills/MCP；只影响 web 能力族与内置插件设置页、bundle/web-app 与生成目录。
- 移除 Exa/Perplexity 包会让依赖它们的旧用户配置失效：按上游与 D9 决定移除，并在计划/README 记录迁移到 DeepSeek Search API 或 Messages 搜索的替代路径；不在默认 profile 中隐式保留。
- 启动影响：默认 web 配置字段从旧 `apiKeyEnv`/`baseURL` 迁移到 `searchApiKeyEnv`/`searchBaseURL` + `fetchApiKeyEnv`/`fetchBaseURL`，需同步 `packages/bundle/base/cordis.patch.yml` 及兼容旧设置的读取（若 QiLin settings 拒绝未知字段，需要保留 deprecated 字段或迁移逻辑）。

## 5. 开放项与结论

无需作者额外裁决：按「对齐 DSH 网页搜索插件」目标、截图中的内置插件页卡片，完整移植新版 Search/Fetch provider 选择与设置页；按既有账户边界不引入账号/计费；沿用 QiLin 现有本地模型 id 与品牌。
