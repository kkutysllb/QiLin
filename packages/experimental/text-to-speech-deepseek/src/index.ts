/**
 * Optional DeepSeek cloud synthesizer. Each text goes to `/v1/tools/tts`, authenticated with the configured API key
 * credential, and comes back as streamed 24 kHz PCM. Activation sends no text and contacts no service.
 * @module @qilin-agent/experimental-text-to-speech-deepseek
 */
import type { Context } from '@qilin-agent/kylin'
import { assertUsableApiKey, LlmError } from '@qilin-agent/llm'
import { launchEnvironmentOf } from '@qilin-agent/launch-environment'
import { SpeechSynthesisError } from '@qilin-agent/experimental-text-to-speech'
import type { SynthesisAvailability, SynthesisInput } from '@qilin-agent/experimental-text-to-speech/types'
import { idleWatchdog, timeoutOf } from '@qilin-agent/timeout'
import { assertNever } from '@qilin-agent/util-values'
import { CredentialAvailability } from './availability.ts'
import { Config, resolveOptions, type ResolvedOptions } from './config.ts'
import { describeTransport, openSynthesis } from './request.ts'

export { Config, PUBLIC_BASE_URL, resolveOptions } from './config.ts'
export const name = 'text-to-speech-deepseek'
export const inject = ['textToSpeech']

/** Path of the speech synthesis API under the configured endpoint root. */
const TTS_PATH = '/v1/tools/tts'
/** The API bills and limits a request by 10,000 units where a Chinese character counts two, so 5,000 code units always fit. */
const MAX_CHARACTERS = 5_000
/** Sample rate of the API's `pcm` format. */
const SAMPLE_RATE = 24_000
/** `voice_id` values of the API: `stella` is its female default, `tide` its male voice. */
const VOICES: readonly string[] = ['stella', 'tide']
const IDLE = 'TTS_AUDIO_IDLE'
const LOG_TAG = '[text-to-speech-deepseek]'

/**
 * Register the cloud synthesizer and re-inspect its credentials whenever a credential changes.
 * @param ctx - Host registry owner with the synthesis service.
 * @param config - validated deployment configuration.
 */
export function apply(ctx: Context, config: Config): void {
  const options = resolveOptions(config)
  const availability = new CredentialAvailability(() => inspect(ctx, options))
  ctx.effect(() => () => { availability.stop() }, 'text-to-speech-deepseek: availability')
  const refresh = (): void => { void availability.refresh() }
  ctx.on('credentials/record-updated', refresh)
  ctx.on('credentials/reference-updated', refresh)
  ctx.effect(() => ctx.textToSpeech.register({
    info: {
      id: options.providerId, name: 'DeepSeek', location: 'cloud',
      audio: { encoding: 'pcm-s16le', sampleRate: SAMPLE_RATE }, maxCharacters: MAX_CHARACTERS, voices: VOICES,
    },
    availability,
    synthesize: (input, signal) => synthesize(ctx, options, input, signal),
  }), 'text-to-speech-deepseek: provider')
  refresh()
}

/**
 * The configured API key, or `undefined` when none is stored.
 * @throws when the credentials service holds an unusable value, or another lookup fails.
 */
async function presentKey(ctx: Context, options: ResolvedOptions): Promise<string | undefined> {
  const credentials = ctx.get('credentials')
  if (credentials !== undefined) {
    const hit = await credentials.resolve(options.apiKeyEnv)
    if (hit !== undefined) return assertUsableApiKey(hit.value, name, options.apiKeyEnv)
    return undefined
  }
  const ambient = launchEnvironmentOf(ctx).get(options.apiKeyEnv)
  if (ambient === undefined || ambient.value.length === 0) return undefined
  return assertUsableApiKey(ambient.value, name, options.apiKeyEnv)
}

/** Ready while a key resolves, failed at a lookup the credential store itself refuses, else waiting for one. */
async function inspect(ctx: Context, options: ResolvedOptions): Promise<SynthesisAvailability> {
  try {
    const credentials = ctx.get('credentials')
    if (credentials !== undefined) return await credentials.resolve(options.apiKeyEnv) !== undefined
      ? { phase: 'ready' } : { phase: 'unavailable', reason: 'sign-in-required' }
    const ambient = launchEnvironmentOf(ctx).get(options.apiKeyEnv)
    return ambient !== undefined && ambient.value.length > 0 ? { phase: 'ready' } : { phase: 'unavailable', reason: 'sign-in-required' }
  } catch (error) {
    return { phase: 'failed', message: error instanceof Error ? error.message : String(error) }
  }
}

