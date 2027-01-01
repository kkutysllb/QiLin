# Agent Note: DeepSeek Search API 作为默认搜索提供方，以及通过 `web_search` 搜索图片

Status: implemented

[English](2026-12-26-search-api-default-and-web-search-image-search.md) | 中文

## 问题

DeepSeek Search API 新增了图片搜索：`text_to_image` 按文本查询查找图片，`image_to_image` 查找与查询图片匹配的图片，可以裁剪到一个区域，也可以用文本收窄。QiLin 在同一个 `web_search` 工具背后有两个 DeepSeek 搜索提供方，而默认运行的那个无法提供图片搜索。没有配置提供方时，[提供方选择](../architecture/2026-06-24-web-capability-seam.zh.md)为使用 DeepSeek 模型的会话运行 Messages 搜索，因为该搜索不按次收费，而 Messages 服务端搜索不返回图片结果。因此，面向模型的图片搜索需要一个具备该能力的提供方、一种服务与所有提供方共用的请求类型，以及一种让模型指代查询图片的方式，因为模型无法复现图片的字节。

## 决策

### 未配置的搜索运行 Search API

没有配置搜索提供方时，只要 `deepseek-search-api` 已注册且可用，`@qilin-agent/web` 就在所有模型路由上以及模型请求之外运行它；之后才是“恰好一个可用”规则（[web 服务](../../../../packages/web/web/README.zh.md)）。路由不参与选择，因此 `WebSearchRequest` 没有 `llmProvider`，而 `searchReady(llmProvider)` 把路由传给选中提供方的 `ready()`。Messages 搜索（`deepseek-official`）只在 `searchProvider` 或 `QILIN_WEB_SEARCH_PROVIDER` 选中它时运行，这样网关提供 Messages 搜索却不提供 `/v1/tools/search` 的部署仍可使用它。随附的 base 不设置 `searchProvider`，挂载两个搜索提供方与 Search API 的抓取提供方，并把 `fetchProvider` 固定为 `http`（[base 组合](../../../../packages/bundle/base/cordis.patch.yml)）。这取代了[随附组合中的默认 Web 搜索](2026-07-31-web-default-search.zh.md)中记录的默认搜索提供方；该记录中的凭据解析、端点、超时与 Messages 辅助请求仍描述 Messages 提供方。

搜索为自动选择时，设置页点明宿主运行的提供方是 DeepSeek Search API，并显示其结果数与按次计费说明；页面不提供计费方式选择菜单，认证沿用 QiLin 的凭据域与 `DEEPSEEK_API_KEY`。QiLin 没有账号登录栈，因此每个 Search API 请求都使用 API key。

### 图片搜索是搜索提供方的可选操作

`ctx.web.searchImages(request)` 在 `search()` 会选中的提供方上运行。提供方通过实现可选的 `WebSearchProvider.searchImages` 来提供它；选中的提供方没有它时，服务以 `WEB_IMAGE_SEARCH_UNSUPPORTED` 失败，不会改用其他提供方。`WebImageSearchRequest` 要求给出 `query`、`image`，或两者。查询图片是 `{ kind: 'url', url }` 或 `{ kind: 'bytes', data }`，可带一个以左上角为原点、按比例表示的区域（`xMin`、`yMin`、`xMax`、`yMax`）。结果复用 `WebSearchSource`，每个来源都带有 `image`：图片的加载地址，以及可选的 `thumbnailUrl`、`originUrl` 与 `alt` 文本。

Search API 提供方把请求映射为 `text_to_image` 或 `image_to_image`，并使用文本搜索的端点、凭据、按次计费方式和请求速率窗口（[Search API 提供方](../../../../packages/web/web-deepseek-api/README.zh.md)）。它发送不带 `data:` 前缀的标准 base64 图片、映射为 `x_min`/`y_min`/`x_max`/`y_max` 的区域、`need_content: false`、受配置条数与请求 `maxResults` 约束的 count，以及文本搜索同样发送的可选 `ori_question`。Search 服务无法下载的查询图片地址以 `WEB_SEARCH_IMAGE_UNREACHABLE` 失败，工具随后要求模型改传会话图片，或去掉 `image` 并设置 `type`。Search API 没有给这种失败单独的错误码，因此请求在解析 HTTP 响应的位置，依据 HTTP 400 状态码加 JSON 响应体中的错误详情来识别它。Messages 提供方实现 `searchImages` 只是为了在读取凭据之前以 `WEB_IMAGE_SEARCH_UNSUPPORTED` 拒绝调用，这样它的消息可以点名设置页和应当选择的 DeepSeek Search API（[Messages 提供方](../../../../packages/web/web-search-deepseek/README.zh.md)）。

### `web_search` 接受 `type` 与 `image`

一个工具返回两种结果（[工具](../../../../packages/web/tool-web/README.zh.md)）。`type` 是默认的 `web`，或 `image`。`image` 包含 `source` 与可选的 `region`，意味着返回图片，使 `queries` 变为可选，并且最多允许一条查询，因此以图搜图是只携带一次图片的一个请求。`source` 是不带凭据的 http(s) URL，或会话中的一张图片：Session 当前消息中包含的图片，例如用户附加的图片或 `read_image` 返回的图片。模型用请求中随图片显示的 sha256 标识或只读路径指代它，只接收文字的模型用请求中代替图片显示的标识指代它；工具把这个名字与会话中的图片比对，从可选的 `ctx.attachments` 服务读取已存储的字节，拒绝超过 32 MiB 的图片，再把字节交给服务。工具不按路径读取任何文件；缺少附件服务会让调用失败。所有提供方使用同一份 schema。模型以文本形式收到每个来源的一个图片地址（来源行下为 `  Image: <url> — "<alt>"`），presentation 元数据携带匹配到的图片及其可选缩略图字段，供搜索卡片使用。

