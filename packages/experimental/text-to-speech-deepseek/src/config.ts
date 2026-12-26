/** Deployment configuration for DeepSeek speech synthesis and its one explicit resolve step. */
import z from '@qilin-agent/schemastery'
import { credentialRef, type CredentialRef } from '@qilin-agent/credentials'
import { MAX_TIMER_DELAY_MS } from '@qilin-agent/timeout'
import type { SynthesisProviderId } from '@qilin-agent/experimental-text-to-speech/types'

/** Origin of the DeepSeek API that speech synthesis uses without an override. */
export const PUBLIC_BASE_URL = 'https://api.deepseek.com'

/** Registration id, wait bound, credential reference, and endpoint of one synthesis request. */
export interface Config {
  /** Unique registration id; `text-to-speech` selects this exact id. */
  providerId: string
  /** Longest wait, in milliseconds, for the next audio bytes while a consumer is asking, the first bytes included. */
  idleTimeoutMs: number
  /** Credential reference of the API key sent as the `x-api-key` header. */
  apiKeyEnv: string
  /** Speech synthesis endpoint root; the default is the DeepSeek API origin. */
  baseURL?: string
}

/** Validate deployment-varying choices at plugin activation. */
export const Config: z<Partial<Config>, Config> = z.object({
  providerId: z.string().min(1).default('deepseek-tts'),
  idleTimeoutMs: z.natural().min(1).max(MAX_TIMER_DELAY_MS).default(30_000),
  apiKeyEnv: z.string().role('credential-ref').default('DEEPSEEK_API_KEY'),
  baseURL: z.string(),
})

/** One validated configuration generation. */
export interface ResolvedOptions {
  readonly providerId: SynthesisProviderId
  readonly idleTimeoutMs: number
  /** Credential reference used for every request of this generation. */
  readonly apiKeyEnv: CredentialRef
  /** Endpoint root without a trailing slash. */
  readonly baseURL: string
}

/**
 * Brand the provider id, pin the credential reference, and normalize the endpoint root.
 * @param config - parsed plugin configuration.
 * @returns the facts every request uses.
 */
export function resolveOptions(config: Config): ResolvedOptions {
  const baseURL = config.baseURL ?? PUBLIC_BASE_URL
  const parsed = new URL(baseURL)
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw new Error(`text-to-speech-deepseek: baseURL must be an HTTP(S) root: ${baseURL}`)
  if (parsed.pathname.replace(/\/+$/u, '') !== '' || parsed.search !== '' || parsed.hash !== '' || parsed.username !== '' || parsed.password !== '') {
    throw new Error(`text-to-speech-deepseek: baseURL must be an HTTP(S) root without a path, query, fragment, or credentials: ${baseURL}`)
  }
  return {
    providerId: config.providerId as SynthesisProviderId,
    idleTimeoutMs: config.idleTimeoutMs,
    apiKeyEnv: credentialRef(config.apiKeyEnv),
    baseURL: parsed.origin,
  }
}
