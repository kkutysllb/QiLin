/**
 * The staged card form: what a draft shows before it is written, which wire
 * call a save reaches, and what happens to drafts the Host did not accept.
 */

import { describe, expect, it, vi } from 'vitest'
import type { SettingsPathOpView } from '@qilin-agent/api-remotes/client'
import { RemoteError, stubConfigForm, type StubConfigForm } from '@qilin-agent/client-test-runtime'
import { SettingsFormModel, settingsNumberField, settingsTextField } from '@qilin-agent/client-ui-primitives'
import { AgentLoopCardController, type AgentLoopSettings } from '../src/client/agent-loop-card-controller.ts'
import { BashCardController, type BashSettings } from '../src/client/bash-card-controller.ts'
import {
  WebSearchCardController,
  type WebApiSettings,
  type WebProviderSelection,
  type WebSearchCardScopes,
  type WebSearchSettings,
} from '../src/client/web-search-card-controller.ts'

/** Make the stub behave like a Host that accepts every write. */
function acceptWrites<T>(host: StubConfigForm<T>): void {
  const section = (): Record<string, unknown> => ({ ...host.scope.getSnapshot().value as object })
  const layer = (): Record<string, unknown> => ({ ...host.scope.getSnapshot().user as object })
  host.set.mockImplementation((field: string, value: unknown) => {
    host.publish({ value: { ...section(), [field]: value } as T, user: { ...layer(), [field]: value } })
  })
  host.mutate.mockImplementation((ops: readonly SettingsPathOpView[]) => {
    const value = { ...section() }
    let user = { ...layer() }
    const base = host.scope.getSnapshot().base as Record<string, unknown> | undefined
    for (const op of ops) {
      const field = op.path[0]!
      if (op.op === 'set') {
        value[field] = op.value
        user[field] = op.value
      } else {
        user = Object.fromEntries(Object.entries(user).filter(([key]) => key !== field))
        value[field] = base?.[field]
      }
    }
    host.publish({ value: value as T, user })
    return Promise.resolve(true)
  })
  host.unset.mockImplementation((field: string) => {
    const user = Object.fromEntries(Object.entries(layer()).filter(([key]) => key !== field))
    const base = host.scope.getSnapshot().base as Record<string, unknown> | undefined
    host.publish({ value: { ...section(), [field]: base?.[field] } as T, user })
  })
}

/** The card plugin's context, scripted down to the namespaces a card reaches. */
function ctxWith(namespaces: object) {
  return { remote: namespaces } as never
}

function credentialsApi(configured: boolean) {
  const describe = vi.fn(() => Promise.resolve({
    ok: true as const,
    value: { DEEPSEEK_API_KEY: { configured, writable: true } },
  }))
  const set = vi.fn(() => Promise.resolve({ ok: true as const, value: undefined }))
  return { ctx: ctxWith({ credentials: { describe, set } }), describe, set }
}



