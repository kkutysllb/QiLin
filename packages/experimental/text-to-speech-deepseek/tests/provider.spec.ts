/** Registration, credential resolution and availability, failure classes, and disposal. */
import { Context } from '@qilin-agent/kylin'
import { credentialRef } from '@qilin-agent/credentials'
import TextToSpeech, { SpeechSynthesisError } from '@qilin-agent/experimental-text-to-speech'
import type { SynthesisAvailability, SynthesisProviderId } from '@qilin-agent/experimental-text-to-speech/types'
import { expect, it, onTestFinished, vi } from 'vitest'
import * as Provider from '../src/index.ts'
import { audio, cut, failed, serviceDouble, silent, stalled } from './service-double.ts'

const id = 'deepseek-tts' as SynthesisProviderId
const KEY = credentialRef('DEEPSEEK_API_KEY')
const pcm = (...values: number[]): Uint8Array => new Uint8Array(values)

/** Await a classified synthesis failure so its code and diagnostic can be checked separately. */
async function rejection(pending: Promise<unknown>): Promise<SpeechSynthesisError> {
  try { await pending } catch (error) {
    if (error instanceof SpeechSynthesisError) return error
    throw error
  }
  throw new Error('expected a classified synthesis failure')
}

interface Setup {
  /** Deployment the endpoint points at. */
  readonly baseURL: string
  /** Stored API keys by reference. */
  readonly stored?: Record<string, string>
  /** Whether a credentials service exists; `false` removes the service entirely. */
  readonly credentials?: boolean
  /** Ambient launch-environment values by reference, used without a credentials service. */
  readonly ambient?: Record<string, string>
  /** Credential store failure on every read. */
  readonly storeFailure?: Error
  readonly config?: Partial<{ providerId: string; idleTimeoutMs: number; apiKeyEnv: string; baseURL: string }>
}

async function host(setup: Setup) {
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  await ctx.plugin(TextToSpeech, { defaultProvider: id })
  const stored = new Map(Object.entries(setup.stored ?? {}))
  if (setup.credentials !== false) {
    const read = <T>(value: T): Promise<T> => setup.storeFailure === undefined ? Promise.resolve(value) : Promise.reject(setup.storeFailure)
    ctx.provide('credentials', {
      resolve: (ref: string) => read(stored.has(ref) ? { value: stored.get(ref) } : undefined),
    } as never)
  } else {
    const ambient = new Map(Object.entries(setup.ambient ?? {}))
    ctx.provide('launchEnvironment', { get: (ref: string) => ambient.has(ref) ? { value: ambient.get(ref) } : undefined })
  }
  const fiber = ctx.plugin(Provider, { baseURL: setup.baseURL, ...setup.config })
  await fiber
  const tts = ctx.get('textToSpeech')!
  const state = (): SynthesisAvailability | undefined => tts.snapshot().providers.find(row => row.id === id)?.availability
  const audioOf = (text = '你好', signal = new AbortController().signal, voice?: string) =>
    tts.synthesize(tts.resolve(voice === undefined ? { text } : { text, voice }), signal)
  const speak = (text?: string, signal?: AbortSignal) => audioOf(text, signal)[Symbol.asyncIterator]()
  const spoken = async (text?: string, signal?: AbortSignal, voice?: string): Promise<Uint8Array> => {
    const chunks: Uint8Array[] = []
    for await (const chunk of audioOf(text, signal, voice)) chunks.push(chunk)
    return new Uint8Array(Buffer.concat(chunks))
  }
  return { ctx, tts, state, audioOf, speak, spoken, stored, fiber }
}

function quietErrors() {
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
  onTestFinished(() => { errors.mockRestore() })
  return errors
}

it('sends the text, the named voice, and the stored API key to /v1/tools/tts and streams the audio back', async () => {
  const { baseURL, requests } = await serviceDouble(audio(pcm(1, 2), pcm(3, 4)))
  const { tts, state, spoken } = await host({ baseURL, stored: { [KEY]: 'sk-key' } })
  await vi.waitFor(() => { expect(state()).toEqual({ phase: 'ready' }) })
  expect(tts.snapshot().providers[0]).toMatchObject({
    name: 'DeepSeek', location: 'cloud', audio: { encoding: 'pcm-s16le', sampleRate: 24_000 }, maxCharacters: 5000,
    voices: ['stella', 'tide'], voice: 'stella',
  })
  expect(await spoken('朗读这一段', undefined, 'tide')).toEqual(pcm(1, 2, 3, 4))
  const [sent] = requests
  expect(sent!.path).toBe('/v1/tools/tts')
  expect(sent!.headers).toMatchObject({ 'x-api-key': 'sk-key', 'content-type': 'application/json' })
  expect(sent!.body).toEqual({ text: '朗读这一段', voice_id: 'tide', format: 'pcm', filter_markdown: false })
})

