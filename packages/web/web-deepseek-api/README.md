---
description: "DeepSeek Search and Fetch API providers, their shared authentication and transport, endpoint configuration, and normalized results."
kind: "package-reference"
---

# @qilin-agent/web-deepseek-api

English | [中文](README.zh.md)

## Summary

Search and fetch the web through the DeepSeek Search and Fetch APIs: one direct request per operation, without an auxiliary model request. The plugin registers `deepseek-search-api` and `deepseek-fetch-api`, which share one credential and one API base, and authenticates with an API key resolved per operation. Search returns titles, URLs, available snippets, available publication dates, and image addresses for image search; Fetch returns page Markdown. Messages search stays in [qilin-web-search-deepseek](../web-search-deepseek/README.md); the model-facing tools live in [qilin-tool-web](../tool-web/README.md).

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

Mount the plugin alongside `qilin-web` and select its providers independently on **Plugins > Built-in plugin settings > Web search and fetch**; a saved selection applies to the next operation. The package reads one live settings section per operation, and each capability resolves its own endpoint and credential reference before falling back to the shared values. Both providers declare localized picker descriptions and a `ready()` check that only inspects credential presence, without reading the key or sending a request.

```yaml
- name: '@qilin-agent/web'
  config:
    searchProvider: deepseek-search-api
    fetchProvider: deepseek-fetch-api
- name: '@qilin-agent/web-deepseek-api'
  config:
    searchBaseURL: https://gateway.internal/api/v1/tools
    searchApiKeyEnv: DEEPSEEK_API_KEY
    fetchBaseURL: https://gateway.internal/api/v1/tools
    fetchApiKeyEnv: DEEPSEEK_API_KEY
```

| Field | Default | Meaning |
|---|---|---|
| `apiKey` | omitted | Literal API key; prefer a credential reference |
| `apiKeyEnv` | `DEEPSEEK_API_KEY` | Shared credential reference resolved for each operation when the capability has no own reference |
| `baseURL` | `https://api.deepseek.com/v1/tools` | Shared Search and Fetch API base including its deployment path prefix; append `/search` or `/fetch` |
| `searchBaseURL` | shared `baseURL` | Search API base including its deployment path prefix; `/search` is appended |
| `searchApiKeyEnv` | shared `apiKeyEnv` | Credential reference resolved for Search when set |
| `fetchBaseURL` | shared `baseURL` | Fetch API base including its deployment path prefix; `/fetch` is appended |
| `fetchApiKeyEnv` | shared `apiKeyEnv` | Credential reference resolved for Fetch when set |
| `count` | `10` | Search API results per search, an integer from 1 to 50; a smaller `maxResults` on the request wins |
| `searchRequestsPerSecond` | `5` | Most Search requests this plugin instance starts in any one-second window; later searches wait and the wait counts against the caller's timeout |
| `sendOriginalQuestion` | `true` | Send the triggering human prompt, cut to 128 characters, as the Search API's `ori_question` |

Fill `searchBaseURL` or `fetchBaseURL` (or the shared `baseURL`) with the complete API base, including its path prefix and excluding the operation name. The default reaches `https://api.deepseek.com/v1/tools/search` and `https://api.deepseek.com/v1/tools/fetch`; a deployment with another prefix, such as `/api/v1/tools`, needs its complete base. A capability with only its `*BaseURL` set uses the shared credential reference, and one with only its `*ApiKeyEnv` set uses the shared base.

While no search provider is configured, `web_search` selects this provider (`deepseek-search-api`) on every model route except the DeepSeek ones, and outside a model request; conversations on the DeepSeek model routes default to the Messages-API search provider (`deepseek-official`) instead. An explicit `searchProvider` setting overrides either default. Search requests from one plugin instance are spaced to the configured per-second limit; other processes and clients on the same account share the service limit without coordination.

Run the real API tests with `DEEPSEEK_API_KEY` and `DEEPSEEK_SEARCH_API_TEST_BASE_URL`; both are required, and the latter includes the API path prefix.

### Authentication

A non-empty literal `apiKey` wins over `apiKeyEnv`; the reference resolves through `ctx.credentials`, or the launch environment when that service is absent. Requests carry `Authorization: Bearer`. Credential resolution and endpoint selection share one settings snapshot. QiLin ships no account-token route, so every operation authenticates with this key.

### Results and failures