/** Endpoint and authentication headers of one authorized request. */
interface Authorization {
  readonly endpoint: string
  readonly headers: Readonly<Record<string, string>>
}

/** The configured API key and the speech synthesis endpoint of the configured deployment. */
async function authorize(ctx: Context, options: ResolvedOptions, signal: AbortSignal): Promise<Authorization> {
  const key = await presentKey(ctx, options).catch((error: unknown) => {
    if (error instanceof LlmError && error.code === 'INVALID_CREDENTIAL') {
      throw new SpeechSynthesisError('api-key-invalid', error.message, { cause: error })
    }
    throw error
  })
  signal.throwIfAborted()
  if (key === undefined) throw new SpeechSynthesisError('sign-in-required', 'Cloud synthesis requires a configured DeepSeek API key')
  return { endpoint: new URL(TTS_PATH, options.baseURL).href, headers: { 'x-api-key': key } }
}

/**
 * Bound each wait for audio and name the outcome: the idle deadline is `timeout`, the caller's abort propagates, and
 * an unclassified rejection is a transport failure.
 */
async function* synthesize(ctx: Context, options: ResolvedOptions, input: SynthesisInput, caller: AbortSignal): AsyncGenerator<Uint8Array> {
  const consumer = new AbortController()
  using watchdog = idleWatchdog(AbortSignal.any([consumer.signal, caller]), options.idleTimeoutMs, IDLE)
  const audio = request(ctx, options, input, watchdog.signal)
  try {
    for (;;) {
      const next = await watchdog.next(audio)
      if (next.done === true) return
      yield next.value
    }
  } catch (error) {
    if (timeoutOf(watchdog.signal, IDLE) !== undefined) {
      throw new SpeechSynthesisError('timeout', `No audio arrived within ${options.idleTimeoutMs} ms`, { cause: error })
    }
    caller.throwIfAborted()
    if (error instanceof SpeechSynthesisError) throw error
    throw new SpeechSynthesisError('service-unavailable', `Cloud synthesis request failed: ${describeTransport(error)}`, { cause: error })
  } finally {
    consumer.abort()
    // The abort above ends the request. A wait the deadline abandoned can stay pending, and the generator queues its
    // return behind that wait, so the return is not awaited.
    /* v8 ignore next -- the detached return only rejects while unwinding an abandoned request. */
    void audio.return(undefined).catch(() => {})
  }
}

/** One authorized request: its classified head, then the audio body. */
async function* request(ctx: Context, options: ResolvedOptions, input: SynthesisInput, signal: AbortSignal): AsyncGenerator<Uint8Array> {
  const { endpoint, headers } = await authorize(ctx, options, signal)
  const opened = await openSynthesis({ endpoint, headers, text: input.text, voice: input.voice }, signal)
  const path = new URL(endpoint).pathname
  switch (opened.kind) {
    case 'audio': {
      let received = 0
      try {
        for await (const chunk of opened.body) {
          received += chunk.byteLength
          yield chunk
        }
      } catch (error) {
        if (signal.aborted) throw error
        console.error(LOG_TAG, `${path} audio ended early after ${received} bytes: ${describeTransport(error)}`)
        throw new SpeechSynthesisError('service-error', `Cloud synthesis audio ended early after ${received} bytes`, { cause: error })
      }
      if (received === 0) throw new SpeechSynthesisError('service-error', 'Cloud synthesis returned no audio')
      return
    }
    case 'credentials-rejected':
      console.error(LOG_TAG, `${path} rejected the API key: ${opened.diagnostic}`)
      throw new SpeechSynthesisError('api-key-invalid', `The DeepSeek API key was rejected (${opened.diagnostic})`)
    case 'failed':
      console.error(LOG_TAG, `${path} failed (${opened.code}): ${opened.diagnostic}`)
      throw new SpeechSynthesisError(opened.code, `Cloud synthesis failed: ${opened.diagnostic}`)
    /* v8 ignore next -- closed-union exhaustiveness guard */
    default: return assertNever(opened, 'speech synthesis response')
  }
}