it('reads a renamed credential reference and a configured endpoint', async () => {
  const { baseURL, requests } = await serviceDouble(audio(pcm(9, 9)))
  const { state, spoken } = await host({ baseURL, stored: { [credentialRef('TTS_KEY')]: 'sk-other' },
    config: { apiKeyEnv: 'TTS_KEY', baseURL: `${baseURL}/` } })
  await vi.waitFor(() => { expect(state()).toEqual({ phase: 'ready' }) })
  expect(await spoken()).toEqual(pcm(9, 9))
  expect(requests[0]!.headers['x-api-key']).toBe('sk-other')
  expect(requests[0]!.path).toBe('/v1/tools/tts')
})

it('falls back to the launch environment without a credentials service', async () => {
  const { baseURL, requests } = await serviceDouble(audio(pcm(9, 9)))
  const { state, spoken } = await host({ baseURL, credentials: false, ambient: { [KEY]: 'sk-ambient' } })
  await vi.waitFor(() => { expect(state()).toEqual({ phase: 'ready' }) })
  expect(await spoken()).toEqual(pcm(9, 9))
  expect(requests[0]!.headers['x-api-key']).toBe('sk-ambient')
})

it('waits for a key without contacting the service and follows credential changes', async () => {
  const { baseURL, requests } = await serviceDouble(audio(pcm(1, 1)))
  const { ctx, state, spoken, stored } = await host({ baseURL })
  await vi.waitFor(() => { expect(state()).toEqual({ phase: 'unavailable', reason: 'sign-in-required' }) })
  expect((await rejection(spoken())).code).toBe('sign-in-required')
  stored.set(KEY, 'sk-key')
  ctx.emit('credentials/reference-updated', KEY)
  await vi.waitFor(() => { expect(state()).toEqual({ phase: 'ready' }) })
  stored.delete(KEY)
  ctx.emit('credentials/reference-updated', KEY)
  await vi.waitFor(() => { expect(state()).toEqual({ phase: 'unavailable', reason: 'sign-in-required' }) })
  expect(requests).toHaveLength(0)
})

it('reports an unusable stored key and a credential store failure', async () => {
  const { baseURL, requests } = await serviceDouble(audio(pcm(1, 1)))
  const blank = await host({ baseURL, stored: { [KEY]: '   ' } })
  await vi.waitFor(() => { expect(blank.state()).toEqual({ phase: 'ready' }) })
  const unusable = await rejection(blank.spoken())
  expect(unusable.code).toBe('api-key-invalid')
  expect(unusable.message).toContain('DEEPSEEK_API_KEY is blank')
  const locked = await host({ baseURL, storeFailure: new Error('keychain locked') })
  await vi.waitFor(() => { expect(locked.state()).toEqual({ phase: 'failed', message: 'keychain locked' }) })
  expect(await rejection(locked.spoken()))
    .toMatchObject({ code: 'service-unavailable', message: 'Cloud synthesis request failed: keychain locked' })
  expect(requests).toHaveLength(0)
})

it('rejects the configured endpoint root at activation when it is not an HTTP(S) root', async () => {
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  await ctx.plugin(TextToSpeech, { defaultProvider: id })
  ctx.provide('credentials', { resolve: () => Promise.resolve({ value: 'sk-key' }) } as never)
  await expect(ctx.plugin(Provider, { baseURL: 'https://api.example.com/v1' }))
    .rejects.toThrow('baseURL must be an HTTP(S) root')
})

it('reports a rejected API key', async () => {
  const errors = quietErrors()
  const { baseURL } = await serviceDouble(failed(401, 'Authentication Fails'))
  const keyed = await host({ baseURL, stored: { [KEY]: 'sk-wrong' } })
  await vi.waitFor(() => { expect(keyed.state()).toEqual({ phase: 'ready' }) })
  const wrongKey = await rejection(keyed.spoken())
  expect([wrongKey.code, wrongKey.message]).toEqual(['api-key-invalid', 'The DeepSeek API key was rejected (HTTP 401)'])
  expect(errors).toHaveBeenCalledWith('[text-to-speech-deepseek]', '/v1/tools/tts rejected the API key: HTTP 401')
})