`image` 的描述写明：按文字描述找图时不填它，改把 `type` 设为 `image`；一条查询的上限写在 `queries` 的描述里。这些描述与采用的参数措辞是所选参数的面向模型约定；`image.source` 失败时，错误同时给出两种做法：改传会话图片，或去掉 `image` 并设置 `type`。

## 考虑过的替代方案

**在 DeepSeek 路由上保留 Messages 搜索为默认，只把图片搜索交给 Search API。** 这样同一个**自动选择**条目要遵循两套计费规则，而默认的文本搜索仍停留在 DeepSeek 不再推荐用于搜索的提供方上。

**在 Messages 提供方上用 `deepseek_web_search` 服务端工具提供以图搜图。** 上游实测发现它只在用户消息带图片时执行图片搜索，返回的是原站地址而没有托管缩略图，也不接受区域或结果数，结果还随辅助消息的措辞而变化。DeepSeek 联网工具指南要求 Agent 改用 Search API。

**单独的 `image_search` 工具。** 它会重复 `web_search` 的查询扇出、就绪检查和结果卡片，每个请求也要声明两个搜索工具。

**把文件路径作为 `image.source`。** 工具会读取模型点名的文件并发给搜索服务。工具声明 `host: 'independent'`，因此路径会在宿主机器上、绕过所有文件访问检查被读取；搜索结果返回的文本也可能诱导模型发送本地图片。工作区文件通过 `read_image` 进入搜索，由它应用该次调用的文件访问与执行宿主策略。

**在查询图片旁附多条查询。** 每条查询都是独立请求，会把图片重新编码并上传一次，而且每个请求都计费。

**`base64` 工具参数。** 模型并不持有它看到的图片字节；这个参数会留在会话日志以及之后的每个请求里。

**在选中的提供方没有图片搜索时隐藏 `type` 与 `image`。** 声明的 schema 会随一次设置修改而改变，并终止缓存请求前缀的复用；跳过 schema 的调用方仍会到达该提供方。改由选中的提供方带指引拒绝调用。

**图片搜索回退到另一个提供方。** 现有的不回退规则仍然适用：回退会把查询或用户图片发给用户没有选择的端点，并改变计费。

**把 `count`、`need_content` 与 `localization` 暴露给模型。** 结果上限仍是部署设置，`web_fetch` 返回页面内容，而 `localization` 是模型不知道的 IP 地址。

**把缩略图作为图片内容发给模型，或把它们存成附件。** 每次搜索都会下载最多 `searchMaxResults` 张图片，把 token 加入对话或把字节加入附件存储。两者都在等待需要模型检查结果的消费方；在此之前，卡片加载提供方托管的地址，这些地址 7 天后过期。

## 后果

- 默认下的每次搜索都按成功的 Search API 请求计费，而不是按辅助模型请求的 token 计费，也不再追加 `web/deepseek-search-llm-request` 事件。[升级指南](../../../../docs/upgrade-guide/v0.4.1-alpha.1/web-search-default-search-api/guide.zh.md)列出了为保留 Messages 搜索或运行没有 `/v1/tools/search` 网关的用户准备的步骤。
- 图片搜索在默认组合下可用；用户选择 DeepSeek 服务端搜索时，它以带指引的错误失败。
- 用作查询图片的会话图片会离开本机：其存储字节发送给选中的搜索提供方。工具不发送其他本地数据。
- 按工作区文件搜索需要两次调用：先 `read_image`，再用返回的图片调用 `web_search`。
- 提供方托管的图片与缩略图地址在 7 天后过期。
- QiLin 没有账号路由或计费选择界面；Search API 请求使用 DeepSeek API key，按次计费说明出现在提供方描述中。

## 验证

提供方测试覆盖请求映射、空结果、畸形响应、独立与默认 base、凭据解析、取消与空配置，位于 `packages/web/web-deepseek-api/tests/`；服务与选择测试覆盖首选提供方、`searchImages` 与不支持时的拒绝，位于 `packages/web/web/tests/web.spec.ts`；工具测试覆盖 schema、会话图片匹配、32 MiB 拒绝与错误指引，位于 `packages/web/tool-web/tests/tool-web.spec.ts`。[Web 搜索回放](../../../../apps/web/tests/web-search-round.e2e.ts)固定随附默认的 Search API 结果以及辅助请求事件的缺失。设置页把 Automatic 描述为使用 DeepSeek Search API、按次计费且由所配置的 DeepSeek API Key 承担（`packages/client/ui-settings-web-search/src/client/locales.ts` 的 `searchAutoHint` 及其 README），在 Automatic 选择下显示 Search API 的结果数，并且因为 QiLin 没有账号路由而不提供账号计费菜单。对话中的网页卡片通过 `WebBlock` 渲染提供方托管的图片缩略图，工具行也提供图片预览。
