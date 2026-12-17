/** Web subagent catalog, navigation, activity reporting, and addressed-session composer owner. */
import { createElement, type ReactNode } from 'react'
import type { Context as ClientContext } from '@qilin-agent/kylin'
import type { SubagentAddress } from '@qilin-agent/subagent/client'
import type { SessionId } from '@qilin-agent/session/types'
import type { ComposerChainProps } from '@qilin-agent/client-ui-conversation/client'
import { IconAgentsOutlineRegular } from '@qilin-agent/client-ui-primitives'
import { SubagentHeaderLineage } from './SubagentHeaderLineage.tsx'
import { subagentActivities, type SubagentCatalogInjected } from './SubagentCatalog.tsx'
import { SubagentRowActions, type SubagentRowActionsInjected } from './SubagentRowActions.tsx'
import {
  SubagentReadOnlyComposer, type SubagentReadOnlyMatch,
} from './SubagentReadOnlyComposer.tsx'
import { registerSidebarChat, subagentChatAddress } from './sidebar-chat/index.tsx'
import type {} from '@qilin-agent/client-locale/client'
import type {} from '@qilin-agent/client-ui-chat/client'
import type {} from '@qilin-agent/client-ui-renderer/client'
import type {} from '@qilin-agent/client-ui-session/client'
import type { SessionPanelActivityItem } from '@qilin-agent/client-ui-session-panel/client'
import type {} from '@qilin-agent/client-ui-session-status/client'
import type {} from '@qilin-agent/client-ui-sidebar-right/client'
import type {} from '@qilin-agent/client-ui-workspace/client'
import { en, NS, zh, type SubagentKey } from './locales.ts'

declare module '@qilin-agent/client-ui-slots' {
  interface LocaleNamespaceMap {
    /** Subagent catalog and read-only composer copy. */
    'subagent': SubagentKey
  }
}

export type { SubagentCatalogInjected } from './SubagentCatalog.tsx'
export type { SubagentHeaderLineageProps } from './SubagentHeaderLineage.tsx'
export type { SubagentRowActionsInjected, SubagentRowActionsProps } from './SubagentRowActions.tsx'
export type {
  SubagentReadOnlyComposerProps, SubagentReadOnlyMatch,
} from './SubagentReadOnlyComposer.tsx'

/**
 * Required services for subagent presentation and navigation. `uiSession.sessionStatus` provides the
 * `useSessionStatus` hook the lineage header and the activity source read from, so the plugin unloads and
 * reloads with it.
 */
export const inject = ['sessions', 'uiWorkspace', 'slots', 'locale', 'sidebarRight', 'uiSession', 'uiSession.sessionStatus']

/** Claim the composer for one-shot history or an unavailable continuation owner. */
function selectReadOnlySubagent(owner: ComposerChainProps): SubagentReadOnlyMatch | null {
  const subagent = owner.session?.subagent
  if (subagent === undefined || subagent === null) return null
  if (subagent.address.mode === 'unknown') return { reason: 'unknown' }
  if (subagent.address.mode === 'one-shot') return { reason: 'one-shot' }
  // Until a Host summary establishes parent availability, keep the normal
  // disabled composer instead of claiming that the parent is offline.
  if (subagent.parentAvailable !== false) return null
  // A RUNNING parent-offline continuable child keeps the default composer:
  // its input is disabled there, but the same primary Stop stays available so
  // the child can be interrupted. Once it stops, this takeover returns.
  return owner.session?.running === true ? null : { reason: 'parent-unavailable' }
}

/** 16px subagent glyph rendered in the Session island's keyed activity icon slot. */
function SubagentActivityIcon(): ReactNode {
  return createElement(IconAgentsOutlineRegular, { size: 16 })
}

