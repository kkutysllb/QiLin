/** Register the Chat Conversation target, renderers, stats, and details surface. */
import type { Context } from '@qilin-agent/kylin'
import type { ImageAttachmentRef } from '@qilin-agent/attachment'
import type {} from '@qilin-agent/api-remotes/client'
import type { SessionBinding } from '@qilin-agent/api-session-controller/client'
import type { GroupKey } from '@qilin-agent/client-ui-conversation/client'
import { createSnapshotStore, type ObservableSnapshot } from '@qilin-agent/client-store'
import type { SessionId } from '@qilin-agent/session/types'
import type {} from '@qilin-agent/client-ui-sidebar-right/client'
import type {} from '@qilin-agent/client-ui-sidebar-browser/client'
import type {} from '@qilin-agent/client-ui-input-trigger/client'
// The `file` entry of `SidebarRightResourceParamsMap`, which types `{ params: { line } }` below.
import type {} from '@qilin-agent/client-ui-sidebar-documentpreview/client'
// The `trajectory` entry of `SidebarRightTabParamsMap`, which types the inspect open below.
import type {} from '@qilin-agent/client-ui-trajectory/client'
import { fileAddressFor, previewedPath } from '@qilin-agent/util-workspace-path'
// Type-only service and declaration merges used by the apply world.
import type {} from '@qilin-agent/client-locale/client'
import type {} from '@qilin-agent/client-ui-conversation/client'
import type {} from '@qilin-agent/client-ui-layout/client'
import type {} from '@qilin-agent/client-ui-renderer/client'
import type {} from '@qilin-agent/client-ui-session/client'
import type {} from '@qilin-agent/client-ui-settings/client'
import type {} from '@qilin-agent/client-ui-workspace/client'
import type {
  ChatFlowDataInjected, ChatFlowInjected, ChatNodeInjected, ChatScrollPosition, ChatViewInjected,
  QuotaNoticeInjected, QuotaNoticeState, UseGroupAction,
} from './contract/slots.ts'
import type { ChatSnapshot } from './contract/snapshot.ts'
import { EMPTY_CHAT_SNAPSHOT } from './contract/snapshot.ts'
import { ApprovalCommand } from './chat/ApprovalCommand.tsx'
import { sessionDirectory, sessionFilePath } from './file-path.ts'
import { ChatFlow } from './chat/ChatFlow.tsx'
import { QuotaNoticeHost } from './chat/QuotaNoticeHost.tsx'
import { UserContent } from './chat/UserContent.tsx'
import { UserTextEntry } from './chat/UserTextEntry.tsx'
import { ChatView } from './chat/ChatView.tsx'
import { useFlowHidden, useMotionHidden } from './chat/flow-motion.ts'
import { registerChatNodeRenderers } from './chat/register-node-renderers.ts'
import { ActivityPill, UsagePill } from './chat/StatsPills.tsx'
import { registerConversationNodes } from './conversation-nodes/register.ts'
import { registerFenceLayers } from './fence/register.ts'
import { en, NS, zh } from './locale.ts'
import { LinkOpeningRow, type LinkOpeningRowInjected } from './settings/LinkOpeningRow.tsx'
import { PerformanceUsageRow, type PerformanceUsageRowInjected } from './settings/PerformanceUsageRow.tsx'
import { TranscriptViewRow, type TranscriptViewRowInjected } from './settings/TranscriptViewRow.tsx'
import { createChatStore } from './stores.ts'
import { TranscriptViewPolicy } from './transcript-view.ts'
import { PerformanceUsagePolicy } from './performance-usage.ts'
import { derivePresentationPolicy } from './presentation-policy.ts'
import { CHAT_SETTINGS_NAMESPACE, DEFAULT_LINK_OPENING, type ChatSettings, type LinkOpening } from '../chat-settings.ts'
import { useTurnDataValue } from './chat/use-turn-data.ts'
import { bindDisclosure } from './chat/use-disclosure.ts'

