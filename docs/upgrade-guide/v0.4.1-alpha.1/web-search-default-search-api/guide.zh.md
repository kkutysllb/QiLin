---
kind: upgrade-guide
description: "没有配置搜索提供方时，网页搜索在所有模型路由上都使用 DeepSeek Search API，而此前使用 DeepSeek 模型的会话使用旧版 Messages 搜索；WebSearchRequest 没有 llmProvider。"
---

# 未配置的网页搜索在所有模型路由上使用 DeepSeek Search API

[English](guide.md) | 中文

## 变更

过去，没有配置 `web.searchProvider` 时，`@qilin-agent/web` 为 DeepSeek 模型路由上的模型请求运行 `deepseek-official` 搜索提供方（旧版 Messages 搜索），在其他路由上运行 `deepseek-search-api`。现在，只要 `deepseek-search-api` 已注册且可用，它就在所有路由上以及模型请求之外运行。交付的 profile 不配置搜索提供方，因此所有使用 DeepSeek 模型且没有已存选择的会话都受影响。

这类会话中的一次搜索是一次 DeepSeek Search API 请求。它按成功搜索的次数计费（2026-12-26 [Search 指南](https://api-docs.deepseek.com/guides/search)标价为每 1,000 次 5 元），而不是作为按 token 计费的辅助 Messages 模型请求；它发送 `@qilin-agent/web-deepseek-api` 解析的凭据（`apiKey` 或 `apiKeyEnv`，默认 `DEEPSEEK_API_KEY`），并且不向会话日志追加 `web/deepseek-search-llm-request` 事件。QiLin 没有账号计费路由；该调用计入所配置的 DeepSeek API Key。其端点默认为 `https://api.deepseek.com/v1/tools/search`；网关使用其他地址时，用部署的 Search API 基础地址（含路径前缀、不含操作名）配置 `web-deepseek-api.searchBaseURL`。

在「网页搜索与获取」设置页，**网页搜索提供方**菜单中的**自动选择**会显示 DeepSeek Search API 的结果数与计费说明。`web_search` 的图片搜索只在 DeepSeek Search API 上运行；DeepSeek 服务端搜索会以 `WEB_IMAGE_SEARCH_UNSUPPORTED` 使它失败。已存的 `web.searchProvider`、自行设置它的组合，以及 `QILIN_WEB_SEARCH_PROVIDER` 不受影响。

`@qilin-agent/web` 的 `WebSearchRequest` 没有 `llmProvider` 字段。

## 迁移

1. 接受这一默认值时无需修改。确认：**网页搜索提供方**菜单显示**自动选择**，并显示 DeepSeek Search API 的结果数与计费说明，且使用 DeepSeek 模型的会话中的搜索不追加 `web/deepseek-search-llm-request` 事件。
2. 要继续使用 Messages 搜索，在该菜单中选择 **DeepSeek 服务端搜索**并保存，或在 `@qilin-agent/web` 条目的 `config` 中把 `searchProvider: deepseek-official` 与 `fetchProvider: http` 一起设置，或导出 `QILIN_WEB_SEARCH_PROVIDER=deepseek-official`。确认：搜索会追加一个 `web/deepseek-search-llm-request` 事件。
3. 网关不提供 Search API 路径时，执行第 2 步，或把 `web-deepseek-api.searchBaseURL` 与 `searchApiKeyEnv` 设为提供 Search API 的端点。确认：`web_search` 返回来源。
4. 在调用 `ctx.web.search()` 的代码中，从请求对象里删除 `llmProvider`。
