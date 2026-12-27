/** Explicitly enabled billed Flash smoke through the actual native official provider. */
import type { ModuleLoaderV2 } from '@qilin-agent/kylin-plugin-loader'
import { boot } from '@qilin-agent/app-boot'
import AuxiliaryModel from '@qilin-agent/auxiliary-model'
import * as ModelSlot from '@qilin-agent/auxiliary-model/slot'
import LlmRuntime from '@qilin-agent/llm'
import SessionStore, { SessionId } from '@qilin-agent/session'
import JsonlPersistence from '@qilin-agent/session-persistence-jsonl'
import * as Official from '@qilin-agent/llm-deepseek-api-key'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import Translator from '../src/index.ts'

const enabled = process.env.QILIN_TRANSLATION_DEEPSEEK_LIVE === '1' && (process.env.DEEPSEEK_API_KEY?.length ?? 0) > 0

it.skipIf(!enabled)('translates a small independent billed query with exact Flash and thinking off', async () => {
  const root = await mkdtemp(join(tmpdir(), 'qilin-paid-translation-live-'))
  const previousHome = process.env.DSH_HOME
  process.env.DSH_HOME = root
  let close: (() => Promise<void>) | undefined
  try {
    const configPath = join(root, 'cordis.yml')
    await writeFile(configPath, JSON.stringify([
      { id: 'llm', name: '@qilin-agent/llm' },
      { id: 'auxiliary-model', name: '@qilin-agent/auxiliary-model',
        config: { model: { provider: 'deepseek-official', model: 'deepseek-flash' } } },
      { id: 'auxiliary-model-translation', name: '@qilin-agent/auxiliary-model/slot', config: { model: 'auxiliary' } },
      { id: 'sessions', name: '@qilin-agent/session' },
      { id: 'storage', name: '@qilin-agent/session-persistence-jsonl', config: { root: join(root, 'sessions'), compression: 'none' } },
      { id: 'official-live-owner', name: '@qilin-agent/llm-deepseek-api-key' },
      { id: 'translator', name: '@qilin-agent/experimental-translator', config: { llmMaxOutputTokens: 128 } },
    ]))
    const modules = new Map<string, unknown>([
      ['@qilin-agent/auxiliary-model', AuxiliaryModel], ['@qilin-agent/auxiliary-model/slot', ModelSlot],
      ['@qilin-agent/llm', LlmRuntime], ['@qilin-agent/session', SessionStore],
      ['@qilin-agent/session-persistence-jsonl', JsonlPersistence],
      ['@qilin-agent/llm-deepseek-api-key', Official], ['@qilin-agent/experimental-translator', Translator],
    ])
    const ctx = await boot('paid-translation-live', configPath, [], (host) => {
      const source: ModuleLoaderV2 = {
        version: 'v2', loadCache: new Map(),
        async import(specifier) {
          if (!modules.has(specifier)) throw new Error(`Unexpected live fixture import: ${specifier}`)
          return modules.get(specifier)
        },
        register(): never { throw new Error('Unexpected module hook registration') },
        getOrCreateModuleJob(): never { throw new Error('Unexpected module job creation') },
        resolveSync(): never { throw new Error('Unexpected synchronous module resolution') },
        load(): never { throw new Error('Unexpected module load') },
      }
      host.loader.internal = source
    })
    close = async () => { await ctx.fiber.dispose() }
    const session = ctx.sessions.create(SessionId('paid-live-translation'), { meta: { cwd: root } })
    await using _writer = await ctx.sessionPersistence.create(session.header)
    expect(await ctx.translator.availableProviders()).toContain('llm')
    const result = await ctx.translator.translate(ctx.translator.resolve({ provider: 'llm', text: 'Hello world.',
      targetLanguage: 'zh', sourceLanguage: 'en', sessionId: session.id }))
    expect(result).toContain('世界')
    expect(session.deriveMessages()).toEqual([])
    await using reader = await ctx.sessionPersistence.open(session.id, 'read')
    const events = (await reader.read()).events
    expect(events).toHaveLength(2)
    expect(events[0]).toMatchObject({ type: 'plugin:translator/request', ignorable: true,
      data: { provider: 'deepseek-official', metadata: { modelRequest: { config: {
        provider: 'deepseek-official', model: 'deepseek-flash', reasoningEffort: 'off', maxTokens: 128,
      } } } },
    })
    expect(events[1]).toMatchObject({ type: 'plugin:translator/result', ignorable: true, data: { requestSeq: 0, text: result } })
  } finally {
    await close?.()
    if (previousHome === undefined) Reflect.deleteProperty(process.env, 'DSH_HOME')
    else process.env.DSH_HOME = previousHome
    await rm(root, { recursive: true, force: true })
  }
})