/**
 * Client plugin body: register the breadcrumb switcher, the flat subagents
 * activity source with its island icon and row controls, and the read-only
 * composer.
 * @param ctx - client root context.
 */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'ui-subagent: dictionaries')
  const t = ctx.locale.bind(NS)
  // The Session panel provides the service; the entries below do not wait for it.
  ctx.inject(['sessionPanelActivities'], (scope) => {
    scope.effect(() => scope.sessionPanelActivities.register({
      id: 'subagents',
      // After change requests (100), before sidechat (220) and shared tasks (250).
      order: 200,
      title: () => t('section.title'),
      observe: (sessionId) => {
        let cachedList: ReturnType<typeof ctx.sessions.list.getSnapshot> | undefined
        let cachedStatus: ReturnType<typeof ctx.uiSession.sessionStatus.getSnapshot> | undefined
        let cachedRevision = -1
        let cached: readonly SessionPanelActivityItem[] = []
        const openHandlers = new Map<string, () => void>()
        const openHandler = (address: SubagentAddress): () => void => {
          const key = `${address.parentSessionId}:${address.childSessionId}:${address.mode}`
          let handler = openHandlers.get(key)
          if (handler === undefined) {
            handler = () => { ctx.uiWorkspace.openSession(address) }
            openHandlers.set(key, handler)
          }
          return handler
        }
        return {
          getSnapshot: () => {
            const list = ctx.sessions.list.getSnapshot()
            const status = ctx.uiSession.sessionStatus.getSnapshot()
            const revision = ctx.locale.getSnapshot().revision
            if (list !== cachedList || status !== cachedStatus || revision !== cachedRevision) {
              cachedList = list
              cachedStatus = status
              cachedRevision = revision
              cached = subagentActivities(list.projectionsBySession, list.byId, status, sessionId, { openHandler, t })
            }
            return cached
          },
          subscribe: (listener) => {
            const offs = [
              ctx.sessions.list.subscribe(listener),
              ctx.uiSession.sessionStatus.subscribe(listener),
              ctx.locale.subscribe(listener),
            ]
            return () => {
              for (const off of offs) off()
            }
          },
        }
      },
    }), 'ui-subagent: activity')
  })
  ctx.inject(['resources', 'sidebarRightTabs'], (scope) => {
    registerSidebarChat(scope, ctx.locale.bind(NS))
  })
  const openChildAside = (address: SubagentAddress): void => {
    ctx.sidebarRight.openResource(subagentChatAddress(address), {
      kind: 'subagentchat',
      preferNewPane: true,
    })
  }
  const catalogActions = (_parentSessionId: SessionId): SubagentCatalogInjected => ({
    openChild(address: SubagentAddress) {
      ctx.uiWorkspace.openSession(address)
    },
    openChildAside,
    async prepareCatalog(parentSessionId: SessionId) {
      await ctx.sessions.refreshProjections(parentSessionId)
      const parent = ctx.sessions.list.getSnapshot().projectionsBySession[parentSessionId]
      if (parent?.state !== 'ready') return
      for (const entry of parent.values.subagentCatalog ?? []) {
        if (entry.mode === 'external') continue
        if (ctx.sessions.list.getSnapshot().projectionsBySession[entry.id]?.state === 'error') continue
        await ctx.sessions.refreshProjections(entry.id)
      }
    },
    refreshProjection(parentSessionId: SessionId) {
      void ctx.sessions.refreshProjections(parentSessionId)
    },
  })
  ctx.slots.inject(
    'conversation.session.panel.activity.icon',
    () => ctx.slots.register({
      name: 'conversation.session.panel.activity.icon',
      key: 'subagents',
    }, SubagentActivityIcon),
  )
  const rowActions: SubagentRowActionsInjected = { openChildAside }
  ctx.slots.inject(
    'conversation.session.panel.activity.item.actions',
    () => ctx.slots.register({
      name: 'conversation.session.panel.activity.item.actions',
      key: 'subagents',
      locale: NS,
      inject: () => rowActions,
    }, SubagentRowActions),
  )
  ctx.slots.inject(
    'conversation.session.header.lineage',
    () => ctx.slots.register({
      name: 'conversation.session.header.lineage',
      locale: NS,
      inject: catalogActions,
    }, SubagentHeaderLineage),
  )
  ctx.slots.inject(
    'conversation.composer',
    () => ctx.slots.register({
      name: 'conversation.composer',
      priority: -10,
      locale: NS,
      select: selectReadOnlySubagent,
    }, SubagentReadOnlyComposer),
  )
}
