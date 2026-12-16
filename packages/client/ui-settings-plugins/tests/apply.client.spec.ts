/** What the browser half registers, and that it all leaves with the fiber. */

import type { ReactElement } from 'react'
import { Context } from '@qilin-agent/kylin'
import { describe, expect, it, vi } from 'vitest'
import { resolveSlotLabel } from '@qilin-agent/client-ui-slots'
import { SlotRegistry } from '@qilin-agent/client-ui-renderer/client'
import { RemoteError, TestRemote } from '@qilin-agent/client-test-runtime'
import { LocaleRuntime } from '@qilin-agent/client-locale/client'
import { apply as settingsApply, inject as settingsInject } from '@qilin-agent/client-ui-settings/client'
import { apply, inject } from '@qilin-agent/client-ui-settings-plugins/client'
import { GitCard } from '../src/client/GitCard.tsx'
import type { GitCardFace } from '../src/client/git-card-controller.ts'
import { apply as hostApply } from '../src/index.ts'

// These specs assert the shipped Chinese copy. The lane has no jsdom `window`,
// so browser-language detection never runs and a fresh LocaleRuntime opens on
// FALLBACK_LOCALE (en); bench stages zh explicitly on the locale instead.

/**
 * @param served - namespaces the Host describes; omitted answers a failed read,
 * which is what most of these specs want (no card has anything to render).
 */
async function bench(served?: string[]) {
  const ctx = new Context()
  await ctx.plugin(SlotRegistry).await()
  const locale = new LocaleRuntime(ctx)
  locale.setLocale('zh')
  ctx.provide('locale', locale)
  const describeCredentials = vi.fn(() => Promise.resolve({
    ok: false, error: new RemoteError('gateway/internal', 'no provider', {}),
  }))
  const models = vi.fn(() => Promise.resolve({
    ok: true as const, value: { groups: [], failures: [] },
  }))
  const describeSettings = vi.fn(() => Promise.resolve(served === undefined
    ? { ok: false, error: new RemoteError('gateway/internal', 'no provider', {}) }
    : {
      ok: true,
      value: {
        writable: true,
        hasDocument: true,
        namespaces: served.map(ns => ({
          ns, schema: {}, value: {}, applies: 'live', secrets: [], revision: 0,
        })),
      },
    }))
  const remote = new TestRemote(ctx, {
    credentials: { describe: describeCredentials, set: vi.fn() },
    session: { modelCatalog: models },
    settings: { describe: describeSettings },
  })
  await ctx.plugin({ inject: [...settingsInject], apply: settingsApply }).await()
  return {
    ctx, slots: ctx.get('slots') as SlotRegistry, describeCredentials, describeSettings, models, remote,
  }
}

/** The Settings shell's section slot and the Plugins page's item slot, as the two owners declare them. */
function declareRoot(slots: SlotRegistry): () => void {
  return slots.register({
    name: 'root',
    children: {
      'settings.section': { kind: 'list', scope: 'root' },
      'settings.section.icon': { kind: 'list', scope: 'root', inline: true },
      'plugins.item': { kind: 'list', scope: 'root' },
    },
  } as never, () => null)
}

