---
description: "插件页“连接器”侧栏分区：列出官方连接器，管理自定义 MCP 服务器，并支持多来源导入。"
kind: "package-bundle"
---

# @qilin-agent/experimental-client-ui-connectors

[English](README.md) | 中文

## 概述

这个实验性可选组合包在插件页的「已安装插件」侧栏新增**连接器**分区。分区以品牌图标列出官方连接器，通过插件页的安装对话框安装未安装的连接器，启停已安装的连接器并打开其组合包页面。在官方列表下方，标签管理保存在 QiLin home 补丁层 `mcp-client` 行中的自定义 MCP 服务器，并支持从 Codex、Claude Code、Kimi Code、ZCode 与 Antigravity 配置文件导入服务器。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [模型体验](#model-experience)
- [已知限制与后续工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

在 **插件 → 实验性插件** 中开启**连接器**，「连接器」分区随后出现在插件页的「已安装插件」侧栏中。每一行官方连接器显示品牌图标、名称与简介；在运行版本可知时，未安装连接器显示**安装**，点击后以 `package@version` 打开插件安装对话框。已安装连接器带启停开关，点击标题打开组合包页面。

**添加 MCP 服务器**打开内联表单，可填写本地命令或远程 URL。本地命令需要确认 QiLin 会以用户权限在本机运行；远程地址只接受 http 或 https。保存后的行位于 `$QILIN_HOME/cordis.patch.yml`。**导入 MCP 服务器**扫描 `$CODEX_HOME/config.toml`（或 `~/.codex/config.toml`）、`$CLAUDE_CONFIG_DIR` 下的 `.claude.json`（或用户主目录）、`$KIMI_CODE_HOME` 下的 `mcp.json`（或 `~/.kimi-code`）、`~/.zcode/cli` 下的 `config.json` 与 `~/.gemini/config` 下的 `mcp_config.json`，预览用户级与项目级服务器，标出不受支持或名称冲突的条目，并且只写入选中的远程 URL 或命令——不复制请求头、环境变量、令牌与 OAuth 设置。五个文件的列表共用轨道上的同一个来源开关：滑块滑到按下的按钮下方，按钮保持一行，轨道在对话框放不下时横向滚动。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>维护者细节 — 点击展开</summary>

Host 类 `Connectors` 继承 `TypertRemoteService`，提供 `listServers`、`saveServer`、`removeServer`、`setServerEnabled`、`scanImports` 与 `importServers`。`src/file.ts` 通过 YAML 文档 API 只修改受管的 `mcp-client` 配置键，保留注释与其他节点；写入串行、原子且权限为 0600。导入摘要绑定预览时的文件内容与解析后的目标；文件变化或仍被占用的条目会被跳过。浏览器半区挂载自己生成的 Remote 贡献，经 `ctx.pluginSections` 贡献 `connectors` 分区并把其详情视图挂在 `plugins.section.detail` 下，再经 `remote.pluginManager.listBundles` 读取官方组合包状态。一次导入完成后，store 会经 `ctx.pluginNavigation.openSection('connectors', …)` 打开第一个导入服务器的详情。

</details>

-----

<a id="model-experience"></a>
## 模型体验

### 自定义 MCP 服务器工具

#### 模型看到什么

保存或启用自定义服务器会写入 `mcp-client` 行；home 补丁重载后，该服务器为后续请求注册 `mcp__<serverName>__*` 工具。列出与导入本身不增加提示词或工具文本。

#### Token 影响

每个启用的服务器都会把工具 schema 与服务器指令加入每次请求，直到停用或移除。

#### KV Cache 影响

新增、启用、停用或删除服务器会改变工具定义前缀，可能使从第一个变化的定义开始的提供方缓存失效。

## 已知限制与后续工作

<a id="known-limitations-and-deferred-work"></a>

- **不包含官方连接器发行包** — 标签列出 QiLin 规划的官方连接器包名并打开安装对话框，但厂商连接器组合包及其 CLI/MCP 账号集成是独立包，本次未移植。
- **自定义服务器表单有限** — 请求头、环境变量、Bearer 令牌、OAuth 设置与连接探测不可编辑；行中已有的非受管键会保留。
- **仅 home 补丁层** — 自定义服务器位于 home 补丁，并且只从该文件读取，不汇总所有组合层。

<a id="dev-note"></a>
### 开发备注

品牌图标、功能预览图、语言词典与组合包详情文档来自上游 `client-ui-connectors` 包，并已改写为 QiLin 名称。
