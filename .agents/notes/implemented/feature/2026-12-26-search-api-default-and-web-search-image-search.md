# Agent Note: DeepSeek Search API as the default search provider, and image search through `web_search`

Status: implemented

English | [中文](2026-12-26-search-api-default-and-web-search-image-search.zh.md)

## Problem

The DeepSeek Search API gained image search: `text_to_image` finds images for a text query, and `image_to_image` finds images that match a query image, optionally cropped to a region and narrowed by text. QiLin had two DeepSeek search providers behind one `web_search` tool, and the one it ran by default could not serve it. With no configured provider, [provider selection](../architecture/2026-06-24-web-capability-seam.md) ran Messages search for a conversation on a DeepSeek model because that search has no per-search charge, and Messages server-side search returned no image results. A model-facing image search therefore needed a provider that has it, one request type that the service and every provider share, and a way for the model to name a query image whose bytes it cannot reproduce.

## Decision

### An unconfigured search runs the Search API

With no configured search provider, `@qilin-agent/web` runs `deepseek-search-api` on every model route and outside a model request, whenever that provider is registered and usable; the exactly-one-usable rule follows ([web service](../../../../packages/web/web/README.md)). The route does not enter selection, so `WebSearchRequest` has no `llmProvider`, while `searchReady(llmProvider)` passes the route to the selected provider's `ready()`. Messages search (`deepseek-official`) runs only when `searchProvider` or `QILIN_WEB_SEARCH_PROVIDER` selects it, which keeps it for a deployment whose gateway serves Messages search and no `/v1/tools/search`. The shipped base leaves `searchProvider` unset, mounts both search providers and the Search API fetch provider, and pins `fetchProvider: http` ([base composition](../../../../packages/bundle/base/cordis.patch.yml)). This supersedes the default search provider recorded in [Default Web search in shipped compositions](2026-07-31-web-default-search.md); that record's credential resolution, endpoint, timeout, and Messages auxiliary request still describe the Messages provider.

Under automatic Search selection the settings page names the DeepSeek Search API as the provider the Host runs and shows its result count and per-request billing description; the page offers no billing-choice menu and authentication follows QiLin's credentials domain and `DEEPSEEK_API_KEY`. QiLin has no account sign-in stack, so every Search API request uses the API key.

### Image search is an optional operation of a search provider

`ctx.web.searchImages(request)` runs on the provider `search()` would select. A provider serves it by implementing the optional `WebSearchProvider.searchImages`; for a selected provider without it the service fails with `WEB_IMAGE_SEARCH_UNSUPPORTED` and tries no other provider. `WebImageSearchRequest` requires a `query`, an `image`, or both. The query image is `{ kind: 'url', url }` or `{ kind: 'bytes', data }`, with an optional `region` in fractions measured from the top-left corner (`xMin`, `yMin`, `xMax`, `yMax`). The result reuses `WebSearchSource`, and every source carries `image`: the address the image loads from, and an optional `thumbnailUrl`, `originUrl`, and `alt` text.

The Search API provider maps the request to `text_to_image` or `image_to_image` and uses the endpoint, credential, billing, and request-rate window of text search ([Search API provider](../../../../packages/web/web-deepseek-api/README.md)). It sends a standard base64 image without a `data:` prefix, the region as `x_min`/`y_min`/`x_max`/`y_max`, `need_content: false`, a count bounded by the configured count and request `maxResults`, and the optional `ori_question` that text search also sends. A query image address that the Search service cannot download fails as `WEB_SEARCH_IMAGE_UNREACHABLE`, and the tool tells the model to pass a conversation image instead or to omit `image` and set `type`. The Search API gives that failure no error code, so the request names it where the HTTP response is parsed, from the HTTP 400 status together with the error detail of the JSON body. The Messages provider implements `searchImages` only to reject with `WEB_IMAGE_SEARCH_UNSUPPORTED` before it reads a credential, so that its message names the settings page and the DeepSeek Search API to select ([Messages provider](../../../../packages/web/web-search-deepseek/README.md)).

### `web_search` takes `type` and `image`

One tool returns both result kinds ([tool](../../../../packages/web/tool-web/README.md)). `type` is `web`, the default, or `image`. `image` holds `source` and an optional `region`, implies image results, makes `queries` optional, and allows at most one query, so a search by image is one request that carries the image once. `source` is an http(s) URL without credentials or an image in the conversation: one that the Session's current messages hold, such as a user attachment or an image `read_image` returned. The model names it by the sha256 id or the read-only path its request shows with the image, and a model that accepts text only by the id its request shows in place of the image; the tool matches that name against the conversation's images, reads the stored bytes from the optional `ctx.attachments` service, refuses an image over 32 MiB, and passes the bytes to the service. It reads no file by path; a missing attachment service fails the call. Every provider gets the same schema. The model receives one image address per source as text (`  Image: <url> — "<alt>"` under its source line), and presentation metadata carries the matched image and its optional thumbnail fields for the search card.