describe('SettingsFormModel', () => {
  function form() {
    const host = stubConfigForm<Record<string, unknown>>()
    const subject = new SettingsFormModel(host.scope, [settingsNumberField('timeoutMs'), settingsTextField('baseURL')])
    host.publish({
      status: 'ready',
      writable: true,
      value: { timeoutMs: 60_000, baseURL: 'https://search.test/v1' },
      base: { timeoutMs: 60_000, baseURL: 'https://search.test/v1' },
      user: {},
    })
    return { host, subject }
  }

  it('shows the effective value and stays clean until something is staged', () => {
    const { subject } = form()

    expect(subject.field('timeoutMs')).toEqual({ text: '60000', overridden: false, invalid: false })
    expect(subject.shell()).toMatchObject({ available: true, writable: true, dirty: false, invalid: false })
  })

  it('marks a field the user layer carries as overridden', () => {
    const { host, subject } = form()

    host.publish({ value: { timeoutMs: 60_000 }, user: { timeoutMs: 60_000 } })

    // An override equal to the composition default is still an override.
    expect(subject.field('timeoutMs').overridden).toBe(true)
  })

  it('writes nothing until the form is saved', async () => {
    const { host, subject } = form()
    acceptWrites(host)

    subject.actions().edit('timeoutMs', '9000')

    expect(subject.field('timeoutMs')).toEqual({ text: '9000', overridden: true, invalid: false })
    expect(subject.shell().dirty).toBe(true)
    expect(host.mutate).not.toHaveBeenCalled()

    await subject.save()

    expect(host.mutate.mock.calls.map(([ops]) => ops)).toEqual([[{ op: 'set', path: ['timeoutMs'], value: 9_000 }]])
    expect(subject.shell()).toMatchObject({ dirty: false, failed: false, saving: false })
  })

  it('drops a draft that settles back on the value already shown', async () => {
    const { host, subject } = form()

    subject.actions().edit('timeoutMs', '9000')
    subject.actions().edit('timeoutMs', '60000')

    expect(subject.shell().dirty).toBe(false)
    await subject.save()

    expect(host.mutate).not.toHaveBeenCalled()
  })

  it('refuses to save while a draft is not a value the field accepts', async () => {
    const { host, subject } = form()

    subject.actions().edit('timeoutMs', 'soon')

    expect(subject.field('timeoutMs')).toEqual({ text: 'soon', overridden: false, invalid: true })
    expect(subject.shell()).toMatchObject({ dirty: true, invalid: true })

    await subject.save()

    expect(host.mutate).not.toHaveBeenCalled()
    expect(subject.field('timeoutMs').text).toBe('soon')
  })

  it('stages a reset that clears the field only once saved', async () => {
    const { host, subject } = form()
    acceptWrites(host)
    host.publish({ value: { timeoutMs: 9_000 }, user: { timeoutMs: 9_000 } })

    subject.actions().resetField('timeoutMs')

    // The badge previews the save: the field will no longer be overridden.
    expect(subject.field('timeoutMs')).toEqual({ text: '60000', overridden: false, invalid: false })
    expect(host.mutate).not.toHaveBeenCalled()

    await subject.save()

    expect(host.mutate.mock.calls.map(([ops]) => ops)).toEqual([[{ op: 'unset', path: ['timeoutMs'] }]])
    expect(subject.shell()).toMatchObject({ dirty: false, failed: false })
  })

  it('treats resetting an inherited field as no change at all', async () => {
    const { host, subject } = form()

    subject.actions().resetField('timeoutMs')

    expect(subject.shell().dirty).toBe(false)
    await subject.save()

    expect(host.mutate).not.toHaveBeenCalled()
  })

  it('clears a number field by emptying it', async () => {
    const { host, subject } = form()
    acceptWrites(host)
    host.publish({ user: { timeoutMs: 9_000 } })

    subject.actions().edit('timeoutMs', '')

    expect(subject.field('timeoutMs')).toEqual({ text: '', overridden: false, invalid: false })
    await subject.save()

    expect(host.mutate.mock.calls.map(([ops]) => ops)).toEqual([[{ op: 'unset', path: ['timeoutMs'] }]])
  })

  it('clears a text field by emptying it', async () => {
    const { host, subject } = form()
    acceptWrites(host)
    host.publish({ user: { baseURL: 'https://search.test/v1' } })

    subject.actions().edit('baseURL', '   ')
    await subject.save()

    expect(host.mutate.mock.calls.map(([ops]) => ops)).toEqual([[{ op: 'unset', path: ['baseURL'] }]])
  })

  it('writes the trimmed text of a text field', async () => {
    const { host, subject } = form()
    acceptWrites(host)

    subject.actions().edit('baseURL', '  https://other.test  ')
    await subject.save()

    expect(host.mutate.mock.calls.map(([ops]) => ops)).toEqual([[{ op: 'set', path: ['baseURL'], value: 'https://other.test' }]])
  })

  it('keeps the drafts a save did not land, and reports the failure', async () => {
    const { host, subject } = form()
    host.mutate.mockImplementationOnce(() => Promise.resolve(false))

    subject.actions().edit('timeoutMs', '9000')
    await subject.save()

    // The stub Host refused the mutation, exactly as a validator that rejects
    // the value does.
    expect(host.mutate.mock.calls.map(([ops]) => ops)).toEqual([[{ op: 'set', path: ['timeoutMs'], value: 9_000 }]])
    expect(subject.shell()).toMatchObject({ dirty: true, failed: true, saving: false })
    expect(subject.field('timeoutMs').text).toBe('9000')
  })

  it('reports a reset the Host did not apply as a failure', async () => {
    const { host, subject } = form()
    host.mutate.mockImplementationOnce(() => Promise.resolve(false))
    host.publish({ user: { timeoutMs: 9_000 } })

    subject.actions().resetField('timeoutMs')
    await subject.save()

    expect(host.mutate.mock.calls.map(([ops]) => ops)).toEqual([[{ op: 'unset', path: ['timeoutMs'] }]])
    expect(subject.shell().failed).toBe(true)
  })

  it('clears the failure as soon as the user edits again', async () => {
    const { host, subject } = form()
    host.mutate.mockImplementationOnce(() => Promise.resolve(false))

    subject.actions().edit('timeoutMs', '9000')
    await subject.save()
    expect(subject.shell().failed).toBe(true)

    subject.actions().edit('timeoutMs', '9001')

    expect(subject.shell().failed).toBe(false)
  })

  it('discards every staged edit', async () => {
    const { host, subject } = form()

    subject.actions().edit('timeoutMs', '9000')
    subject.actions().discard()

    expect(subject.field('timeoutMs').text).toBe('60000')
    expect(subject.shell()).toMatchObject({ dirty: false, failed: false })

    // A discard with nothing staged publishes nothing.
    const before = subject.shell()
    subject.actions().discard()
    expect(subject.shell()).toEqual(before)

    await subject.save()
    expect(host.mutate).not.toHaveBeenCalled()
  })

  it('refuses a second save while one is in flight', async () => {
    const { host, subject } = form()
    acceptWrites(host)

    subject.actions().edit('timeoutMs', '9000')
    const first = subject.save()
    expect(subject.shell().saving).toBe(true)
    const second = subject.save()
    await Promise.all([first, second])

    expect(host.mutate).toHaveBeenCalledTimes(1)
  })

  it('publishes a projection whenever the scope or a draft changes', () => {
    const { host, subject } = form()
    const store = subject.bind(() => subject.field('timeoutMs').text)
    expect(store.getSnapshot()).toBe('60000')

    host.publish({ value: { timeoutMs: 1_000 } })
    expect(store.getSnapshot()).toBe('1000')

    subject.actions().edit('timeoutMs', '2000')
    expect(store.getSnapshot()).toBe('2000')
  })

  it('refuses to address a field the card never declared', () => {
    const { subject } = form()

    expect(() => subject.field('nope')).toThrow('plugin card has no field nope')
  })

  it('renders an absent section value as an empty draft', () => {
    const host = stubConfigForm<Record<string, unknown>>()
    const subject = new SettingsFormModel(host.scope, [settingsNumberField('timeoutMs'), settingsTextField('baseURL')])

    host.publish({ status: 'ready', writable: true, value: {}, base: {}, user: undefined })

    expect(subject.field('timeoutMs').text).toBe('')
    expect(subject.field('baseURL').text).toBe('')
    expect(subject.shell().available).toBe(true)
  })

  it('stays unavailable while the namespace is not served', () => {
    const host = stubConfigForm<Record<string, unknown>>()
    const subject = new SettingsFormModel(host.scope, [settingsNumberField('timeoutMs')])

    host.publish({ status: 'unavailable' })

    expect(subject.shell()).toMatchObject({ available: false, writable: false })
  })
})

