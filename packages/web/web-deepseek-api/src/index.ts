/**
 * Register the DeepSeek Search and Fetch APIs in `ctx.web` as `deepseek-search-api`
 * and `deepseek-fetch-api`. Each operation is one direct API request without an
 * auxiliary model request; both providers read this section's credential and API
 * base. `web.searchProvider` and `web.fetchProvider` select them. Every request
 * authenticates with the configured key; QiLin ships no account-token route.
 * @module @qilin-agent/web-deepseek-api
 */
import type { Context, Volatile } from '@qilin-agent/kylin'
import z from '@qilin-agent/schemastery'
import { credentialRef } from '@qilin-agent/credentials'
import type {} from '@qilin-agent/agent'
import { launchEnvironmentOf } from '@qilin-agent/launch-environment'
import type { Session } from '@qilin-agent/session'
import type {} from '@qilin-agent/web'
import { DeepSeekFetchApiProvider } from './fetch.ts'
import {
  DEEPSEEK_DEFAULT_COUNT, DEEPSEEK_SEARCH_REQUESTS_PER_SECOND, DEEPSEEK_WEB_API_BASE_URL, DeepSeekSearchApiProvider,
} from './search.ts'
import { deepSeekWebAuth } from './transport.ts'

export { DEEPSEEK_FETCH_API_PROVIDER_ID, DeepSeekFetchApiProvider } from './fetch.ts'
export type { DeepSeekFetchApiOptions } from './fetch.ts'
export {
  DEEPSEEK_DEFAULT_COUNT, DEEPSEEK_SEARCH_API_PROVIDER_ID, DEEPSEEK_SEARCH_REQUESTS_PER_SECOND, DEEPSEEK_WEB_API_BASE_URL,
  DeepSeekSearchApiProvider, mapImageSearchResponse, mapSearchResponse,
} from './search.ts'
export type { DeepSeekSearchApiOptions } from './search.ts'

/** Cordis plugin name used by loader diagnostics. */
export const name = 'web-deepseek-api'

/** The web seam both providers register into. */
export const inject = ['web']

/**
 * Settings read by the next search or fetch without re-registering either provider. Search and
 * Fetch resolve their endpoint and credential independently: a capability with its own
 * `*BaseURL` or `*ApiKeyEnv` uses it; with neither it falls back to the shared `baseURL` /
 * `apiKeyEnv` (default `DEEPSEEK_API_KEY`). The shared literal `apiKey`, when set, is the
 * credential both capabilities send.
 */
export interface Config {
  /** Literal DeepSeek API key; prefer {@link apiKeyEnv} so no secret enters configuration files. */
  apiKey: Volatile<string | undefined>
  /** Credential reference resolved for each operation; defaults to `DEEPSEEK_API_KEY`. */
  apiKeyEnv: Volatile<string>
  /** Shared API base including its path prefix; `/search` and `/fetch` are appended. */
  baseURL: Volatile<string>
  /**
   * Own Search API base including its path prefix; `/search` is appended. With only
   * {@link searchApiKeyEnv} set, the shared base applies.
   */
  searchBaseURL: Volatile<string | undefined>
  /** Own Search API credential reference. With only {@link searchBaseURL} set, the shared reference applies. */
  searchApiKeyEnv: Volatile<string | undefined>
  /**
   * Own Fetch API base including its path prefix; `/fetch` is appended. With only
   * {@link fetchApiKeyEnv} set, the shared base applies.
   */
  fetchBaseURL: Volatile<string | undefined>
  /** Own Fetch API credential reference. With only {@link fetchBaseURL} set, the shared reference applies. */
  fetchApiKeyEnv: Volatile<string | undefined>
  /** Search API results per search, from 1 through 50; a smaller request bound wins. Defaults to 10. */
  count: Volatile<number>
  /**
   * Most Search requests this plugin instance sends in any one-second window; later searches wait,
   * and the wait counts against the caller's timeout. Other processes and clients on the same account
   * share the account limit without coordination. Defaults to 5.
   */
  searchRequestsPerSecond: Volatile<number>
  /** Send the triggering user question, bounded to 128 characters, as `ori_question`. Defaults to true. */
  sendOriginalQuestion: Volatile<boolean>
}

export const Config = z.object({
  apiKey: z.string().role('secret').volatile(),
  apiKeyEnv: z.string().role('credential-ref').default('DEEPSEEK_API_KEY').volatile(),
  baseURL: z.string().default(DEEPSEEK_WEB_API_BASE_URL).volatile(),
  searchBaseURL: z.string().volatile(),
  searchApiKeyEnv: z.string().role('credential-ref').volatile(),
  fetchBaseURL: z.string().volatile(),
  fetchApiKeyEnv: z.string().role('credential-ref').volatile(),
  count: z.number().step(1).min(1).max(50).default(DEEPSEEK_DEFAULT_COUNT).volatile(),
  searchRequestsPerSecond: z.number().step(1).min(1).default(DEEPSEEK_SEARCH_REQUESTS_PER_SECOND).volatile(),
  sendOriginalQuestion: z.boolean().default(true).volatile(),
})