The description of `image` says to omit it for a search from a text description and to set `type` to `image`; the one-query limit is stated in the description of `queries`. Those descriptions and the adopted parameter wording are the model-facing contract for the chosen arguments; a failed `image.source` names both remedies: pass a conversation image, or omit `image` and set `type`.

## Alternatives considered

**Keep Messages search as the default on DeepSeek routes and send only image searches to the Search API.** One **Automatic** entry would then follow two billing rules, and the default text search would stay on a provider that DeepSeek no longer recommends for search.

**Serve search by image on the Messages provider with the `deepseek_web_search` server tool.** Upstream probes found that it ran an image search only for an image in the user message, returned origin addresses without hosted thumbnails, and took no region or result count; results varied by auxiliary-message wording. DeepSeek's web tools guide directs agents to the Search API.

**A separate `image_search` tool.** It would repeat the query fan-out, the readiness check, and the result card of `web_search`, and every request would declare two search tools.

**A file path as `image.source`.** The tool would read a file the model names and send it to the search service. The tool declares `host: 'independent'`, so a path would be read on the Host machine outside every file-access check, and text returned by a search could direct the model to send a local image. A workspace file reaches a search through `read_image`, which applies the file access and the execution host of the call.

**Several queries beside a query image.** Each query was a separate request that encoded and uploaded the image again, and each request is charged.

**A `base64` tool parameter.** A model does not hold the bytes of an image it sees; the argument would stay in the Session log and in every later request.

**Hide `type` and `image` while the selected provider has no image search.** The declared schema would change with a settings edit and end reuse of the cached request prefix, and a caller that skips the schema would still reach the provider. The selected provider rejects the call with guidance instead.

**Fall back to another provider for an image search.** The existing no-fallback rule applies: a fallback sends the query, or the user's image, to an endpoint the user did not select, and changes the charge.

**Expose `count`, `need_content`, and `localization` to the model.** The result bound stays a deployment setting, `web_fetch` returns page content, and `localization` is an IP address the model does not know.

**Send thumbnails to the model as image content, or store them as attachments.** Each search would download up to `searchMaxResults` images and add their tokens to the conversation or their bytes to the attachment store. Both wait for a consumer that needs the model to inspect results; until then the card loads the provider's hosted addresses, which expire after 7 days.

## Consequences

- Every search under the default is billed per successful Search API request instead of by the tokens of an auxiliary model request, and appends no `web/deepseek-search-llm-request` event. The [upgrade guide](../../../../docs/upgrade-guide/v0.4.1-alpha.1/web-search-default-search-api/guide.md) lists the steps for a user who keeps Messages search or runs a gateway without `/v1/tools/search`.
- Image search works under the default composition and fails with guidance when the user selects DeepSeek server-side search.
- A conversation image used as the query image leaves the machine: its stored bytes go to the selected search provider. The tool sends no other local data.
- A search by a workspace file takes two calls, `read_image` and then `web_search` with the returned image.
- Provider-hosted image and thumbnail addresses expire after 7 days.
- QiLin has no account route or billing selection surface; Search API requests use the DeepSeek API key, and the per-request charge appears in the provider description.

## Verification

Provider tests cover request mapping, empty results, malformed responses, independent and default bases, credential resolution, cancellation, and blank configuration in `packages/web/web-deepseek-api/tests/`; service and selection tests cover the preferred provider, `searchImages`, and the unsupported refusal in `packages/web/web/tests/web.spec.ts`; tool tests cover schema, conversation-image matching, the 32 MiB refusal, and error guidance in `packages/web/tool-web/tests/tool-web.spec.ts`. The [web search replay](../../../../apps/web/tests/web-search-round.e2e.ts) pins the shipped default Search API result and the absence of the auxiliary request event. The settings page describes Automatic as DeepSeek Search API with per-search charges paid by the configured DeepSeek API key (`searchAutoHint` in `packages/client/ui-settings-web-search/src/client/locales.ts` and its README), shows the Search API result count under Automatic selection, and offers no account billing menu because QiLin has no account route. Conversation web cards render provider-hosted image thumbnails through `WebBlock` and the tool row previews.
