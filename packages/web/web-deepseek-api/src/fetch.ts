/**
 * DeepSeek Fetch API provider: page Markdown through one direct request, without
 * a model request.
 * @module @qilin-agent/web-deepseek-api/fetch
 */
import type { WebFetchProvider, WebFetchRequest, WebFetchResult } from '@qilin-agent/web'
/** Settings named by Fetch endpoint failures of this package. */
const DEEPSEEK_FETCH_API_GUIDANCE = {
  plugin: 'web-deepseek-api', field: 'fetchBaseURL', label: 'Fetch API base URL', page: 'Web search',
} as const
import {
  dispatchDeepSeekWeb, hasDeepSeekWebCredential, invalidResponse, isRecord,
  type DeepSeekWebAuth,
} from './transport.ts'

/** Stable id the Fetch API provider registers under in the fetch registry. */
export const DEEPSEEK_FETCH_API_PROVIDER_ID = 'deepseek-fetch-api'

/** Authentication and endpoint settings snapshotted for one fetch. */
export interface DeepSeekFetchApiOptions {
  /** Ordered authentication sources of the fetch. */
  auth: DeepSeekWebAuth
  /** API base including its path prefix; `/fetch` is appended. */
  baseURL: string
}

/**
 * Fetch page Markdown through the DeepSeek Fetch API. The API reports neither the
 * target's status nor a final URL, and it fails when the target yields no usable
 * content, so a success is the requested page retrieved with HTTP 200.
 */
export class DeepSeekFetchApiProvider implements WebFetchProvider {
  readonly id = DEEPSEEK_FETCH_API_PROVIDER_ID
  /** Picker description: what this provider suits and what it costs or cannot do. */
  readonly description: NonNullable<WebFetchProvider['description']> = {
    en: "Can't reach intranet or local addresses. Incurs per-fetch charges, paid by the configured DeepSeek API key.",
    zh: '无法访问内网和本机。会产生按次费用，由配置的 DeepSeek API Key 支付。',
    ja: 'イントラネットやローカルのアドレスにはアクセスできません。取得ごとに料金が発生し、設定された DeepSeek API キーで支払われます。',
    es: 'No puede acceder a direcciones de la intranet ni locales. Genera cargos por obtención, pagados con la clave de API de DeepSeek configurada.',
    fr: "N'accède pas aux adresses intranet ou locales. Entraîne des frais par récupération, payés avec la clé API DeepSeek configurée.",
    de: 'Erreicht keine Intranet- oder lokalen Adressen. Verursacht Kosten pro Abruf, bezahlt mit dem konfigurierten DeepSeek-API-Schlüssel.',
    ru: 'Адреса интрасети и локальные адреса недоступны. Взимается плата за каждую загрузку, оплачиваемая настроенным ключом API DeepSeek.',
    pt: 'Não acessa endereços da intranet nem locais. Gera cobranças por obtenção, pagas com a chave de API DeepSeek configurada.',
  }

  /** @param resolveOptions - the options for the NEXT fetch, read once at each fetch's entry. */
  constructor(private readonly resolveOptions: () => DeepSeekFetchApiOptions) {}

  available(): boolean {
    const options = this.resolveOptions()
    return hasDeepSeekWebCredential(options.auth) && URL.canParse(options.baseURL)
  }

  fetch(request: WebFetchRequest, signal?: AbortSignal): Promise<WebFetchResult> {
    const options = this.resolveOptions()
    return dispatchDeepSeekWeb(options.auth, {
      endpoint: `${options.baseURL.replace(/\/+$/u, '')}/fetch`,
      body: { url: request.url },
      decode: (payload): WebFetchResult => {
        if (!isRecord(payload) || typeof payload.content !== 'string') throw invalidResponse()
        return { url: request.url, statusCode: 200, body: { kind: 'text', content: payload.content }, truncated: false }
      },
      guidance: { subject: 'Fetch', ...DEEPSEEK_FETCH_API_GUIDANCE },
    }, signal)
  }
}