/**
 * Read the text of the latest human prompt, the question that triggered the
 * current turn. Injected user-role context carries another source kind.
 * @param session - the initiating Session, when the search runs inside one.
 * @returns the prompt's joined text blocks, or undefined without a prompt.
 */
function latestUserQuestion(session: Session | undefined): string | undefined {
  const prompt = session?.deriveMessages().findLast(message => message.role === 'user' && message.source.kind === 'user')
  if (prompt === undefined) return undefined
  return prompt.content.flatMap(block => block.type === 'text' ? [block.text] : []).join('\n')
}

/**
 * Register the Search API and Fetch API providers over one live settings section.
 * @param ctx - plugin context owning both registrations.
 * @param config - live settings, read once per operation.
 */
/**
 * Whether an operation has a credential to send, checked without reading any value or
 * contacting any endpoint: the shared literal `apiKey`, then the credential service behind
 * the resolved reference, then the launching environment. A failed read answers false,
 * because the operation fails there too.
 * @param ctx - plugin context supplying the credential and environment planes.
 * @param apiKey - the section's literal key, when set.
 * @param apiKeyEnv - the resolved credential reference name.
 * @returns whether a credential would be available to the next operation.
 */
async function operationConfigured(ctx: Context, apiKey: string | undefined, apiKeyEnv: string): Promise<boolean> {
  if (apiKey !== undefined && apiKey.length > 0) return true
  const reference = credentialRef(apiKeyEnv)
  try {
    const credentials = ctx.get('credentials')
    if (credentials !== undefined) return (await credentials.describe(reference)).configured
    // Without the seam the environment is the whole credential plane.
    const ambient = launchEnvironmentOf(ctx).get(reference)
    return ambient !== undefined && ambient.value.length > 0
  } catch (_unreadableCredential) { return false }
}

/** Endpoint and credential resolution of one capability over one settings snapshot. */
function capabilityTarget(
  config: Config, ownBaseURL: string | undefined, ownRef: string | undefined,
): { apiKey: string | undefined; apiKeyEnv: string; baseURL: string } {
  return {
    apiKey: config.apiKey.get(),
    apiKeyEnv: ownRef !== undefined && ownRef.length > 0 ? ownRef : config.apiKeyEnv.get(),
    baseURL: ownBaseURL !== undefined && ownBaseURL.length > 0 ? ownBaseURL : config.baseURL.get(),
  }
}

/**
 * Register the Search API and Fetch API providers over one live settings section. Each
 * operation reads one settings snapshot; each `ready()` call reads one settings snapshot.
 * Both resolve the same ordered credential.
 * @param ctx - plugin context owning both registrations.
 * @param config - live settings, read once per operation.
 */
export function apply(ctx: Context, config: Config): void {
  const ready = (apiKey: () => string | undefined, apiKeyEnv: () => string) => (): Promise<boolean> =>
    operationConfigured(ctx, apiKey(), apiKeyEnv())
  const searchTarget = () => capabilityTarget(config, config.searchBaseURL.get(), config.searchApiKeyEnv.get())
  const fetchTarget = () => capabilityTarget(config, config.fetchBaseURL.get(), config.fetchApiKeyEnv.get())
  const searchApi = new DeepSeekSearchApiProvider(() => ({
    auth: deepSeekWebAuth(ctx, searchTarget()),
    baseURL: searchTarget().baseURL,
    count: config.count.get(),
    requestsPerSecond: config.searchRequestsPerSecond.get(),
    ...config.sendOriginalQuestion.get() ? {
      originalQuestion: () => latestUserQuestion(ctx.get('agents')?.currentInitiator()?.session),
    } : {},
  }))
  const fetchApi = new DeepSeekFetchApiProvider(() => ({
    auth: deepSeekWebAuth(ctx, fetchTarget()),
    baseURL: fetchTarget().baseURL,
  }))
  ctx.web.registerSearchProvider({
    id: searchApi.id,
    description: searchApi.description,
    available: () => searchApi.available(),
    ready: ready(() => searchTarget().apiKey, () => searchTarget().apiKeyEnv),
    search: (request, signal) => searchApi.search(request, signal),
    searchImages: (request, signal) => searchApi.searchImages(request, signal),
  })
  ctx.web.registerFetchProvider({
    id: fetchApi.id,
    description: fetchApi.description,
    available: () => fetchApi.available(),
    ready: ready(() => fetchTarget().apiKey, () => fetchTarget().apiKeyEnv),
    fetch: (request, signal) => fetchApi.fetch(request, signal),
  })
}