The Search API receives `query`, `count` (the configured count, or the request's smaller `maxResults`), `need_content: false`, and, unless `sendOriginalQuestion` is off, `ori_question`: the text of the initiating Session's latest human prompt with whitespace collapsed and cut to 128 characters. A search outside a Session or without such a prompt omits it. The provider maps `results[].snippet` directly and maps nullable `date` to optional `publishedAt`. An empty results array is successful.

`searchImages()` sends `type: "text_to_image"` with `query` when the request carries no image, and `type: "image_to_image"` when it does: `image.url` for an address, or `image.base64` with the bytes this provider encodes, the optional `image.region` as `x_min`, `y_min`, `x_max`, and `y_max`, and the optional `query`. Both send `count`, `need_content: false`, and `ori_question` as a text search does, use its endpoint and credential, and share its request-rate window. Each result maps as a text result and adds `image`: `url` is the hosted `image.url`, or `image.originurl` when the service returns no hosted copy; `thumbnailUrl` is `image.thumbnail_url`; `originUrl` is `image.originurl` when it differs from `url`; `alt` is `image.image_alt`. A result that names neither image address is dropped. The hosted addresses are temporary: per the [Search guide](https://api-docs.deepseek.com/guides/search), they stay valid for 7 days and answer HTTP 410 afterwards. When the service cannot download a query image address, it answers HTTP 400 and the search fails with `WEB_SEARCH_IMAGE_UNREACHABLE` and the service's message, without endpoint guidance. The API gives this failure no error code, so the request names it from the HTTP 400 status together with the error text of the JSON body; another status with the same text stays `WEB_PROVIDER_ERROR`, and so does a gateway response that replaced the text.

Fetch sends `url` and returns the original Markdown as a text body with HTTP status 200, because the API answers with an error status when the target yields no usable content. Its URL is the requested URL: the API reports no final redirected URL.

A blank or unparseable capability base (or the shared base) makes that provider unavailable, and a `count` outside 1 to 50 makes Search unavailable. Missing credentials fail with `WEB_PROVIDER_CREDENTIAL_MISSING`; cancellation uses `WEB_ABORTED`; transport, HTTP, and malformed response failures use `WEB_PROVIDER_ERROR`. Redirects are rejected before contacting their target. Non-success Fetch API statuses are retrieval failures, not target-page statuses. Dispatch failures identify the endpoint and the capability’s `searchBaseURL` or `fetchBaseURL` settings field (or `baseURL` when shared). No automatic retry or provider fallback occurs.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The [plugin](src/index.ts) reads its settings once per operation and registers both providers. The [Search provider](src/search.ts) validates response JSON before returning service results; the [Fetch provider](src/fetch.ts) validates the Markdown body. The [transport](src/transport.ts) owns credential resolution, cancellation, redirect rejection, and failure guidance. Search and Fetch API calls emit no auxiliary request event: the Search API needs no auxiliary model turn, so there is no request to record. Tool calls and results retain their normal Session logging.

See the [web subsystem](../../../docs/subsystems/web.md) for service types and [tool-web](../tool-web/README.md) for bounded model output.

</details>

-----

<a id="model-experience"></a>
## Model Experience

### Conversation tool results

#### What the model sees

The `web_search` and `web_fetch` tools render sources or Markdown with an external-content notice. Fetch results carry the requested URL and HTTP 200. Errors retain actionable credential or endpoint guidance. Search sends the query, with the triggering question, directly to the Search API. An image search adds each source's image address and alt text, and sends the query image address or bytes to the Search API.

#### Token effect

No auxiliary model tokens are consumed. Conversation result tokens scale with returned snippets or Markdown and are bounded by the consumer. API retrieval billing is independent of model tokens.

#### KV Cache effect

Tool results append after the existing conversation prefix. Provider registration adds no model context.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- The shared search request does not expose `localization`; the provider requests snippets only and does not consume `summary`, `site_name`, `site_icon`, or full search content.
- An image search returns addresses, not image bytes. The hosted `image.url` and `image.thumbnail_url` expire 7 days after the search, and `image.originurl` can be unreachable. The Search API downloads a query image address itself; passing the image bytes avoids that download.
- The provider sends `ori_question` because the guide documents it as an intent signal; the adapter ignores any response term that would rank by it.
- API query and URL constraints are enforced by the remote service. Fetch exposes neither the target status nor the final redirect URL, so results report HTTP 200 and the requested URL; the provider discards the API's page title.
- Availability checks cannot query asynchronous credential stores. A configured resolver can still fail with a missing-credential error when called.

<a id="dev-note"></a>
### Dev Note

None.