it('classifies a service failure, an empty reply, and an unreachable service without retrying', async () => {
  const errors = quietErrors()
  const busy = await serviceDouble(failed(503, 'busy'))
  const keyed = await host({ baseURL: busy.baseURL, stored: { [KEY]: 'sk-key' } })
  await vi.waitFor(() => { expect(keyed.state()).toEqual({ phase: 'ready' }) })
  expect(await rejection(keyed.spoken())).toMatchObject({ code: 'rate-limited', message: 'Cloud synthesis failed: HTTP 503: busy' })
  expect(busy.requests).toHaveLength(1)
  expect(errors).toHaveBeenCalledWith('[text-to-speech-deepseek]', '/v1/tools/tts failed (rate-limited): HTTP 503: busy')
  const empty = await serviceDouble(audio())
  const mute = await host({ baseURL: empty.baseURL, stored: { [KEY]: 'sk-key' } })
  expect(await rejection(mute.spoken())).toMatchObject({ code: 'service-error', message: 'Cloud synthesis returned no audio' })
  const refusing = await serviceDouble((_request, response) => { response.socket?.destroy() })
  const offline = await host({ baseURL: refusing.baseURL, stored: { [KEY]: 'sk-key' } })
  const unreachable = await rejection(offline.spoken())
  expect(unreachable.code).toBe('service-unavailable')
  expect(unreachable.message).toMatch(/^Cloud synthesis request failed: fetch failed \(.+\)$/)
})

it('keeps the audio already delivered when the reply breaks midway and reports the break', async () => {
  const errors = quietErrors()
  const { baseURL } = await serviceDouble(cut(pcm(5, 6)))
  const { speak } = await host({ baseURL, stored: { [KEY]: 'sk-key' } })
  const stream = speak()
  expect((await stream.next()).value).toEqual(pcm(5, 6))
  expect(await rejection(stream.next()))
    .toMatchObject({ code: 'service-error', message: 'Cloud synthesis audio ended early after 2 bytes' })
  expect(errors).toHaveBeenCalledWith(
    '[text-to-speech-deepseek]', expect.stringMatching(/^\/v1\/tools\/tts audio ended early after 2 bytes: /),
  )
})

it('gives up after the idle interval, before the first bytes and between chunks', async () => {
  const mute = await serviceDouble(silent)
  const waiting = await host({ baseURL: mute.baseURL, stored: { [KEY]: 'sk-key' }, config: { idleTimeoutMs: 40 } })
  expect(await rejection(waiting.spoken())).toMatchObject({ code: 'timeout', message: 'No audio arrived within 40 ms' })
  await vi.waitFor(() => { expect(mute.requests[0]!.closed).toBe(true) })
  const slow = await serviceDouble(stalled(pcm(7, 8)))
  const stuck = await host({ baseURL: slow.baseURL, stored: { [KEY]: 'sk-key' }, config: { idleTimeoutMs: 40 } })
  const stream = stuck.speak()
  expect((await stream.next()).value).toEqual(pcm(7, 8))
  expect(await rejection(stream.next())).toMatchObject({ code: 'timeout' })
})

it('ends the request when the caller cancels and when the consumer stops early', async () => {
  const hanging = await serviceDouble(stalled(pcm(1, 2)))
  const { speak, audioOf } = await host({ baseURL: hanging.baseURL, stored: { [KEY]: 'sk-key' } })
  const caller = new AbortController()
  const cancelled = speak('a', caller.signal)
  await cancelled.next()
  const pending = cancelled.next()
  caller.abort(new Error('listener left'))
  await expect(pending).rejects.toThrow('listener left')
  await vi.waitFor(() => { expect(hanging.requests[0]!.closed).toBe(true) })
  for await (const chunk of audioOf('b')) {
    expect(chunk).toEqual(pcm(1, 2))
    break
  }
  await vi.waitFor(() => { expect(hanging.requests[1]!.closed).toBe(true) })
})

it('withdraws the registration and stops publishing when the plugin unloads', async () => {
  const { baseURL } = await serviceDouble(audio(pcm(1, 1)))
  const { tts, fiber, ctx, state } = await host({ baseURL, stored: { [KEY]: 'sk-key' } })
  await vi.waitFor(() => { expect(state()).toEqual({ phase: 'ready' }) })
  await fiber.dispose()
  expect(tts.snapshot().providers).toEqual([])
  ctx.emit('credentials/reference-updated', KEY)
  expect(() => tts.resolve({ text: 'x' })).toThrow('unavailable')
})