describe('ui-settings-plugins apply', () => {
  it('keeps the host Loader entry inert', () => {
    expect(hostApply).not.toThrow()
  })

  it('declares the services it uses', () => {
    expect(inject).toEqual([
      'slots', 'locale', 'remote', 'remote.credentials', 'configForms',
    ])
  })

  it('contributes no Settings navigation row of its own', async () => {
    const { ctx, slots } = await bench()
    declareRoot(slots)

    await ctx.plugin({ inject: [...inject], apply }).await()

    expect(slots.entries('settings.section')).toHaveLength(0)
  })

  it('seats the Plugins section navigation glyph for the manager-owned id', async () => {
    const { ctx, slots } = await bench()
    declareRoot(slots)

    await ctx.plugin({ inject: [...inject], apply }).await()

    const icon = slots.entries('settings.section.icon')[0]
    expect(icon?.options.id).toBe('plugins')
    const draw = (active: boolean): ReactElement<{ size: number }> => (icon!.component as (
      props: { size: number; active: boolean },
    ) => ReactElement<{ size: number }>)({ size: 16, active })
    // The shell requests one square edge; the selected section draws a
    // different glyph weight.
    expect(draw(false).props.size).toBe(16)
    expect(draw(true).props.size).toBe(16)
    expect(draw(true).type).not.toBe(draw(false).type)
    // The glyph leaves with the plugin's own fiber.
    await ctx.fiber.dispose()
    expect(slots.entries('settings.section.icon')).toHaveLength(0)
  })

  it('injects one business face per configuration page', async () => {
    const { ctx, slots } = await bench(['bash-sandbox', 'agent-loop', 'web-search-deepseek'])
    declareRoot(slots)
    await ctx.plugin({ inject: [...inject], apply }).await()

    await vi.waitFor(() => { expect(slots.entries('plugins.item')).toHaveLength(3) })
    for (const entry of slots.entries('plugins.item')) {
      const face = (entry as { inject?: () => unknown }).inject?.() as { hooks: Record<string, unknown> }
      expect(Object.keys(face.hooks)).toHaveLength(1)
    }
  })

  it('registers one configuration page per served namespace, in its own order, titled in the active locale', async () => {
    const { ctx, slots } = await bench(['web-search-deepseek', 'bash-sandbox', 'agent-loop'])
    declareRoot(slots)

    await ctx.plugin({ inject: [...inject], apply }).await()

    await vi.waitFor(() => { expect(slots.entries('plugins.item')).toHaveLength(3) })
    const entries = slots.entries('plugins.item')
    expect(entries.map(entry => entry.options.id)).toEqual(['web-search', 'agent-loop', 'bash'])
    expect(entries.map(entry => resolveSlotLabel(entry.options.label))).toEqual(['网页搜索', 'Agent 循环', '终端'])
    expect(entries.every(entry => entry.locale === 'settings.plugins')).toBe(true)
  })

  it('registers the Git page from its served namespace and injects its staged form', async () => {
    const { ctx, slots } = await bench(['workspace-git'])
    declareRoot(slots)
    await ctx.plugin({ inject: [...inject], apply }).await()

    await vi.waitFor(() => { expect(slots.entries('plugins.item')).toHaveLength(1) })
    const entry = slots.entries('plugins.item')[0]!
    expect(entry.component).toBe(GitCard)
    expect(entry.options).toMatchObject({ id: 'git', order: 45 })
    expect(resolveSlotLabel(entry.options.label)).toBe('Git 仓库')

    const face = (entry as { inject?: () => unknown }).inject?.() as GitCardFace
    // The face carries the card's snapshot seat plus the complete mutation API
    // its staged form drives.
    expect(face.hooks.gitCard.getSnapshot()).toMatchObject({ dirty: false, invalid: false })
    for (const action of ['edit', 'resetField', 'save', 'discard'] as const) {
      expect(typeof face[action]).toBe('function')
    }
  })

  it('registers the pages of the served namespaces only, and withdraws one the Host stops serving', async () => {
    // ui-theme is served but belongs to another surface, and a deployment
    // composing no PowerShell/POSIX executor serves no `bash` at all.
    const { ctx, slots, describeSettings, remote } = await bench(['agent-loop', 'ui-theme', 'web-search-deepseek'])
    declareRoot(slots)
    await ctx.plugin({ inject: [...inject], apply }).await()

    await vi.waitFor(() => {
      expect(slots.entries('plugins.item').map(entry => entry.options.id)).toEqual(['web-search', 'agent-loop'])
    })

    describeSettings.mockResolvedValue({
      ok: true,
      value: {
        writable: true,
        hasDocument: true,
        namespaces: [{ ns: 'agent-loop', schema: {}, value: {}, applies: 'live', secrets: [], revision: 1 }],
      },
    })
    remote.emit('settings/document-updated', ['web-search-deepseek', 1])

    await vi.waitFor(() => {
      expect(slots.entries('plugins.item').map(entry => entry.options.id)).toEqual(['agent-loop'])
    })
  })

  it('re-reads the served namespaces when the Host commits a settings document', async () => {
    // Which namespaces the Host serves is a registration fact the wire never
    // announces on its own, so the tab rides the invalidation that can
    // accompany a changed composition.
    const { ctx, slots, describeSettings, remote } = await bench(['bash'])
    declareRoot(slots)
    await ctx.plugin({ inject: [...inject], apply }).await()
    await vi.waitFor(() => { expect(describeSettings).toHaveBeenCalled() })
    describeSettings.mockClear()

    remote.emit('settings/document-updated', ['bash', 1])

    await vi.waitFor(() => { expect(describeSettings).toHaveBeenCalled() })
  })

  it('re-reads the served namespaces after a reconnect', async () => {
    const { ctx, slots, describeSettings } = await bench(['bash'])
    declareRoot(slots)
    await ctx.plugin({ inject: [...inject], apply }).await()
    await vi.waitFor(() => { expect(describeSettings).toHaveBeenCalled() })
    describeSettings.mockClear()

    ctx.emit('connection/reset')

    await vi.waitFor(() => { expect(describeSettings).toHaveBeenCalled() })
  })

  it('re-reads the credential when the Host reports the watched reference changed', async () => {
    const { ctx, slots, describeCredentials, remote } = await bench()
    declareRoot(slots)
    await ctx.plugin({ inject: [...inject], apply }).await()
    await vi.waitFor(() => { expect(describeCredentials).toHaveBeenCalled() })
    describeCredentials.mockClear()

    // A key written on another surface changes no settings section, so this
    // event is the only thing that reaches the card.
    remote.emit('credentials/reference-updated', ['DEEPSEEK_API_KEY'])

    await vi.waitFor(() => { expect(describeCredentials).toHaveBeenCalledTimes(1) })
  })

  it('ignores a credential change for a reference no card watches', async () => {
    const { ctx, slots, describeCredentials, remote } = await bench()
    declareRoot(slots)
    await ctx.plugin({ inject: [...inject], apply }).await()
    await vi.waitFor(() => { expect(describeCredentials).toHaveBeenCalled() })
    describeCredentials.mockClear()

    remote.emit('credentials/reference-updated', ['SOME_OTHER_KEY'])
    await Promise.resolve()

    expect(describeCredentials).not.toHaveBeenCalled()
  })

  it('collapses every contribution on teardown', async () => {
    const { ctx, slots } = await bench(['bash-sandbox', 'agent-loop'])
    declareRoot(slots)
    const fiber = ctx.plugin({ inject: [...inject], apply })
    await fiber.await()
    await vi.waitFor(() => { expect(slots.entries('plugins.item')).toHaveLength(2) })

    await fiber.dispose()

    expect(slots.entries('plugins.item')).toHaveLength(0)
  })
})