/** Bind group and header visibility to the viewport of one flow render. */
export const CHAT_FLOW_INJECT: ChatFlowInjected = {
  hooks: {
    groupAction: (_standard, { motion }) => function useGroupAction(hidden, reveal) {
      return useFlowHidden(hidden, reveal, motion)
    },
    groupHeaderAction: (_standard, { motion }) => function useGroupHeaderAction(ref, hidden) {
      useMotionHidden(ref, hidden, motion)
    },
  },
}

const useStandaloneGroupAction: UseGroupAction = (hidden, reveal) => useFlowHidden(hidden, reveal, undefined)

/** Bind node-local sources and forward the flow's existing visibility hook. */
export const CHAT_NODE_INJECT: ChatNodeInjected = {
  hooks: {
    turnData: (_standard, { turnData }) => function useTurnData(key) {
      return useTurnDataValue(turnData, key)
    },
    disclosure: (_standard, { disclosureReset }) => bindDisclosure(disclosureReset),
    groupAction: (_standard, { useGroupAction }) => useGroupAction ?? useStandaloneGroupAction,
    presentation: (_standard, { usePresentation }) => usePresentation,
  },
}

/** Services required by the Chat target and its presentation registrations. */
export const inject = [
  'slots', 'sessions', 'uiWorkspace', 'uiSession', 'uiConversation', 'locale',
  'configForms', 'remote', 'remote:session', 'sidebarRight',
]

/**
 * Mount all Chat-owned contributions.
 * @param ctx - Client root context.
 */
