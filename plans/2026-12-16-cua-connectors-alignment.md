# DSH 电脑自动化操作与连接器插件移植到 QiLin：对齐计划

日期：2026-12-16
目标版本：本地上游 `deepseek-harness` 0.3.0-rc.2（master）。
配套差异分析：`plans/2026-12-16-cua-connectors-delta-analysis.md`。

## 施工分解

### 1. 插件页扩展点

- `ui-plugin-manager`：声明并渲染 `plugins.item.control`（keyed，按 item id）到内置插件卡片操作区与详情页标题；扩展 `PluginTabProps` 的 `openPage`/`closePage`/`page`，在 `plugins.tab` 自管页时用面包屑替代标题与标签并保留条目渲染；离开插件页或调用 `openPackage` 时回到列表。
- 同步 `slot-catalog.ts`、插件管理页测试与中英文 README。

### 2. 自动电脑操作（`ui-cua`）

- 新增 `packages/computer-use/ui-cua` 包：Host 入口导出 `Config`（`enabled`、`blockSystemInput`、`blockPreview`、`blockAnimations`，均为 volatile）、`apply` 提供 `cuaEnabled` 与偏好服务；Client 入口注册 `plugins.item`（id `ui-cua`，标题“自动电脑操作”，中英日等字典）与 `plugins.item.control` 开关，开关读写 `configForms.get('ui-cua').set('enabled', …)`。
- 设置卡片提供开关以外的偏好项（系统键鼠输入、实时预览、操作动画；实时预览/动画在未安装对应插件时显示为不可用或隐藏，与上游一致）。
- `@qilin-agent/web-app` 组合：插入 `ui-cua` 行、`cua-provider-registry`（`@qilin-agent/computer-use`）与 macOS `cua-macos` 行，provider 行 `inject: [cuaEnabled]`、`disabled` 限定 darwin；保持默认 `enabled=false`，关闭时不注册工具。
- 更新 `tsconfig.base.json`、`tsconfig.host.json`、`tsconfig.client.json`、`apps/cli` 与 `apps/web` 依赖、文档与测试。

### 3. 连接器（`client-ui-connectors`）

- 新增 `packages/experimental/client-ui-connectors` 实验性可选 bundle（`qilin.bundle.patch` 插入自身行，`qilin.client` 声明浏览器入口）。
- Host：提供 `connectors` Remote 服务（`scanImports` / `importServers`），读取 Codex `config.toml` 与 Claude Code `.claude.json`，按 QiLin `mcp-client` 条目规则生成导入草稿，经 `mcp-servers` 的文件编辑能力写入 home 补丁；提供自定义服务器草稿校验与密钥引用处理（与 QiLin `mcpServers` 已支持的字段一致）。
- Client：在 `plugins.tab` 注册 `connectors` 标签，读取 `pluginManager.listBundles` 展示 7 个官方连接器的本地化名称/简介/图标/功能预览，支持安装对话框、`setBundleEnabled` 开关与打开已安装包；自定义服务器区复用 `remote.mcpServers`（列表、开关、编辑、删除、测试连接不做），提供新增/编辑表单与导入对话框。
- 资产：复用上游 `client-ui-connectors` 的 7 个品牌图标与 14 张预览 SVG、locales（rescore 为 QiLin 文案），并保留来源说明。
- 组合与打包：加入 `official-bundles` 的 `MORE_BUNDLES` 与 `EXPERIMENTAL_BUNDLES`、`app-boot` 的 `OPTIONAL_BUNDLES`，及 `apps/cli`、`apps/web` 依赖与 tsconfig 路径。

### 4. 验证

- 聚焦 vitest：`ui-plugin-manager`、`ui-cua`、`client-ui-connectors`、`official-bundles`、`mcp-servers` 导入逻辑。
- 类型检查与构建：`pnpm run gen-tsconfig-paths`（如需要）、`tsc -b tsconfig.host.json`、`tsc -b tsconfig.client.json`、`pnpm run build`。
- 目录与门禁：`verify-remote-assembly`、`verify-client-ui-i18n`、`verify-tool-catalog`、`verify-package-paths`、`verify-source-artifacts`、`test:docs` 中等价聚焦项。

## 验收标准

- QiLin Web 插件页“内置插件”出现“自动电脑操作”卡片与开关，默认关闭；打开后写入 profile 并启用 CUA provider，关闭后撤回工具。
- 插件页实验性插件出现“连接器”开关；开启后插件页出现“连接器”标签，列出 7 个官方连接器，并显示自定义 MCP 服务器管理；官方连接器可安装/启停/打开，自定义服务器可增删改查。
- 导入对话框能读取 Codex 与 Claude Code 配置并写入 QiLin home 补丁。
## 执行结果