describe('BashCardController', () => {
  it('projects both fields and saves them in one write pass', async () => {
    const host = stubConfigForm<BashSettings>()
    acceptWrites(host)
    const controller = new BashCardController(host.scope)
    host.publish({
      status: 'ready',
      writable: true,
      value: { timeoutMs: 5_000, maxOutputBytes: 64_000 },
      base: { timeoutMs: 60_000, maxOutputBytes: 64_000 },
      user: { timeoutMs: 5_000 },
    })
    const face = controller.inject()

    expect(face.hooks.bashCard.getSnapshot()).toMatchObject({
      available: true,
      writable: true,
      dirty: false,
      timeoutMs: { text: '5000', overridden: true },
      maxOutputBytes: { text: '64000', overridden: false },
    })

    face.edit('timeoutMs', '9000')
    face.edit('maxOutputBytes', '1024')
    expect(face.hooks.bashCard.getSnapshot().dirty).toBe(true)

    face.save()
    await vi.waitFor(() => { expect(host.mutate).toHaveBeenCalledTimes(1) })

    expect(host.mutate.mock.calls.map(([ops]) => ops)).toEqual([[{ op: 'set', path: ['timeoutMs'], value: 9_000 }, { op: 'set', path: ['maxOutputBytes'], value: 1_024 }]])
    expect(face.hooks.bashCard.getSnapshot().dirty).toBe(false)
  })

  it('stages a reset and applies it on save', async () => {
    const host = stubConfigForm<BashSettings>()
    acceptWrites(host)
    const controller = new BashCardController(host.scope)
    host.publish({
      status: 'ready',
      writable: true,
      value: { timeoutMs: 5_000 },
      base: { timeoutMs: 60_000 },
      user: { timeoutMs: 5_000 },
    })
    const face = controller.inject()

    face.resetField('timeoutMs')
    expect(face.hooks.bashCard.getSnapshot().timeoutMs.text).toBe('60000')

    face.save()
    await vi.waitFor(() => { expect(host.mutate.mock.calls.map(([ops]) => ops)).toEqual([[{ op: 'unset', path: ['timeoutMs'] }]]) })

    expect(face.hooks.bashCard.getSnapshot()).toMatchObject({
      dirty: false,
      timeoutMs: { text: '60000', overridden: false },
    })
  })

  it('discards staged edits without writing', () => {
    const host = stubConfigForm<BashSettings>()
    const controller = new BashCardController(host.scope)
    host.publish({ status: 'ready', writable: true, value: { timeoutMs: 5_000 }, user: {} })
    const face = controller.inject()

    face.edit('timeoutMs', '9000')
    face.discard()

    expect(face.hooks.bashCard.getSnapshot().timeoutMs.text).toBe('5000')
    expect(host.mutate).not.toHaveBeenCalled()
  })
})