export function apply(ctx: Context): void {
  const quotaNotice = createSnapshotStore<QuotaNoticeState | null>(null)
  let quotaNoticeSeq = 0
  // Each hold is its own token, so a release can only drop the hold it was
  // issued for: one arriving after a dismissal or a later acquisition leaves
  // that newer hold alone.
  const quotaNoticeHolds = new Set<symbol>()
  const chatSources = new WeakMap<SessionBinding, ObservableSnapshot<ChatSnapshot>>()
  const quotaSubscriptions = new Set<() => Promise<void>>()
  ctx.effect(() => async () => {
    await Promise.all([...quotaSubscriptions].map(dispose => dispose()))
  }, 'ui-chat: live quota notices')
  const chatSource = (binding: SessionBinding): ObservableSnapshot<ChatSnapshot> => {
    let source = chatSources.get(binding)
    if (source === undefined) {
      // One live quota failure publishes one frame-wide notice; history
      // replacement or paging never does, because an old failure scrolling
      // back into view is not news.
      const dispose = binding.ctx.effect(() => {
        // Live quota failures are reported only while a rendering reference retains the Session.
        const retainInfo = ctx.sessions.retainInfo(binding.sessionId)
        const retained = (): boolean => ctx.sessions.binding(binding.sessionId) === binding
          && (retainInfo.getSnapshot().retainedBy.mainView ?? 0) > 0
        let stopEvents: (() => void) | undefined
        const follow = (): void => {
          if (!retained()) {
            stopEvents?.()
            stopEvents = undefined
            return
          }
          stopEvents ??= binding.eventSource.subscribe(() => {
            // A dispatch in progress keeps calling copied listeners after unsubscription.
            if (!retained()) return
            const { change } = binding.eventSource.getSnapshot()
            if (change.kind !== 'append') return
            let publish: QuotaNoticeState | undefined
            for (const { event } of change.entries) {
              if (event.type !== 'turn/end' || event.data.reason.kind !== 'error') continue
              const { code } = event.data.reason.error
              if (quotaNoticeHolds.size > 0 || (code !== 'QUOTA' && code !== 'ACCOUNT_QUOTA')) continue
              publish = { code, seq: ++quotaNoticeSeq }
            }
            // A release inside the same event dispatch (a listener releasing its
            // own rendered reference) must suppress this dispatch's notice, but
            // listener order cannot guarantee it ran first. Decide on the
            // settled post-dispatch retention instead; the queued task still
            // precedes the dispatching await's continuation.
            if (publish === undefined) return
            queueMicrotask(() => {
              if (!retained()) return
              quotaNotice.set(publish)
            })
          })
        }
        const stopRetained = retainInfo.subscribe(follow)
        follow()
        return () => {
          stopRetained()
          stopEvents?.()
          chatSources.delete(binding)
          quotaSubscriptions.delete(dispose)
        }
      }, 'ui-chat: Session binding quota notices')
      quotaSubscriptions.add(dispose)
      const target = ctx.uiConversation.binding(binding).target('chat')
      source = {
        getSnapshot: () => target.getSnapshot() ?? EMPTY_CHAT_SNAPSHOT,
        subscribe: listener => target.subscribe(listener),
      }
      chatSources.set(binding, source)
    }
    return source
  }
  registerConversationNodes(ctx)
  registerFenceLayers(ctx)

  // The quota notice host lives in the frame-wide layer so a notice outlives
  // the Chat panel that reported it. Its chain child lets a package with a
  // billing surface claim the one live notice without importing Chat.
  ctx.slots.inject('shell.overlay', () => ctx.slots.register({
    name: 'shell.overlay', id: 'chat.quota-notice', locale: NS,
    children: { 'shell.quota-notice': { kind: 'chain', scope: 'root' } },
    inject: (): QuotaNoticeInjected => ({
      hooks: { notice: quotaNotice },
      dismissNotice: () => { quotaNoticeHolds.clear(); quotaNotice.set(null) },
      keepNoticeOpen: () => {
        // Nothing live to retain: later failures must still publish.
        if (quotaNotice.getSnapshot() === null) return () => {}
        const token = Symbol('ui-chat quota notice hold')
        quotaNoticeHolds.add(token)
        return () => { quotaNoticeHolds.delete(token) }
      },
    }),
  }, QuotaNoticeHost))
  ctx.uiSession.provide({
    hooks: ['chat'],
    resolve: binding => ({ hooks: { chat: chatSource(binding) } }),
  })

  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'ui-chat: dictionaries')
  const t = ctx.locale.bind(NS)
  const chatStore = createChatStore()
  const chatScrollPositions = new Map<SessionId, ChatScrollPosition>()
  const chatSettings = ctx.configForms.get<ChatSettings>(CHAT_SETTINGS_NAMESPACE)
  const transcriptView = new TranscriptViewPolicy(chatSettings)
  const presentation = derivePresentationPolicy(transcriptView.mode, transcriptView.collapseTiming)
  const performancePolicy = new PerformanceUsagePolicy(chatSettings)
  ctx.effect(() => () => { transcriptView.dispose(); performancePolicy.dispose() })
  const performanceUsage = performancePolicy.mode
  registerChatNodeRenderers(ctx, performanceUsage, presentation)
  ctx.slots.registerFactory({
    name: 'conversation.chat.user.content', scope: 'session', locale: NS,
    children: { 'conversation.chat.user.images': { kind: 'single', scope: 'session' } },
  }, UserContent)
  ctx.slots.registerFactory({
    name: 'conversation.user.text', scope: 'session', locale: NS,
  }, UserTextEntry)
  // The local link destination stays usable in front of persistence: writes
  // ride the scope, whose accepted section reconciles the local choice.
  const linkOpening = createSnapshotStore<LinkOpening>(
    chatSettings.getSnapshot().value?.linkOpening ?? DEFAULT_LINK_OPENING,
  )
  ctx.effect(() => chatSettings.subscribe(() => {
    const accepted = chatSettings.getSnapshot().value?.linkOpening
    if (accepted !== undefined) linkOpening.set(accepted)
  }))
  ctx.slots.inject('settings.general.item', () => ctx.slots.register({
    name: 'settings.general.item',
    id: 'link-opening',
    order: 17,
    locale: NS,
    inject: (): LinkOpeningRowInjected => ({
      hooks: {
        linkOpening,
        browserAvailable: {
          getSnapshot: () => ctx.get('sidebarRightTabs')?.get('browser') !== undefined,
          subscribe: listener => ctx.get('sidebarRightTabs')?.subscribe(listener) ?? (() => {}),
        },
      },
      setLinkOpening: (destination) => {
        linkOpening.set(destination)
        void chatSettings.set('linkOpening', destination).catch((_error: unknown) => {
          // The local choice remains usable when persistence is unavailable.
        })
      },
    }),
  }, LinkOpeningRow))
  ctx.slots.inject('settings.general.item', () => ctx.slots.register({
    name: 'settings.general.item',
    id: 'performance-usage',
    order: 30,
    locale: NS,
    inject: (): PerformanceUsageRowInjected => ({
      hooks: { performanceUsage },
      setPerformanceUsage: (mode) => { performancePolicy.setMode(mode) },
    }),
  }, PerformanceUsageRow))
  ctx.slots.inject('settings.general.item', () => ctx.slots.register({
    name: 'settings.general.item',
    id: 'transcript-view',
    order: 12,
    locale: NS,
    inject: (): TranscriptViewRowInjected => ({
      hooks: { transcriptView: transcriptView.mode, collapseTiming: transcriptView.collapseTiming },
      setTranscriptView: (mode) => { transcriptView.setMode(mode) },
      setCollapseTiming: (timing) => { transcriptView.setCollapseTiming(timing) },
    }),
  }, TranscriptViewRow))

  const nodeSources = (binding: SessionBinding): ChatFlowDataInjected => {
    const chat = chatSource(binding)
    const conversation = ctx.uiConversation.binding(binding)
    return {
      hooks: { presentation, interactionIds: ctx.uiConversation.interactions },
      keyedHooks: {
        chatNode: key => chat.getSnapshot().nodes.source(key),
        chatNodeBottom: key => chat.getSnapshot().nodes.bottomSource(key),
        chatNodeProcess: key => chat.getSnapshot().nodes.processSource(key),
        chatGroup: key => conversation.snapshot.getSnapshot().views.grouped('chat')?.groupSource(key as GroupKey),
      },
    }
  }

  ctx.slots.inject('conversation.chat.flow', () => ctx.slots.register({
    name: 'conversation.chat.flow', locale: NS, store: chatStore,
    children: {
      'conversation.chat.node': { kind: 'keyed', scope: 'session', inject: CHAT_NODE_INJECT },
      'conversation.message.images': { kind: 'single', scope: 'session' },
    },
    inject: (sessionId: SessionId): ChatFlowDataInjected => {
      const binding = ctx.sessions.binding(sessionId)
      if (binding === undefined) throw new Error(`ui-chat: unknown session "${sessionId}"`)
      return nodeSources(binding)
    },
  }, ChatFlow))

  ctx.slots.inject('conversation.view', () => {
    const disposeView = ctx.slots.register({
      name: 'conversation.view',
      id: 'chat',
      order: 0,
      label: () => t('view.chat'),
      locale: NS,
      children: {
        'conversation.chat.flow': { kind: 'single', scope: 'session', inject: CHAT_FLOW_INJECT },
        'conversation.chat.text-interaction': { kind: 'keyed', scope: 'session' },
        'conversation.chat.markdown.fence': { kind: 'hoc', scope: 'session' },
        'conversation.chat.aside': { kind: 'single', scope: 'session' },
      },
      store: chatStore,
      inject: (sessionId: SessionId): ChatViewInjected => {
        const binding = ctx.sessions.binding(sessionId)
        if (binding === undefined) throw new Error(`ui-chat: unknown session "${sessionId}"`)
        const session = binding.session
        return {
          ...nodeSources(binding),
          dispatchInteraction: gesture => ctx.uiConversation.interactions.dispatch(sessionId, gesture),
          resolveFilePath: sessionFilePath(ctx, sessionId),
          // A tool card's inspect action opens the Sidebar's ledger tab,
          // addressed to that call through the navigation parameters.
          openTrajectory: (callId) => {
            ctx.sidebarRight.openTab('trajectory', { params: { focus: callId } })
          },
          // Files open in the right Sidebar, not in a desktop application: the
          // content stays in the product, beside the conversation that produced
          // it. An absolute path names its file wherever the Session works. A
          // relative path resolves from the Session's directory at click time,
          // so one written before a directory move follows the move. The
          // address, `qilin-resource://file/session/<id>/<absolute path>`,
          // carries the resolved path: the opened tab keeps its file across
          // later moves. Which tab type claims the address is the Sidebar's
          // decision, not this call site's.
          // A renderable document names the preview viewer, so reading the
          // delivery is the first open; the viewer's edit affordance reaches
          // the editor. Everything else takes the ranked claim. A line travels
          // as a navigation parameter, not as part of the address: the file is
          // one piece of content whether it is opened at its top or at line
          // 400, so the same tab is revealed and told where to land — and a
          // line names the code view, so it keeps the ranked claim.
          openFile: async (path, options) => {
            const directory = sessionDirectory(ctx.sessions, sessionId)
            const url = fileAddressFor(sessionId, directory, path)
            if (options?.line !== undefined) ctx.sidebarRight.openResource(url, { params: { line: options.line } })
            else if (previewedPath(path)) ctx.sidebarRight.openResource(url, { kind: 'text' })
            else ctx.sidebarRight.openResource(url)
            await Promise.resolve()
          },
          openSkill: (name) => {
            const scope = ctx.sessions.scope(sessionId)
            if (scope === undefined) return
            ctx.get('inputTriggers')?.sessionOf(scope).openReference('skill', { ref: `/${name}` })
          },
          openExternalLink: (url) => {
            if (linkOpening.getSnapshot() === 'sidebar' && ctx.get('sidebarRightTabs')?.get('browser') !== undefined) {
              ctx.sidebarRight.openTab('browser', { params: { url } })
            } else {
              window.open(url, '_blank', 'noopener,noreferrer')
            }
          },
          loadOlder: () => { void session.loadOlder() },
          loadThrough: seq => session.loadThrough(seq),
          loadImage: Object.assign(
            (attachment: ImageAttachmentRef) => ctx.uiConversation.imageUrl(sessionId, attachment),
            { peek: (attachment: ImageAttachmentRef) => ctx.uiConversation.peekImageUrl(sessionId, attachment) },
          ),
          chatScroll: {
            save: (position) => {
              if (position === null) chatScrollPositions.delete(sessionId)
              else chatScrollPositions.set(sessionId, position)
            },
            read: () => chatScrollPositions.get(sessionId) ?? null,
          },
          forkAt: (seq) => {
            ctx.sessions.fork({ sessionId, atSeq: seq, increaseTitle: true })
              .then((childId) => { ctx.uiWorkspace.openSession(childId) })
              .catch(() => {
                // Fork or child-title failure leaves the source view unchanged.
              })
          },
          editUserMessage: (text) => {
            // SessionId-explicit conversation route (like imageUrl): avoids a
            // scope-addressed service inject that cordis would reject here.
            ctx.uiConversation.fillDraft(sessionId, text)
          },
          retryTurn: (turn) => {
            // The Session snapshot already carries the failure; a rejected
            // retry lands in promptError and needs no local state here.
            void ctx.uiConversation.retryTurn(sessionId, turn).catch(() => {})
          },
          // The fixed control prompt reaches the model and the log verbatim;
          // the hint above still names the typed alternative.
          continueGeneration: () => { void ctx.uiConversation.sendText(sessionId, 'Continue').catch(() => {}) },
        }
      },
    }, ChatView)
    return disposeView
  })

  // One dock entry per pill, so a plugin replaces or adds a single pill by id.
  const statPillInject = () => ({ hooks: { performanceUsage } })
  ctx.slots.inject('conversation.composer.dock', function* () {
    yield ctx.slots.register({
      name: 'conversation.composer.dock', id: 'activity', order: 0, locale: NS, inject: statPillInject,
    }, ActivityPill)
    yield ctx.slots.register({
      name: 'conversation.composer.dock', id: 'usage', order: 1, locale: NS, inject: statPillInject,
    }, UsagePill)
  })

  ctx.slots.inject('conversation.approval.detail', () =>
    ctx.slots.register({ name: 'conversation.approval.detail' }, ApprovalCommand))

}