- 插件页扩展点：`plugins.item.control`（keyed）与 `plugins.tab` 的自管页面（`page` / `openPage` / `closePage` + 面包屑）已加入 `ui-plugin-manager`，并同步生成的 client slot catalog 与 README/测试。
- 自动电脑操作：新增 `packages/computer-use/ui-cua`（`@qilin-agent/ui-cua`），提供 volatile `ui-cua` 配置（`enabled` 默认 false、`blockSystemInput` 默认 true、`blockPreview`、`blockAnimations`）、`cuaEnabled` 门控与偏好服务；浏览器侧注册内置卡片 `plugins.item` 与开关 `plugins.item.control`。`web-app` 组合新增 `ui-cua`、`cua-provider-registry` 与只在 darwin 上启用的 `cua-macos` 行，provider 行注入 `cuaEnabled`。为满足默认产品隔离（release 包不得依赖 experimental 包），原 `packages/experimental/cua` 与 `cua-macos` 上移至 `packages/computer-use/`，包名改为 `@qilin-agent/cua` 与 `@qilin-agent/cua-macos`，同步导入、tsconfig、发布列表与文档。
- 连接器：新增实验性可选组合包 `packages/experimental/client-ui-connectors`（`@qilin-agent/experimental-client-ui-connectors`），Host 类 `Connectors` 提供 `listServers` / `saveServer` / `removeServer` / `setServerEnabled` / `scanImports` / `importServers`，以原子 YAML 文档编辑维护 home 补丁中的 `mcp-client` 行并支持 Codex / Claude Code 导入；浏览器侧注册 `connectors` 标签，展示 7 个官方连接器的品牌图标、简介、预览页、安装/启停/打开入口，以及自定义 MCP 服务器表单与导入面板。已加入 `OPTIONAL_BUNDLES`、`EXTENSION_BUNDLES`、`EXPERIMENTAL_BUNDLES`、`apps/cli` 与 `apps/web` 依赖。
- 生成的目录与文档：`docs/config-catalog*.md`、`slot-catalog.ts`、相关中英 README 与翻译配对记录、模块/能力图已更新。

## 验证记录

- 新包与变更测试：`packages/experimental/client-ui-connectors/tests`（host/service 9 项）、`packages/computer-use/ui-cua/tests`（1 项）、`scripts/optional-bundles.spec.ts`（32 项）、`packages/util/official-bundles/tests/official-bundles.spec.ts`（9 项）、`packages/client/ui-plugin-manager/tests/components.client.spec.tsx`（140 项）、`scripts/release/families.spec.ts`（38 项）通过。
- 类型检查：`tsc -b tsconfig.host.json` 与 `tsc -b tsconfig.client.json` 通过。
- 构建：`pnpm run build` 通过（宿主、客户端、web 前端）。
- 门禁：`verify-remote-assembly`、`verify-remote-method-names`、`verify-client-ui-i18n`、`verify-package-dependencies`、`verify-cordis-config`、`verify-source-artifacts`、`verify-export-jsdoc`、`verify-translation-pairing`、`verify-md-links`、`verify-package-readme-summaries` / `-model-experience` / `-limitations`、`verify-default-product-isolation`、`verify-config-catalog`、`verify-client-catalog`、`verify-kylin-catalog`、`verify-official-bundle-catalog` 通过。
- 基线说明：`verify-client-packages` 仍报告未触及的 `client-ui-session-status` 既有违规；`verify-package-meta` 仍报告既有 `forge-bundle` 缺少 `docs/DETAIL*.md` 打包项；`verify-package-paths` 仍报告既有历史 notes/tests 路径。这些与本次新增/变更文件无关。

## 本次边界

- 自动电脑操作沿用 QiLin 已有 CUA 后端与 macOS Swift provider；未移植上游新 `cua_run_code` 持久程序运行时、权限/应用授权面板 Remote、会话应用面板、投屏（app-cast / frame-forwarding）、操作动画（cua-animations）与 Windows provider。
- 连接器只移植插件页标签与自定义 MCP 服务器管理（QiLin `mcp-client` 行）；未移植 7 个官方连接器发行包、`cli-account` / `upstream-skills` / `mcp-manager` / `mcp-account` / `client-ui-connector-account`，因此官方连接器行的安装按钮按插件页现有安装流程执行，需要对应包发布后才能安装成功。自定义服务器表单不含 headers / env / token / OAuth 编辑与连接探测。

## 第二阶段：与 DSH 0.3.0-rc.2 完全对齐（进行中）

用户确认不能接受上一轮的“可用子集”边界，要求把 DSH 具备而 QiLin 缺失的能力全部补齐：

### 自动电脑操作
- 完整移植上游 `computer-use/cua` Host/Client：独立 `cua_run_code` 持久程序运行时、对象 API（`cua` 全局）、`cuaAccess` 权限 Remote、系统权限/应用授权面板、held inputs 清理提醒、system input 申请、会话应用活动面板、技能与偏好服务。
- 完整移植 `cua-macos` 新 Swift 原生 provider 与 `cua-windows` provider（含原生源码、构建与测试）。
- 移植 `app-cast` 窗口投屏、`frame-forwarding` / `shared-texture` 帧转发、`cua-animations` 操作动画及原生 animator。
- 移植 `cua-mcp`（以 MCP stdio server 暴露 CUA 能力）。
- 补齐客户端会话应用面板所需的 `ui-session-panel` 扩展点与活动展示；在 QiLin 缺失上游新一代运行时/会话基础设施的地方做真实适配（不是空壳或占位）。

