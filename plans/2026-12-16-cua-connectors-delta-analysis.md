# DSH 电脑自动化操作与连接器插件：QiLin 上游差异分析

日期：2026-12-16
上游参照：`/Users/libing/kk_Projects/deepseek-harness`（0.3.0-rc.2，master 5cbf6b8d61）。

## 结论

截图中的两个开关分别对应上游两类能力：

- **自动电脑操作**：上游 `packages/computer-use/cua` 是带独立 Host/Client/Runtime 的完整插件，提供 `ui-cua` 配置行（`enabled`、`blockSystemInput`、`blockPreview`、`blockAnimations`）、`cuaAccess` Remote、`cua_run_code` 持久程序工具、会话应用面板、投屏与动画；由 `computer-use/cua-macos`、`cua-windows`、`app-cast`、`cua-animations`、`shared-texture/frame-forwarding` 支撑。
- **连接器**：上游 `packages/experimental/client-ui-connectors` 是插件页的“连接器”标签，列出 7 个官方连接器（飞书、企业微信、钉钉、腾讯会议、Notion、腾讯文档、Linear），并管理自定义 MCP 服务器（表单、密钥、OAuth 账号、从 Codex / Claude Code 导入）。Host 依赖 `mcp-manager`、`mcp-account`、`configEditor` 的行级写入、`pluginManager` 与 `credentials`；官方连接器包位于 `packages/connector/*`，依赖 `cli-account`、`upstream-skills`、`connectorAccounts` 与 `mcp-manager`。

## QiLin 现状

- QiLin 已有较旧的 CUA 实现：`packages/experimental/cua`（对象 API、`cua` 原始工具、应用授权）与 `packages/experimental/cua-macos`（Swift 原生 provider），但未接入默认 Web 组合，没有 `ui-cua` 配置与开关，没有 `cuaEnabled` 门控，也没有权限/设置界面；没有 `cua-animations`、`app-cast`、`frame-forwarding`、`cua-windows`、`cua_run_code`、`cuaAccess` Remote、会话应用活动。
- QiLin 已有 `computer-use` 注册表、`mcp-client`、`mcp-servers`（home 补丁层的 MCP 服务器 CRUD）、`credentials`、`config-editor`、`plugin-manager` 与插件页 `plugins.tab` / `plugins.item` 扩展点。
- QiLin 缺少上游较新的基础设施：Split Session Store（`session-store`/`session-data`）、`ptc-runtime`/`tool-registry-ptc`（QiLin 为 `coding-runtime` + `tools` coding 模式）、`agent-preset-registry`、`mcp-manager`/`mcp-account`、`cli-account`、`upstream-skills`、`client-ui-connector-account`、`client-ui-session-panel` 等。
- QiLin 插件页 `plugins.item` 没有行内开关扩展点（`plugins.item.control`），`plugins.tab` 没有自管页面（`openPage`/`page`/`closePage`）。

## 移植面与边界

本次按 QiLin 既有架构移植两个插件的可用闭环，而不是直接复制上游全部新基础设施：

1. **自动电脑操作**：新增常驻 `ui-cua` 插件行与浏览器侧“内置插件”卡片/开关；以配置 `ui-cua.enabled` 持久化，`cuaEnabled` 门控平台 provider 行；复用 QiLin 现有 CUA provider 与原生 helper，不引入上游 `cua_run_code` 独立运行时、投屏/动画、Windows provider、权限 Remote 与会话应用面板。
2. **连接器**：新增 `@qilin-agent/experimental-client-ui-connectors` 实验性组合包，提供插件页“连接器”标签、官方连接器目录展示（图标、简介、功能预览、安装/启停/打开）、自定义 MCP 服务器管理（复用 QiLin `mcpServers` 服务并在面板内提供列表、新增、编辑、启停、删除），以及从 Codex / Claude Code 配置导入的预览与写入（Host 侧扫描与校验）。不移植官方连接器发行包（`connector/*`）、`cli-account`、`upstream-skills`、`mcp-manager`/`mcp-account` 与 OAuth 账号区块；安装入口沿用插件页安装对话框，需要对应官方包在当前 QiLin 版本发布后才可安装。

## 需要补齐的插件页能力

- `plugins.item.control`（keyed）：内置插件卡片与详情页标题旁的共享控制位，`ui-cua` 用它放置开关。
- `plugins.tab` owner props 的 `openPage` / `closePage` / `page`：连接器标签用自己的页面展示连接器预览与自定义服务器表单，插件页在自管页上改用面包屑标题。
