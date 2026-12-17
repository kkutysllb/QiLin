---
description: "qilin Web 客户端「插件」页上的「网页搜索与获取」设置页：web 命名空间下每个能力各自的提供方菜单、web-deepseek-api 下的 Search API 结果数，以及 web-search-deepseek 下的传统 Messages 搜索设置。"
kind: "package-reference"
---

# @qilin-agent/client-ui-settings-web-search

[English](README.md) | 中文

## Summary

在侧边栏打开**插件**，在官方分组选择**网页搜索与获取**，即可选择网页搜索与网页获取使用的提供方。每个能力有自己的菜单：官方提供方靠前，其余已注册提供方按注册顺序跟随；部署未组合任何提供方时提供**自动选择**。页面编辑 Host 命名空间 `web`（选择）、`web-deepseek-api`（Search API 结果数与只读的 YAML 端点覆盖）与 `web-search-deepseek`（传统 Messages 搜索）；Host 提供 `web` 时页面存在。

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

**网页搜索提供方**先把 DeepSeek Search API 与 DeepSeek 服务端搜索列出，再列出其他已注册的搜索提供方。选择 DeepSeek Search API 显示**每次搜索结果数**（1–50）；选择传统服务端搜索显示其 API Key、Messages **Base URL** 与**单次请求最多搜索次数**。**网页获取提供方**列出本机直接获取与 DeepSeek Fetch API；Fetch API 在此没有自己的设置项。注册时带描述的提供方会在菜单下方展示描述；Host 不再注册的已选 id 保持可选并标注「未加载」。自动搜索会说明当前会话模型选用的提供方，并附搜索与获取指南链接。

API Key 不经过设置响应：页面通过凭据域写入旧版小节所引用的名称（默认 `DEEPSEEK_API_KEY`），并报告 Host 是否已持有。YAML 中设置的端点字段（`searchBaseURL`/`searchApiKeyEnv`/`fetchBaseURL`/`fetchApiKeyEnv`）在此只读：以标签列出覆盖字段，不提供控件。一次**保存**按「API 小节 → 传统小节 → 选择」的顺序写入，选择只在其使用的设置落盘后生效；被拒绝的小节保留全部草稿供修改。选择的提供方与部署组合值相同时清除用户覆盖，而不是存一份副本。

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

Host 半边是空的 `apply`，只为让该包持有一个 Loader 行，客户端模块系统据此为它提供浏览器半边。浏览器半边通过 `ctx.configForms.get` 绑定每个命名空间，并在 `ui-primitives` 的共享 `SettingsFormModel` 上暂存编辑：`WebSearchCardController` 每个命名空间一个表单，从 `ctx.remote.web.listProviders()` 计算菜单（官方提供方靠前），并在 `web/providers-changed` 与 `connection/reset` 时重读列表。密钥控件在 selection 表单里以 secret write 暂存，保存时按草稿所属引用调用 `ctx.remote.credentials.set`，并在设置发布后重读 `credentials/describe`（按发布波次合并）；控件消失或引用改名时丢弃草稿。`credentials/reference-updated` 刷新徽标；页面通过 `ctx.configForms.whileServed` 监听 `web` 命名空间注册进 `plugins.item`。

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [ui-plugin-manager](../ui-plugin-manager/README.zh.md) — 「插件」页与页面注册进入的 `plugins.item` 槽位。
- [ui-settings](../ui-settings/README.zh.md) — 设置作用域与页面依赖的 served-namespace 监听。
- [ui-primitives](../ui-primitives/README.zh.md) — 各小节渲染的设置表单模型与字段。
- [web](../../web/web/README.zh.md) — 菜单读取的 web 服务提供方注册表与 Remote。

-----

<a id="model-experience"></a>
## Model Experience

无：本包是浏览器侧设置界面，不注册任何模型面。

#### KV Cache effect

无；本包既不组装也不发送 provider 请求。

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **YAML 端点覆盖只读** — 部署组合设置的 `searchBaseURL`/`searchApiKeyEnv`/`fetchBaseURL`/`fetchApiKeyEnv` 仅以标签列名，无法在此编辑；修改需改组合配置。
- **提供方列表只在三个信号下重读** — 提供方注册变化、重连与**重试**；Host 在其他时机注册的提供方等到下一个信号出现。
- **无计费选择** — 页面不提供凭据方式菜单；认证跟随 QiLin 凭据域与 `DEEPSEEK_API_KEY`。

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