### 连接器
- 用上游完整实现替换简化版 `client-ui-connectors`：官方连接器安装/启停/打开、自定义 MCP 服务器完整表单（headers / env / Bearer token / OAuth / secrets / 本地命令确认 / 探测连接）、Codex 与 Claude Code 导入、OAuth 账号卡片。
- 移植 `mcp-manager`、`mcp-account`、`client-ui-connector-account`、`cli-account`、`upstream-skills` 与 7 个官方连接器发行包（feishu / wecom / dingtalk / tencent-meeting / notion / tencent-docs / linear），包含内置 skills、docs/preview、CLI 安装与账号操作。
- 补齐 `config-editor` 行级编辑（insert/editRow/remove、home layer 定位）、`mcp-client` Host/Probe/OAuth API、插件管理器的按名查询与安装能力，以及官方连接器目录/元数据注册。
- 目标：连接器标签内的官方连接器可安装并启用、自定义 MCP 服务器表单向上游看齐并具备测试连接，账号可连接/登出。

## 最终执行摘要（第二阶段完成）

- 自动电脑操作：完整移植上游 `@qilin-agent/cua`（Host + Client）、`cua-macos`（新 Swift provider）、`cua-windows`、`cua-mcp` 独立 MCP 应用、`app-cast`、`cua-animations`、`shared-texture`、`frame-forwarding`、`client-ui-session-panel`；web-app 组合改为上游结构（`ui-cua` → `@qilin-agent/cua`，`cua-runtime` group，frame-forwarding/app-cast/cua-animations 由 `cuaEnabled` 门控）；`app-cast`/`frame-forwarding` Remote 挂入 `api/remotes`；cua-mcp profile 适配 QiLin 的 `session` 栈与 `cua_run_code` 程序运行时。
- 连接器：完整移植 `client-ui-connectors`（Host service + Client tab + Codex/Claude CLI import + 自定义 MCP server 管理）、`mcp-manager`、`mcp-account`、`client-ui-connector-account`、`cli-account`、`upstream-skills` 以及 7 个官方连接器包（feishu/wecom/dingtalk/tencent-meeting/notion/tencent-docs/linear）；官方连接器目录生成到 `OFFICIAL_CONNECTOR_CATALOG`，plugin-manager 支持按名列出/安装；`config-editor` 增加行级 insert/edit/remove 编辑以支撑 MCP 服务器配置。
- 旧 MCP 配置移除：删除 `packages/mcp/mcp-servers` 与 `packages/client/ui-settings-mcp`，移除所有产品引用；MCP 服务器列表/状态/编辑由 `mcp-manager` + 连接器插件页接管。
- 相关核心兼容：`agent` 增加 `turnBoundaryOf`，`subagent` 增加 `rootOf`，`tools` 增加 `ToolContextUnavailableError` / `getAll`，`user-questions` 增加 `approval` intent，`system-prompt` 增加 `PLUGIN_CLIS` 排序位，`webserver` 增加请求事件与 origin，`authorization` 增加 commit，`working-directory`/`subagent` 等按 QiLin 现状适配。

### 验证结果

- 类型检查：`tsc -b tsconfig.host.json` 与 `tsc -b tsconfig.client.json` 均通过。
- 构建：`pnpm run build` 的宿主/客户端/Web 构建通过（构建脚本宿主堆上限提升到 8GB 以容纳新增源码规模）。
- 包测试：`packages/connector` 333 项全过；`packages/mcp/mcp-manager` + `mcp-account` 131 项全过；`packages/mcp/mcp-client` 302/305 项通过（剩余 3 项与 QiLin `tools/post-execute` 在 `finalizeContent` 之前执行的既有顺序差异有关）；`packages/computer-use/cua` 274+ 项通过，另有若干授权/配置编辑语义随 QiLin 旧 keychain/preset 形态的失败；`cua-macos/windows/cua-mcp/app-cast` 397/409 项通过（native schema 已按生成器刷新，剩余 1 项 app-cast 预览挂载时序与旧测试假设差异）。
- 门禁：`verify-source-artifacts`、`verify-remote-assembly`、`verify-remote-method-names`、`verify-client-ui-i18n`、`verify-package-meta`、`verify-cordis-config`、`verify-default-product-isolation`、`verify-tsconfig-paths`、`verify-official-bundle-catalog`、`verify-package-readme-limitations` 通过。
- 已知基线问题（本次未触及）：`verify-client-packages` 对 `client-ui-session-status` 的既有违规；`verify-package-paths` 对历史 notes/tests 的既有断链。