describe('AgentLoopCardController', () => {
  it('saves the only field it owns', async () => {
    const host = stubConfigForm<AgentLoopSettings>()
    acceptWrites(host)
    const controller = new AgentLoopCardController(host.scope)
    host.publish({
      status: 'ready',
      writable: true,
      value: { maxParallelToolCalls: 10 },
      base: { maxParallelToolCalls: 10 },
      user: {},
    })
    const face = controller.inject()

    face.edit('maxParallelToolCalls', '4')
    face.save()
    await vi.waitFor(() => { expect(host.mutate.mock.calls.map(([ops]) => ops)).toEqual([[{ op: 'set', path: ['maxParallelToolCalls'], value: 4 }]]) })

    expect(face.hooks.agentLoopCard.getSnapshot()).toMatchObject({
      dirty: false,
      maxParallelToolCalls: { text: '4', overridden: true },
    })
  })

  it('reports a read-only document so the card can disable its controls', () => {
    const host = stubConfigForm<AgentLoopSettings>()
    const controller = new AgentLoopCardController(host.scope)

    host.publish({ status: 'ready', writable: false, value: { maxParallelToolCalls: 10 } })

    expect(controller.inject().hooks.agentLoopCard.getSnapshot().writable).toBe(false)
  })
})

describe('WebSearchCardController', () => {
  /**
   * The three namespace scopes the web-search page edits. Only the scopes a
   * case publishes to leave their initial `loading` status, so a case that
   * exercises Messages search alone never has to serve the other two.
   * @param messages - the Messages search scope under test.
   * @returns the individual stubs and the grouped scopes.
   */
  function webSearchScopes(messages = stubConfigForm<WebSearchSettings>()) {
    const web = stubConfigForm<WebProviderSelection>()
    const api = stubConfigForm<WebApiSettings>()
    const scopes: WebSearchCardScopes = { web: web.scope, messages: messages.scope, api: api.scope }
    return { messages, web, api, scopes }
  }

  /**
   * The same scopes with the selection and API namespaces already served, so a
   * save that stages the key on the selection form can reach the credentials
   * domain. The switch stays off because the served selection is empty.
   * @param host - the Messages search stub.
   * @returns the stubs and grouped scopes.
   */
  function servedWebSearchScopes(host = stubConfigForm<WebSearchSettings>()) {
    const mounted = webSearchScopes(host)
    mounted.web.publish({ status: 'ready', writable: true, value: {}, base: {}, user: {} })
    mounted.api.publish({ status: 'ready', writable: true, value: {}, base: {}, user: {} })
    return mounted
  }

  it('reads the credential state for the reference the tab names', async () => {
    const host = stubConfigForm<WebSearchSettings>()
    const credentials = credentialsApi(true)
    const controller = new WebSearchCardController(servedWebSearchScopes(host).scopes, credentials.ctx)
    const state = () => controller.inject().hooks.webSearchCard.getSnapshot()
    await vi.waitFor(() => { expect(credentials.describe).toHaveBeenCalled() })

    host.publish({ status: 'ready', writable: true, value: { baseURL: 'https://search.test/v1' }, user: {} })
    await vi.waitFor(() => { expect(state().apiKeyConfigured).toBe(true) })

    expect(state()).toMatchObject({
      baseURL: { text: 'https://search.test/v1', overridden: false },
      apiKey: { text: '', overridden: false },
    })
  })

  it('writes the staged key through the credentials domain, never the settings section', async () => {
    const host = stubConfigForm<WebSearchSettings>()
    const credentials = credentialsApi(false)
    const controller = new WebSearchCardController(servedWebSearchScopes(host).scopes, credentials.ctx)
    host.publish({ status: 'ready', writable: true, value: {}, user: {} })
    const face = controller.inject()

    face.edit('apiKey', ' ds-secret ')
    expect(face.hooks.webSearchCard.getSnapshot().dirty).toBe(true)
    expect(credentials.set).not.toHaveBeenCalled()

    credentials.describe.mockImplementation(() => Promise.resolve({
      ok: true as const,
      value: { DEEPSEEK_API_KEY: { configured: true, writable: true } },
    }))
    face.save()
    await vi.waitFor(() => { expect(credentials.set).toHaveBeenCalled() })

    expect(credentials.set).toHaveBeenCalledWith('DEEPSEEK_API_KEY', 'ds-secret')
    expect(host.mutate).not.toHaveBeenCalled()
    await vi.waitFor(() => {
      expect(face.hooks.webSearchCard.getSnapshot()).toMatchObject({ dirty: false, apiKeyConfigured: true })
    })
  })

  it('keeps the stored key when the draft is left blank', () => {
    const host = stubConfigForm<WebSearchSettings>()
    const credentials = credentialsApi(true)
    const controller = new WebSearchCardController(servedWebSearchScopes(host).scopes, credentials.ctx)
    host.publish({ status: 'ready', writable: true, value: {}, user: {} })
    const face = controller.inject()

    face.edit('apiKey', '   ')

    expect(face.hooks.webSearchCard.getSnapshot().dirty).toBe(false)
    face.save()

    expect(credentials.set).not.toHaveBeenCalled()
  })

  it('re-reads when the Host reports the watched reference changed', async () => {
    const host = stubConfigForm<WebSearchSettings>()
    const credentials = credentialsApi(false)
    const controller = new WebSearchCardController(servedWebSearchScopes(host).scopes, credentials.ctx)
    host.publish({ status: 'ready', writable: true, value: {}, user: {} })
    await vi.waitFor(() => { expect(credentials.describe).toHaveBeenCalled() })
    credentials.describe.mockClear()

    // Another reference is not this card's business.
    controller.refreshCredential('OTHER_KEY')
    expect(credentials.describe).not.toHaveBeenCalled()

    // A key written on another surface reaches this card only through this signal.
    credentials.describe.mockImplementation(() => Promise.resolve({
      ok: true as const,
      value: { DEEPSEEK_API_KEY: { configured: true, writable: true } },
    }))
    controller.refreshCredential('DEEPSEEK_API_KEY')

    await vi.waitFor(() => {
      expect(controller.inject().hooks.webSearchCard.getSnapshot().apiKeyConfigured).toBe(true)
    })
  })

  it('addresses the reference the tab declares rather than the default', async () => {
    const host = stubConfigForm<WebSearchSettings>()
    const credentials = credentialsApi(false)
    const controller = new WebSearchCardController(servedWebSearchScopes(host).scopes, credentials.ctx)
    host.publish({ status: 'ready', writable: true, value: { apiKeyEnv: 'SEARCH_KEY' }, user: {} })
    const face = controller.inject()

    face.edit('apiKey', 'ds-secret')
    face.save()
    await vi.waitFor(() => { expect(credentials.set).toHaveBeenCalled() })

    expect(credentials.set).toHaveBeenCalledWith('SEARCH_KEY', 'ds-secret')
  })

  it('reports a key the Host did not store as a failed save', async () => {
    const host = stubConfigForm<WebSearchSettings>()
    const credentials = credentialsApi(false)
    const controller = new WebSearchCardController(servedWebSearchScopes(host).scopes, credentials.ctx)
    host.publish({ status: 'ready', writable: true, value: {}, user: {} })
    const face = controller.inject()

    face.edit('apiKey', 'ds-secret')
    face.save()

    await vi.waitFor(() => {
      expect(face.hooks.webSearchCard.getSnapshot()).toMatchObject({ failed: true, dirty: true })
    })
  })

  it('keeps the card usable when the credential read is refused', async () => {
    const host = stubConfigForm<WebSearchSettings>()
    const refusal = () => Promise.resolve({
      ok: false as const,
      error: new RemoteError('credential/rejected', 'offline', { ref: 'DEEPSEEK_API_KEY' }),
    })
    const describe = vi.fn(refusal)
    const set = vi.fn(refusal)
    const controller = new WebSearchCardController(servedWebSearchScopes(host).scopes, ctxWith({ credentials: { describe, set } }))
    const face = controller.inject()
    await vi.waitFor(() => { expect(describe).toHaveBeenCalled() })

    host.publish({ status: 'ready', writable: true, value: { baseURL: 'https://search.test/v1' }, user: {} })
    face.edit('apiKey', 'ds-secret')
    face.save()
    await vi.waitFor(() => { expect(set).toHaveBeenCalled() })

    expect(face.hooks.webSearchCard.getSnapshot()).toMatchObject({
      available: true,
      apiKeyConfigured: false,
      baseURL: { text: 'https://search.test/v1' },
    })
  })

  it('ignores a credential read the Host refused', async () => {
    const host = stubConfigForm<WebSearchSettings>()
    const describe = vi.fn(() => Promise.resolve({
      ok: false as const,
      error: new RemoteError('gateway/internal', 'no credential provider', {}),
    }))
    const controller = new WebSearchCardController(servedWebSearchScopes(host).scopes, ctxWith({
      credentials: { describe, set: vi.fn() },
    }))
    await vi.waitFor(() => { expect(describe).toHaveBeenCalled() })

    expect(controller.inject().hooks.webSearchCard.getSnapshot().apiKeyConfigured).toBe(false)
  })

  it('saves the endpoint and the search budget together', async () => {
    const host = stubConfigForm<WebSearchSettings>()
    acceptWrites(host)
    const credentials = credentialsApi(true)
    const controller = new WebSearchCardController(servedWebSearchScopes(host).scopes, credentials.ctx)
    host.publish({ status: 'ready', writable: true, value: {}, base: {}, user: {} })
    const face = controller.inject()

    face.edit('baseURL', 'https://other.test')
    face.edit('maxUses', '3')
    face.save()
    await vi.waitFor(() => { expect(host.mutate).toHaveBeenCalledTimes(1) })

    expect(host.mutate.mock.calls.map(([ops]) => ops)).toEqual([[{ op: 'set', path: ['baseURL'], value: 'https://other.test' }, { op: 'set', path: ['maxUses'], value: 3 }]])
    expect(credentials.set).not.toHaveBeenCalled()
  })

  /** Serve the selection and API namespaces so the switch becomes available. */
  function serveSwitchScopes(
    stubs: { web: StubConfigForm<WebProviderSelection>; api: StubConfigForm<WebApiSettings> },
    selection: Partial<WebProviderSelection> = { searchProvider: 'deepseek-official', fetchProvider: 'http' },
    apiValue: Partial<WebApiSettings> = {},
  ): void {
    stubs.web.publish({ status: 'ready', writable: true, value: selection, base: selection, user: {} })
    stubs.api.publish({ status: 'ready', writable: true, value: apiValue, base: apiValue, user: {} })
  }

  it('selects both providers from one switch and saves the selection as overrides', async () => {
    const host = stubConfigForm<WebSearchSettings>()
    host.publish({ status: 'ready', writable: true, value: {}, base: {}, user: {} })
    const mounted = webSearchScopes(host)
    serveSwitchScopes(mounted)
    acceptWrites(mounted.web)
    const controller = new WebSearchCardController(mounted.scopes, credentialsApi(true).ctx)
    const face = controller.inject()
    const state = () => face.hooks.webSearchCard.getSnapshot()

    expect(state()).toMatchObject({ apiSwitchAvailable: true, useSearchApi: false })
    face.setSearchApi(true)
    expect(state()).toMatchObject({ useSearchApi: true, dirty: true })

    face.save()
    await vi.waitFor(() => { expect(mounted.web.mutate).toHaveBeenCalledOnce() })
    expect(mounted.web.mutate.mock.calls.map(([ops]) => ops)).toEqual([[
      { op: 'set', path: ['searchProvider'], value: 'deepseek-search-api' },
      { op: 'set', path: ['fetchProvider'], value: 'deepseek-fetch-api' },
    ]])
  })

  it('clears an override instead of storing the composed selection', () => {
    const host = stubConfigForm<WebSearchSettings>()
    host.publish({ status: 'ready', writable: true, value: {}, base: {}, user: {} })
    const mounted = webSearchScopes(host)
    serveSwitchScopes(mounted, { searchProvider: 'deepseek-search-api', fetchProvider: 'deepseek-fetch-api' })
    const controller = new WebSearchCardController(mounted.scopes, credentialsApi(true).ctx)
    const face = controller.inject()

    face.setSearchApi(true)

    expect(face.hooks.webSearchCard.getSnapshot()).toMatchObject({ useSearchApi: true, dirty: false })
    expect(mounted.web.scope.getSnapshot().user).toEqual({})
  })

  it('edits the selected API endpoint and writes that section before the selection', async () => {
    const host = stubConfigForm<WebSearchSettings>()
    host.publish({ status: 'ready', writable: true, value: {}, base: {}, user: {} })
    const mounted = webSearchScopes(host)
    serveSwitchScopes(mounted, { searchProvider: 'deepseek-official', fetchProvider: 'http' }, {
      baseURL: 'https://api.deepseek.com/v1/tools', count: 10,
    })
    acceptWrites(mounted.api)
    acceptWrites(mounted.web)
    const controller = new WebSearchCardController(mounted.scopes, credentialsApi(true).ctx)
    const face = controller.inject()

    face.setSearchApi(true)
    face.edit('baseURL', 'https://search-api.test/api/v1/tools')
    face.edit('count', '20')
    face.save()
    await vi.waitFor(() => { expect(mounted.web.mutate).toHaveBeenCalledOnce() })

    expect(mounted.api.mutate.mock.calls.map(([ops]) => ops)).toEqual([[
      { op: 'set', path: ['baseURL'], value: 'https://search-api.test/api/v1/tools' },
      { op: 'set', path: ['count'], value: 20 },
    ]])
    expect(mounted.api.mutate.mock.invocationCallOrder[0])
      .toBeLessThan(mounted.web.mutate.mock.invocationCallOrder[0] ?? 0)
  })

  it('blocks invalid result counts and keeps the switch hidden without the API namespace', () => {
    const host = stubConfigForm<WebSearchSettings>()
    host.publish({ status: 'ready', writable: true, value: {}, base: {}, user: {} })
    const hidden = webSearchScopes(host)
    const hiddenFace = new WebSearchCardController(hidden.scopes, credentialsApi(true).ctx).inject()
    expect(hiddenFace.hooks.webSearchCard.getSnapshot()).toMatchObject({ apiSwitchAvailable: false, useSearchApi: false })

    const mounted = webSearchScopes(stubConfigForm<WebSearchSettings>())
    mounted.messages.publish({ status: 'ready', writable: true, value: {}, base: {}, user: {} })
    serveSwitchScopes(mounted, { searchProvider: 'deepseek-search-api', fetchProvider: 'deepseek-fetch-api' })
    const face = new WebSearchCardController(mounted.scopes, credentialsApi(true).ctx).inject()
    face.edit('count', '51')

    expect(face.hooks.webSearchCard.getSnapshot()).toMatchObject({ invalid: true, apiSwitchBlocked: true })
  })

  it('reads the credential reference of the selected API section', async () => {
    const host = stubConfigForm<WebSearchSettings>()
    host.publish({ status: 'ready', writable: true, value: {}, base: {}, user: {} })
    const mounted = webSearchScopes(host)
    serveSwitchScopes(mounted, { searchProvider: 'deepseek-official', fetchProvider: 'http' }, {
      apiKeyEnv: 'SEARCH_API_KEY',
    })
    const credentials = credentialsApi(true)
    const controller = new WebSearchCardController(mounted.scopes, credentials.ctx)
    await vi.waitFor(() => { expect(credentials.describe).toHaveBeenCalledWith(['DEEPSEEK_API_KEY']) })

    controller.inject().setSearchApi(true)

    await vi.waitFor(() => { expect(credentials.describe).toHaveBeenCalledWith(['SEARCH_API_KEY']) })
  })
})
