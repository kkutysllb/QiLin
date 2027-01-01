// @vitest-environment jsdom
/**
 * Real tsdown artifact shape: lib/client.js hands off through
 * window.__ModuleLoader__.load, resolves externals through the injected
 * require, returns the exports (apply + inject), and a mounted apply
 * registers the Sidebar tab type and its keyed body seat. Skips when dist/
 * is not built (`pnpm --filter @qilin-agent/client-ui-trajectory bundle`).
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { Context } from '@qilin-agent/kylin'
import { createSnapshotStore } from '@qilin-agent/client-store'
import { stubConfigForm } from '@qilin-agent/client-test-runtime'
import { afterEach, describe, expect, it } from 'vitest'
import { UiConversation } from '@qilin-agent/client-ui-conversation/client'
import { SlotRegistry } from '@qilin-agent/client-ui-renderer/client'
import { tabInfoFactory } from '@qilin-agent/client-ui-sidebar-right/src/client/tab-info.ts'
import { SidebarRightTabRegistry } from '@qilin-agent/client-ui-sidebar-right/src/client/tab-registry.ts'
import { TRAJECTORY_ID, TRAJECTORY_KIND } from '../src/client/trajectory-tab-definition.ts'

const PLUGIN_ID = '@qilin-agent/client-ui-trajectory'

interface Handoff { id: string; factory: (require: (spec: string) => unknown) => Record<string, unknown> }
type Win = { __ModuleLoader__?: { load(h: Handoff): void } }

function readBundle(): string | undefined {
  try {
    // import.meta.url is http-scheme in the jsdom pool; vitest runs from the
    // repo root, so resolve the artifact repo-relatively instead.
    return readFileSync(resolve('packages/client/ui-trajectory/lib/client.js'), 'utf8')
  } catch {
    return undefined
  }
}

afterEach(() => {
  delete (window as Win).__ModuleLoader__
  for (const el of document.querySelectorAll('style')) el.remove()
})

describe('tsdown client artifact', () => {
  const code = readBundle()

  async function loadArtifact() {
    let handoff: Handoff | undefined
    ;(window as Win).__ModuleLoader__ = { load: (h) => { handoff = h } }
    // The implied-eval ban targets accidental string execution, not this
    // deliberate built-bundle fixture running in the window scope.
    // oxlint-disable-next-line typescript/no-implied-eval, typescript/no-unsafe-call
    new Function(code!)()
    expect(handoff).toBeDefined()
    const modules = new Map<string, unknown>([
      ['react', await import('react')],
      ['react/jsx-runtime', await import('react/jsx-runtime')],
      ['react-dom', await import('react-dom')],
      ['@qilin-agent/client-store', await import('@qilin-agent/client-store')],
      ['@qilin-agent/client-ui-conversation/client', await import('@qilin-agent/client-ui-conversation/client')],
      ['@qilin-agent/client-ui-primitives', await import('@qilin-agent/client-ui-primitives')],
    ])
    const exports = handoff!.factory((spec) => {
      if (!modules.has(spec)) throw new Error(`unexpected require: ${spec}`)
      return modules.get(spec)
    })
    return { handoff: handoff!, exports }
  }

  it.skipIf(code === undefined)('hands off with the manifest id and a DI-require factory', async () => {
    const { handoff, exports } = await loadArtifact()
    expect(handoff.id).toBe(PLUGIN_ID)
    expect(exports.apply).toBeTypeOf('function')
    expect(exports.inject).toEqual([
      'slots', 'sessions', 'uiSession', 'uiConversation', 'sidebarRight', 'sidebarRightTabs', 'locale',
    ])
  })

  it.skipIf(code === undefined)('mounted as an object plugin, apply registers the Sidebar tab type and its body seat', async () => {
    const { exports } = await loadArtifact()
    const ctx = new Context()
    const slots = new SlotRegistry(ctx)
    ctx.provide('uiSession', { provide: () => () => {} } as never)
    // The Sidebar's role: own the tab-type registry and declare the keyed body
    // seat the type registers into before its riders land.
    const tabs = new SidebarRightTabRegistry(ctx)
    ctx.provide('sidebarRightTabs', tabs as never)
    // The Sidebar's controller: the graph body's Ledger control opens the
    // ledger type through it.
    ctx.provide('sidebarRight', { openTab: () => {} } as never)
    slots.register({
      name: 'root',
      children: {
        'sidebar.right.pane.tab': {
          kind: 'keyed',
          scope: 'session',
          inject: { hooks: { tabInfo: tabInfoFactory } },
        },
        'conversation.view': { kind: 'list', scope: 'session' },
      },
    }, (_p: { renderSlot?: unknown }) => null)
    // Paging is session-owned; this registration-only probe never renders the
    // entry, so the binding stays deliberately empty. The locale plugin backs
    // registration-time copy (its settings scope needs a connection handle and
    // the Host-facing settings/remote seams).
    const sessions = { binding: () => undefined }
    ctx.provide('sessions', sessions)
    const uiConversation = new UiConversation(ctx, sessions as never, 3)
    const { events, views } = uiConversation
    ctx.provide('connection', { api: { settings: {} }, isLoopback: false } as never)
    ctx.provide('remote', { $on: () => () => {} } as never)
    ctx.provide('configForms', { developerTools: { enabled: createSnapshotStore(true) }, get: () => stubConfigForm().scope } as never)
    const locale = await import('@qilin-agent/client-locale/client')
    const localeFiber = ctx.use({ inject: [...locale.inject], apply: locale.apply })
    await localeFiber
    const fiber = ctx.use(exports as { apply: (ctx: Context) => void })
    await fiber
    expect(tabs.get(TRAJECTORY_KIND)?.id).toBe(TRAJECTORY_ID)
    // The ledger keeps the Sidebar's keyed body seat; the graph is a conversation View.
    expect(slots.entries('sidebar.right.pane.tab').map(e => e.options.key)).toEqual([TRAJECTORY_ID])
    expect(slots.entries('conversation.view').map(e => e.options.id)).toEqual(['trajectory'])
    expect(events.entries().length).toBeGreaterThan(0)
    expect(views.entries()).toHaveLength(1)
    await fiber.dispose()
    expect(tabs.get(TRAJECTORY_KIND)).toBeUndefined()
    expect(slots.entries('sidebar.right.pane.tab')).toHaveLength(0)
    expect(events.entries()).toEqual([])
    expect(views.entries()).toEqual([])
  })

  it.skipIf(code === undefined)('injects plugin-tagged module CSS during factory execution', async () => {
    await loadArtifact()
    const tags = document.querySelectorAll(`style[data-plugin=${JSON.stringify(PLUGIN_ID)}]`)
    expect(tags.length).toBeGreaterThan(0)
  })
})
