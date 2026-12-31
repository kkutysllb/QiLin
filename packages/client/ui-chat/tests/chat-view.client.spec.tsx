// @vitest-environment jsdom

import type { ProcessGroupData } from '../src/client/contract/process-groups.ts'
import type {
  UseChatNodeTurnData, UseDisclosure, UseGroupAction, UsePresentation,
} from '../src/client/contract/slots.ts'
import type { ChatConversationViewNode } from '../src/client/contract/chat-nodes.ts'
import type { GlobalStandardProps, PropsRenderFactories, PropsRenderSlots, SlotFactoryMap } from '@qilin-agent/client-ui-slots'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { StrictMode, useEffect, useMemo } from 'react'
import type {
  AssistantMessageNode, ChatFlowHookContext, ChatFlowOwnerProps, ChatFlowSlotProps,
  ChatNode, ChatNodeHookContext, ChatNodeOwnerProps, ChatSnapshot,
  ChatViewSlotProps, CommandNode, CompactionSummaryNode, ContextMessageNode, ConversationNode,
  ModelRetryNode, StartedToolCall, SteeringMessageNode,
  ToolCallBlock, ToolResultNode, TurnErrorNode, TurnMaxTokensNode,
  TranscriptViewMode, UserMessageNode,
} from '@qilin-agent/client-ui-chat/client'
import {
  EMPTY_INBOX_DISPLAY, type InboxDisplay, type SessionListState, type SessionSnapshot,
} from '@qilin-agent/api-session-controller/client'
import type {
  ConversationGroupedView,
  ConversationSnapshot, ConversationViewSnapshotStore, GroupKey, GroupSnapshot,
  MessageImagesOwnerProps, NodeKey, StepLocation,
} from '@qilin-agent/client-ui-conversation/client'
import type { WorkspaceSnapshot } from '@qilin-agent/api-workspace-controller/client'
import { SessionSeq, type SessionId } from '@qilin-agent/session/types'
import type { SessionStatusSnapshot } from '@qilin-agent/client-ui-session-status/client'
import type { KeyedSnapshotSelectorHook, SnapshotSelectorHook } from '@qilin-agent/client-ui-slots'
import { allowAllAccess, bindSnapshotSelector, makeTranslate, responsiveHooks, themeHooks } from '@qilin-agent/client-test-runtime'
import { createSnapshotStore, type ObservableSnapshot } from '@qilin-agent/client-store'
import { EMPTY_CONVERSATION_SNAPSHOT } from '@qilin-agent/client-ui-conversation/client'
import { zh as commonZh } from '@qilin-agent/client-locale/src/locales/zh.ts'
import { PartialArguments } from '@qilin-agent/util-values'
import { createChatStore } from '../src/client/stores.ts'
import { derivePresentationPolicy, type CollapseTiming } from '../src/client/presentation-policy.ts'
import { CHAT_FLOW_INJECT, CHAT_NODE_INJECT } from '../src/client/apply.ts'
import { ChatView } from '../src/client/chat/ChatView.tsx'
import { ChatFlow } from '../src/client/chat/ChatFlow.tsx'
import { contextMenuHook } from '@qilin-agent/client-test-runtime'
import { zh } from '../src/client/locale.ts'
import { AssistantNodeView, type AssistantNodeInjected } from '../src/client/chat/AssistantNodeView.tsx'
import { CommandNodeView, ManualCompactionNodeView } from '../src/client/chat/CommandNodeView.tsx'
import {
  CompactionNodeView, ContextMessageNodeView, RetryNodeView, TurnErrorNodeView,
  TurnMaxTokensNodeView, UnknownNodeView, UserMessageNodeView,
} from '../src/client/chat/MessageItem.tsx'
import { UserContent } from '../src/client/chat/UserContent.tsx'
import { UserTextEntry } from '../src/client/chat/UserTextEntry.tsx'
import { TurnTailNodeView } from '../src/client/chat/TurnTailNodeView.tsx'
import { TurnProcessNodeView } from '../src/client/chat/TurnProcessNodeView.tsx'
import { SystemPromptNodeView } from '../src/client/chat/SystemPromptRow.tsx'
import { formatRunDuration as durationParts } from '../src/client/chat/message-chrome.ts'
import { ChatSnapshotBuilder } from '../src/client/conversation-nodes/chat-snapshot-builder.ts'
import { ProcessState } from '../src/client/conversation-nodes/process-groups.ts'
import type { TurnProcessSpec } from '../src/client/contract/turn-process.ts'
import { chatSnapshotFixture, type ChatFixtureInput } from './chat-snapshot-fixture.client.ts'
import { installTurnNavigatorObserver } from './turn-navigator-fixture.ts'
import { ConversationGroupStore } from '../../ui-conversation/src/client/conversation/group-store.ts'



function installGroupedSnapshot(
  builder: ChatSnapshotBuilder, state: ProcessState, groups: ConversationGroupStore<ProcessGroupData>, source: ChatSnapshot,
): ChatSnapshot {
  const snapshot = builder.replace({ nodes: source.nodes.values(), timeline: source.timeline })
  const input = builder.groupInput()
  state.accept(input)
  const update = state.output()
  if (update !== null) groups.prepareAndInstall(update, input.readNode)
  builder.publish()
  groups.publish()
  return snapshot
}

function formatRunDuration(ms: number, t: Parameters<typeof durationParts>[1]): string {
  return durationParts(ms, t).map(part => part.text).join('')
}

// Every session-scope fixture carries the resource hook the resources plugin merges into GlobalStandardProps.
const useResource = (() => ({ status: 'none' as const, value: undefined, failure: undefined })) as GlobalStandardProps['useResource']

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
// Keyless create() persists under the bare declared key; clear between cases
// so one harness's selection cannot rehydrate into the next.
beforeEach(() => {
  localStorage.clear()
  installTurnNavigatorObserver()
})

const SID = 's1' as SessionId
type RoutedChatNodeOwner = Parameters<NodeRenderer>[1]

function testInboxView(partial: Partial<InboxDisplay> = {}): InboxDisplay {
  const queue = partial.queue ?? []
  const admitting = partial.admitting ?? []
  const steering = partial.steering ?? []
  return {
    queue,
    admitting,
    steering,
    latestLocalChat: partial.latestLocalChat ?? null,
    steeringId: partial.steeringId ?? null,
    hasUnsettled: partial.hasUnsettled ?? (queue.length > 0 || admitting.length > 0 || steering.length > 0),
  }
}

function sessionSnapshot(overrides: Partial<SessionSnapshot> = {}): SessionSnapshot {
  return {
    sessionId: SID,
    inbox: EMPTY_INBOX_DISPLAY,
    running: false,
    removed: false,
    openState: 'open',
    openError: null,
    hasMore: false,

    historyWasPartial: false,

    historyLoadStatus: 'idle',

    loadingOlder: false,
    promptError: null,
    blank: false,
    subagent: null,
    lastAgentError: null,
    promptAttempted: true,
    awaitingFirstTurn: false,
    ...overrides,
  }
}

/** Scripted Session source: set() swaps the top-level object like the real Controller binding. */
function makeSessionSource(init: Partial<SessionSnapshot> = {}) {
  let snap = sessionSnapshot(init)
  const subs = new Set<() => void>()
  return {
    set: (next: Partial<SessionSnapshot>) => {
      snap = { ...snap, ...next }
      for (const fn of [...subs]) fn()
    },
    source: {
      getSnapshot: () => snap,
      subscribe: (fn: () => void) => {
        subs.add(fn)
        return () => subs.delete(fn)
      },
    },
  }
}

type ChatSlice = Omit<ChatFixtureInput, 'turnEndReasons'>
type HarnessUpdate = ChatSlice & Partial<SessionSnapshot> & { readonly chat?: ChatSnapshot }

/** Scripted Chat target source, independent from Session lifecycle state. */
function makeChatSource(init: ChatSlice = {}, snapshot?: ChatSnapshot) {
  let input = init
  let snap = snapshot ?? chatSnapshotFixture(input)
  const subs = new Set<() => void>()
  return {
    set: (next: ChatSlice) => {
      input = { ...input, ...next }
      snap = chatSnapshotFixture(input, snap)
      for (const fn of [...subs]) fn()
    },
    replace: (next: ChatSnapshot) => {
      snap = next
      for (const fn of [...subs]) fn()
    },
    source: {
      getSnapshot: () => snap,
      subscribe: (fn: () => void) => {
        subs.add(fn)
        return () => subs.delete(fn)
      },
    },
  }
}

const user = (seq: number, text: string): UserMessageNode => ({
  kind: 'user',
  seq,
  time: seq * 1000,
  content: [{ type: 'text', text }] as never,
  source: null,
})
const userInTurn = (seq: number, text: string, turn: number): ConversationNode => ({
  ...user(seq, text),
  // The production Location index owns this association. The component fixture
  // accepts the extra coordinate so component tests can build the same view.
  turn,
} as unknown as ConversationNode)
const assistant = (seq: number, text: string, turn = 1, step = 1): AssistantMessageNode => ({
  kind: 'assistant', seq, time: seq * 1_000, turn, step, blocks: [{ kind: 'text', text }],
})
const reasoningAssistant = (seq: number, text: string, turn = 1, step = 1): AssistantMessageNode => ({
  kind: 'assistant', seq, time: seq * 1_000, turn, step, blocks: [{ kind: 'reasoning', text }],
})
const context = (seq: number, text: string, turn?: number): ContextMessageNode & { turn?: number } => ({
  kind: 'context', seq, time: seq * 1_000, content: [{ type: 'text', text }], source: null,
  producer: { role: 'inject', label: null }, form: null,
  ...(turn === undefined ? {} : { turn }),
})
const steering = (seq: number, text: string, turn: number): SteeringMessageNode & { turn: number } => ({
  kind: 'steering', messageId: `steering-${String(seq)}` as SteeringMessageNode['messageId'],
  seq, time: seq * 1_000, turn, content: [{ type: 'text', text }], source: null,
})
const retry = (seq: number): ModelRetryNode => ({
  kind: 'model-retry', retryId: 'chat-view-retry' as ModelRetryNode['retryId'],
  seq, time: seq * 1_000, turn: 1, step: 0,
  retryState: 'scheduled',
  provider: 'mock', mode: 'normal', policyKey: 'mock-normal',
  retry: 1, maxRetries: 2, delayMs: 450,
  failure: { code: 'TRANSPORT', message: '连接被重置' },
})
const turnError = (seq: number, code?: string): TurnErrorNode => ({
  kind: 'turn-error', seq, time: seq * 1_000, turn: 1, step: 0,
  message: seq === 2 ? 'API key is invalid' : 'plugin exploded',
  ...(code === undefined ? {} : { code }),
})
const turnMaxTokens = (seq: number): TurnMaxTokensNode => ({
  kind: 'turn-max-tokens', seq, time: seq * 1_000, turn: 1, step: 0,
})
const toolResult = (seq: number, callId: string, name = 'bash'): ToolResultNode => ({
  kind: 'tool-result', seq, time: seq * 1_000, callId,
  name, args: PartialArguments.fromText(`{"command":"cmd-${callId}","description":"run ${callId}"}`),
  call: { name, argsRaw: `{"command":"cmd-${callId}","description":"run ${callId}"}` },
  callTime: seq * 1_000 - 500,
  content: [], isError: false, subCalls: [],
})
const runningCall = (callId: string, name = 'bash'): StartedToolCall => ({
  phase: 'start' as const, args: PartialArguments.fromText(`{"command":"cmd-${callId}"}`), callId, name, argsRaw: `{"command":"cmd-${callId}"}`, turn: 2, step: 1, time: 1_000, subCalls: [],
})
const command = (over: Partial<CommandNode> = {}): CommandNode => ({
  kind: 'command', seq: 5, time: 5_000, commandId: 'cmd-1' as CommandNode['commandId'],
  name: 'plan', args: '', outcome: { kind: 'success', text: '已进入 plan mode' },
  ...over,
})
const compaction = (over: Partial<CompactionSummaryNode> = {}): CompactionSummaryNode => ({
  kind: 'compaction', seq: 8, time: 8_000,
  summary: '## 压缩摘要\n\n保留的事实。',
  summaryEventSeq: 7,
  shadowedItemCount: 16,
  shadowedTokenCount: 11_309,
  ...over,
})

/** Empty sessions-list hook for the global standard-kit seat. */
function emptySessions() {
  const store = createSnapshotStore<SessionListState>(
    { ids: [], byId: {}, phase: 'ready', projectionsBySession: {} })
  return bindSnapshotSelector(store)
}

function emptyWorkspaces() {
  const store = createSnapshotStore<WorkspaceSnapshot>({
    items: [], archivedSessionIds: [], pinnedSessionIds: [], state: 'idle', phase: 'ready', error: null,
  })
  return bindSnapshotSelector(store)
}

function bindKeyedSnapshotSelector<Value>(
  resolve: (key: string) => ObservableSnapshot<Value>,
): KeyedSnapshotSelectorHook<Value> {
  const hooks = new WeakMap<object, SnapshotSelectorHook<Value>>()
  return ((key: string, selector?: (value: Value) => unknown, equal?: (left: unknown, right: unknown) => boolean) => {
    const source = resolve(key)
    let useValue = hooks.get(source)
    if (useValue === undefined) {
      useValue = bindSnapshotSelector(source)
      hooks.set(source, useValue)
    }
    return useValue(selector ?? ((value: Value) => value), equal)
  }) as KeyedSnapshotSelectorHook<Value>
}

declare const nodeDispatch: PropsRenderSlots<'conversation.chat.node'>['renderSlot']
declare const flowDispatch: PropsRenderSlots<'conversation.chat.flow'>['renderSlot']
type NodeRenderer = typeof nodeDispatch<'conversation.chat.node'>
type FlowRenderer = typeof flowDispatch<'conversation.chat.flow'>
type ImageRenderer = (owner: MessageImagesOwnerProps) => React.ReactNode

/** Every Factory input props visible to this program, for `'in'` narrowing in the harness dispatcher. */
type FactoryInputOf<F extends keyof SlotFactoryMap> =
  SlotFactoryMap[F] extends { props: infer P extends object } ? P : object
type FactoryInputs = { [F in keyof SlotFactoryMap]: FactoryInputOf<F> }[keyof SlotFactoryMap]
type ToolOwner = Pick<ChatNodeOwnerProps, 'openFile' | 'inspectCall'> & {
  readonly callId: string
  readonly toolName: string
  readonly block: ToolCallBlock
}

const renderCommandSlot: React.ComponentProps<typeof CommandNodeView>['renderSlot'] =
  (_key, _owner, opts) => opts?.fallback ?? null
const renderTurnTailSlot: React.ComponentProps<typeof TurnTailNodeView>['renderSlot'] = () => null

function HarnessChatFlow({ standard, owner, hookContext, renderSlot, renderFactorySlot }: {
  readonly standard: ChatViewSlotProps
  readonly owner: ChatFlowOwnerProps
  readonly hookContext: ChatFlowHookContext
  readonly renderSlot: ChatFlowSlotProps['renderSlot']
  readonly renderFactorySlot: PropsRenderFactories['renderFactorySlot']
}) {
  const hooks = useMemo(() => ({
    useGroupAction: CHAT_FLOW_INJECT.hooks.groupAction(standard, hookContext),
    useGroupHeaderAction: CHAT_FLOW_INJECT.hooks.groupHeaderAction(standard, hookContext),
  }), [standard, hookContext])
  const { renderSlot: _rootRenderSlot, __renders: _rootRenders, ...shared } = standard
  return <ChatFlow {...shared} {...owner} {...hooks} renderSlot={renderSlot} renderFactorySlot={renderFactorySlot} />
}

function HarnessChatNode({ standard, owner, hookContext, usePerformanceUsage, toolOwners, fallback, renderFactorySlot }: {
  readonly standard: ChatViewSlotProps & Pick<AssistantNodeInjected, 'fileMentions'>
  readonly owner: RoutedChatNodeOwner
  readonly hookContext: ChatNodeHookContext
  readonly usePerformanceUsage: React.ComponentProps<typeof TurnTailNodeView>['usePerformanceUsage']
  readonly toolOwners: ToolOwner[]
  readonly fallback: React.ReactNode
  readonly renderFactorySlot: PropsRenderFactories['renderFactorySlot']
}) {
  const hooks = useMemo(() => ({
    useTurnData: CHAT_NODE_INJECT.hooks.turnData(standard, hookContext),
    useDisclosure: CHAT_NODE_INJECT.hooks.disclosure(standard, hookContext),
    useGroupAction: CHAT_NODE_INJECT.hooks.groupAction(standard, hookContext),
    usePresentation: CHAT_NODE_INJECT.hooks.presentation(standard, hookContext),
  }), [standard, hookContext])
  const { renderSlot: _rootRenderSlot, __renders: _rootRenders, ...shared } = standard
  const nodeProps: Omit<ChatViewSlotProps, 'renderSlot' | '__renders' | 'openFile'> & ChatNodeOwnerProps & PropsRenderFactories & { node: ChatConversationViewNode } & Pick<AssistantNodeInjected, 'fileMentions'> & {
    useTurnData: UseChatNodeTurnData
    useDisclosure: UseDisclosure
    useGroupAction: UseGroupAction
    usePresentation: UsePresentation
  } = { ...shared, ...owner, ...hooks, renderFactorySlot }
  switch (owner.node.kind) {
    // The durable user entry owns the message-source seat and action list; steering passes stubs.
    case 'user': {
      const userViewProps: React.ComponentProps<typeof UserMessageNodeView> = {
        ...nodeProps, node: owner.node, renderSlotChain: () => null, renderSlot: () => null,
      }
      return <UserMessageNodeView {...userViewProps} />
    }
    case 'steering': {
      const steeringViewProps: React.ComponentProps<typeof UserMessageNodeView> = {
        ...nodeProps, node: owner.node, renderSlotChain: () => null, renderSlot: () => null,
      }
      return <UserMessageNodeView {...steeringViewProps} />
    }
    case 'context':
      return <ContextMessageNodeView {...{ ...nodeProps, node: owner.node }} />
    case 'assistant-step':
      return <AssistantNodeView {...{ ...nodeProps, node: owner.node, renderSlot: () => null }} />
    case 'command':
      return <CommandNodeView {...{ ...nodeProps, node: owner.node, renderSlot: renderCommandSlot }} />
    case 'manual-compaction':
      return <ManualCompactionNodeView {...{ ...nodeProps, node: owner.node }} />
    case 'compaction':
      return <CompactionNodeView {...{
        ...nodeProps, node: owner.node,
        useCompactionPreview: (() => false) as React.ComponentProps<typeof CompactionNodeView>['useCompactionPreview'],
      }} />
    case 'model-retry':
      return <RetryNodeView {...{ ...nodeProps, node: owner.node }} />
    case 'turn-error':
      return <TurnErrorNodeView {...{ ...nodeProps, node: owner.node }} />
    case 'turn-max-tokens':
      return <TurnMaxTokensNodeView {...{ ...nodeProps, node: owner.node }} />
    case 'turn-process':
      return <TurnProcessNodeView {...{ ...nodeProps, node: owner.node }} />
    case 'system-prompt':
      return <SystemPromptNodeView {...{ ...nodeProps, node: owner.node }} />
    case 'turn-tail':
      return <TurnTailNodeView {...{
        ...nodeProps, node: owner.node, usePerformanceUsage, renderSlot: renderTurnTailSlot,
      }} />
    case 'unknown':
      return <UnknownNodeView {...{ ...nodeProps, node: owner.node }} />
    case 'tool-call': {
      const block = owner.node.data.root
      const toolName = 'kind' in block ? block.call?.name ?? '' : block.name
      const tool = { callId: block.callId, toolName, block, openFile: owner.openFile, inspectCall: owner.inspectCall }
      toolOwners.push(tool)
      return (
        <div
          data-testid={`tool-seat-${tool.callId}`}
          data-chat-anchor-key={`call:${tool.callId}`}
          data-chat-call-id={tool.callId}
        >
          {tool.toolName || '(unnamed)'}:{tool.callId}
        </div>
      )
    }
    default:
      return fallback ?? null
  }
}

function makeHarness(
  init: HarnessUpdate = {},
  sessionOverrides: Partial<SessionSnapshot> = {},
  chatSnapshot?: ChatSnapshot,
) {
  const {
    chat: initialChat, nodes, partial, runningCalls, turnTimings, turnEnds, turnUsages,
    ...sessionInit
  } = init
  const chatSlice: ChatSlice = {
    ...(nodes === undefined ? {} : { nodes }),
    ...(partial === undefined ? {} : { partial }),
    ...(runningCalls === undefined ? {} : { runningCalls }),
    ...(turnTimings === undefined ? {} : { turnTimings }),
    ...(turnEnds === undefined ? {} : { turnEnds }),
    ...(turnUsages === undefined ? {} : { turnUsages }),
  }
  const session = makeSessionSource({ ...sessionInit, ...sessionOverrides })
  const chatSource = makeChatSource(chatSlice, initialChat ?? chatSnapshot)
  const useChatNode = bindKeyedSnapshotSelector(
    key => chatSource.source.getSnapshot().nodes.source(key),
  )
  const useChatNodeProcess = bindKeyedSnapshotSelector(
    key => chatSource.source.getSnapshot().nodes.processSource(key),
  )
  let grouped: ConversationGroupedView<ProcessGroupData> | undefined
  const absentGroup = createSnapshotStore<GroupSnapshot<ProcessGroupData> | undefined>(undefined)
  const conversation = createSnapshotStore<ConversationSnapshot>({
    ...EMPTY_CONVERSATION_SNAPSHOT,
    views: {
      ...EMPTY_CONVERSATION_SNAPSHOT.views,
      grouped: (() => grouped) as ConversationViewSnapshotStore['grouped'],
    },
  })
  const useChatGroup = bindKeyedSnapshotSelector(
    key => grouped?.groupSource(key as GroupKey) ?? absentGroup,
  )
  const openFile = vi.fn<(path: string) => Promise<void>>().mockResolvedValue(undefined)
  const openSkill = vi.fn<(name: string) => void>()
  const loadOlder = vi.fn()
  const loadThrough = vi.fn<(seq: number) => Promise<void>>().mockResolvedValue(undefined)
  const openTrajectory = vi.fn<(callId: string) => void>()
  // Mutable outline holder: tests swap the value and drive a re-render via set().
  let outlineValue: unknown
  const openView = vi.fn<(view: string, focus: string) => void>()
  // In-memory scroll memory matching the apply.ts per-session map contract.
  let savedScroll: ReturnType<ChatViewSlotProps['chatScroll']['read']> = null
  const chatScroll: ChatViewSlotProps['chatScroll'] = {
    save: (position) => { savedScroll = position },
    read: () => savedScroll,
  }
  const forkAt = vi.fn()
  // Rows and the harness must observe the same chat-store instance.
  const chat = createChatStore().create()
  const transcriptView = createSnapshotStore<TranscriptViewMode>('compact')
  const collapseTiming = createSnapshotStore<CollapseTiming>('completion')
  const performanceUsage = createSnapshotStore<'compact' | 'detailed'>('detailed')
  const t = makeTranslate(zh, commonZh)
  const toolOwners: ToolOwner[] = []
  const usePerformanceUsage = bindSnapshotSelector(performanceUsage)
  let nodeSlotOverride: NodeRenderer | undefined
  let imageSlotOverride: ImageRenderer | undefined
  const renderNodeSlot: NodeRenderer = (key, owner, opts) => {
    if (nodeSlotOverride !== undefined) return nodeSlotOverride(key, owner, opts)
    return <HarnessChatNode standard={props} owner={owner} renderFactorySlot={harnessFactorySlot}
      hookContext={opts.hookContext} usePerformanceUsage={usePerformanceUsage}
      toolOwners={toolOwners} fallback={opts.fallback} />
  }
  const renderUserImagesSlot: PropsRenderSlots<'conversation.chat.user.images'>['renderSlot'] =
    (_key, owner: object) => imageSlotOverride?.(owner as MessageImagesOwnerProps) ?? null
  const useFactorySlot: React.ComponentProps<typeof UserContent>['useFactorySlot'] = () => () => null
  const useTextFactorySlot: React.ComponentProps<typeof UserTextEntry>['useFactorySlot'] = () => () => null
  function serveHarnessFactory(name: keyof SlotFactoryMap, inner: FactoryInputs): React.ReactNode {
    const { renderSlot: _flowSlot, __renders: _flowRenders, ...standardKit } = props
    if (name === 'conversation.chat.user.content' && 'content' in inner && 'loadImage' in inner) {
      return <UserContent {...standardKit} {...inner} useFactorySlot={useFactorySlot}
        renderSlot={renderUserImagesSlot} renderFactorySlot={harnessFactorySlot} t={t} />
    }
    if (name === 'conversation.user.text' && 'text' in inner && 'facts' in inner && 'interactive' in inner) {
      return <UserTextEntry {...standardKit} {...inner} useFactorySlot={useTextFactorySlot} renderFactorySlot={harnessFactorySlot} t={t} />
    }
    return null
  }
  const harnessFactorySlot: PropsRenderFactories['renderFactorySlot'] = serveHarnessFactory
  const renderFlowSlot: ChatFlowSlotProps['renderSlot'] = (key: string, owner: object, opts?: {
    fallback?: React.ReactNode
    hookContext?: unknown
  }) => {
    if (key === 'conversation.chat.node') {
      return renderNodeSlot(key, owner as RoutedChatNodeOwner, opts as Parameters<NodeRenderer>[2])
    }
    if (key === 'conversation.chat.user.images' || key === 'conversation.message.images') {
      return imageSlotOverride?.(owner as MessageImagesOwnerProps) ?? opts?.fallback ?? null
    }
    throw new Error(`Undeclared flow child: ${key}`)
  }
  const renderSlot: FlowRenderer = (key, owner, opts) => {
    // The aside layer is a separate Session slot; this fixture exercises the flow only.
    if ((key as string) === 'conversation.chat.aside') return null
    if (key !== 'conversation.chat.flow') throw new Error(`Undeclared ChatView child: ${key}`)
    if ('renderSlot' in owner || 'useStore' in owner || 'actions' in owner) {
      throw new Error('Flow owner data must not replace its rendering or store authority')
    }
    return <HarnessChatFlow standard={props} owner={owner} hookContext={opts.hookContext}
      renderSlot={renderFlowSlot} renderFactorySlot={harnessFactorySlot} />
  }
  // SessionProvider seat arrives with the session-scope child declaration;
  // ChatView never invokes it (pass-through stub).
  const SessionProviderStub: ChatViewSlotProps['SessionProvider'] = ({ children }) => <>{children}</>
  const props: ChatViewSlotProps & Pick<AssistantNodeInjected, 'fileMentions'> = {
    usePanelInfo: selector => selector({ activePanelId: null }),
    sessionId: SID,
    useSession: bindSnapshotSelector(session.source),
    useChat: bindSnapshotSelector(chatSource.source),
    useChatNode,
    useChatNodeBottom: bindKeyedSnapshotSelector(key => chatSource.source.getSnapshot().nodes.bottomSource(key)),
    useChatNodeProcess,
    useChatGroup,
    useConversation: bindSnapshotSelector(conversation),
    useTrajectory: (() => { throw new Error('unused') }),
    useSessions: emptySessions(),
    useSessionRetainInfo: () => undefined,
    useResource,
    ...themeHooks(),
    ...responsiveHooks(),
    ...allowAllAccess,
    useSessionStatus: bindSnapshotSelector(
      createSnapshotStore<SessionStatusSnapshot>(new Map()),
    ),
    useWorkspaces: emptyWorkspaces(),
    useWorkspaceAccess: () => true,
    useProjection: () => outlineValue,
    useInput: (() => { throw new Error('unused') }),
    inputActions: {
      captureInsertion: () => ({ start: 0, end: 0, draftRev: 0 }),
      persistDraft: () => {},
      insertText: () => false,
      setDraft: () => {},
      addAttachments: () => true,
      removeAttachment: () => {},
      pruneAttachments: () => {},
      submit: () => {},
    },
    useStore: bindSnapshotSelector(chat),
    actions: chat.actions,
    usePresentation: bindSnapshotSelector(derivePresentationPolicy(transcriptView, collapseTiming)),
    useInteractionIds: bindSnapshotSelector(createSnapshotStore<readonly string[]>([])),
    dispatchInteraction: () => null,
    // The fixture implements the concrete flow dispatch behind the generic slot signature.
    renderSlot: renderSlot as ChatViewSlotProps['renderSlot'],
    SessionProvider: SessionProviderStub,
    openTrajectory,
    viewRequest: null,
    openView,
    completeViewRequest: () => {},
    openFile,
    openSkill,
    openExternalLink: vi.fn(),
    loadOlder,
    loadThrough,
    loadImage: vi.fn(() => Promise.reject(new Error('not used'))),
    chatScroll,
    forkAt,
    // Harness-only: the assistant renderer's registered inject face reads it.
    fileMentions: () => undefined,
    resolveFilePath: vi.fn((path: string) => path),
    useContextMenu: contextMenuHook(),
    t,
  }
  const set = (next: HarnessUpdate): void => {
    const {
      chat: explicitChat, nodes, partial, runningCalls, turnTimings, turnEnds,
      ...sessionUpdate
    } = next
    if (explicitChat !== undefined) chatSource.replace(explicitChat)
    else if (nodes !== undefined || partial !== undefined || runningCalls !== undefined
      || turnTimings !== undefined || turnEnds !== undefined) {
      chatSource.set({
        ...(nodes === undefined ? {} : { nodes }),
        ...(partial === undefined ? {} : { partial }),
        ...(runningCalls === undefined ? {} : { runningCalls }),
        ...(turnTimings === undefined ? {} : { turnTimings }),
        ...(turnEnds === undefined ? {} : { turnEnds }),
      })
    }
    session.set(sessionUpdate)
  }
  return {
    set, setSession: session.set, setChat: chatSource.set, ChatView, props, chat,
    openFile, openSkill, loadOlder, loadThrough, openView,
    setOutline: (value: unknown) => { outlineValue = value },
    chatScroll, forkAt, toolOwners,
    setPerformanceUsage: (mode: 'compact' | 'detailed') => { performanceUsage.set(mode) },
    setGrouped: (value: ConversationGroupedView<ProcessGroupData> | undefined) => {
      grouped = value
      conversation.set({ ...conversation.getSnapshot() })
    },
    setTranscriptView: (mode: TranscriptViewMode) => { transcriptView.set(mode) },
    setCollapseTiming: (timing: CollapseTiming) => { collapseTiming.set(timing) },
    openTrajectory,
    setNodeRenderer: (renderer: NodeRenderer) => { nodeSlotOverride = renderer },
    setImageRenderer: (renderer: ImageRenderer) => { imageSlotOverride = renderer },
  }
}

function makeCompletionHarness(mode: TranscriptViewMode, timing: CollapseTiming = 'completion') {
  const nodes = [
    userInTurn(1, 'old question', 1), reasoningAssistant(2, 'old analysis', 1, 1),
    assistant(3, 'old answer', 1, 2),
    userInTurn(5, 'current question', 2), reasoningAssistant(6, 'current analysis', 2, 1),
  ]
  const builder = new ChatSnapshotBuilder()
  const groups = new ConversationGroupStore<ProcessGroupData>()
  const state = new ProcessState()
  const project = (closed: boolean, nextTurn = false) => installGroupedSnapshot(builder, state, groups, chatSnapshotFixture({
    nodes: [
      ...nodes,
      ...closed ? [assistant(7, 'current answer', 2, 2)] : [],
      ...nextTurn ? [userInTurn(9, 'next question', 3), reasoningAssistant(10, 'next analysis', 3, 1)] : [],
    ],
    turnTimings: new Map([[1, { startTime: 0 }], [2, { startTime: 5_000 }], ...nextTurn ? [[3, { startTime: 9_000 }] as const] : []]),
    turnEnds: new Map(closed ? [[1, 4], [2, 8]] : [[1, 4]]),
  }))
  const h = makeHarness({ chat: project(false) }, { running: true })
  h.setGrouped(groups)
  h.setTranscriptView(mode)
  h.setCollapseTiming(timing)
  return {
    ...h,
    complete: () => { h.set({ chat: project(true), running: false }) },
    startNext: () => { h.set({ chat: project(true, true), running: true, inbox: EMPTY_INBOX_DISPLAY }) },
    sendNext: () => { h.setSession({ inbox: testInboxView({ admitting: [{
      requestId: 'next-question' as never,
      placement: 'queued', time: 9_000, text: 'next question', attachments: [],
    }] }) }) },
  }
}

/** Simulate reader input (any device): a delivered position that deviates
 * from the observed-top ledger of programmatic writes. */
function readerScroll(element: HTMLElement, top: number): void {
  fireEvent.wheel(element)
  element.scrollTop = top
  fireEvent.scroll(element)
  fireEvent(element, new Event('scrollend'))
}

function turnProcessControl(container: HTMLElement): HTMLButtonElement | null {
  return container.querySelector<HTMLButtonElement>('[data-turn-process]')
}

function withSystemPrompt(
  snapshot: ChatSnapshot,
  builder = new ChatSnapshotBuilder(),
  text = '# System',
): ChatSnapshot {
  const turn = snapshot.timeline.turns.get(1)
  if (turn === undefined) throw new Error('fixture lacks Turn 1')
  const prompt: ChatNode<'system-prompt'> = {
    key: 'fixture:system-prompt:1',
    id: '1',
    target: 'chat',
    kind: 'system-prompt',
    anchorSeq: 1,
    location: { kind: 'turn', turn },
    visibility: 'visible',
    data: { text },
  }
  const next = builder.replace({
    nodes: [prompt, ...snapshot.nodes.values()],
    timeline: snapshot.timeline,
  })
  builder.publish()
  return next
}

function renderedFlowKinds(container: HTMLElement): Array<string | undefined> {
  return [...container.querySelectorAll<HTMLElement>('[data-chat-flow-kind]')]
    .map(row => row.dataset.chatFlowKind)
}

function installScrollMetrics(element: HTMLElement, initialHeight: number, clientHeight: number) {
  let scrollHeight = initialHeight
  let scrollTop = 0
  Object.defineProperty(element, 'scrollHeight', { configurable: true, get: () => scrollHeight })
  Object.defineProperty(element, 'clientHeight', { configurable: true, get: () => clientHeight })
  Object.defineProperty(element, 'scrollTop', {
    configurable: true,
    get: () => scrollTop,
    set: (value: number) => { scrollTop = Math.max(0, Math.min(value, scrollHeight - clientHeight)) },
  })
  return {
    setHeight: (value: number) => { scrollHeight = value },
    setLayout: (height: number, top: number) => {
      scrollHeight = height
      scrollTop = Math.max(0, Math.min(top, scrollHeight - clientHeight))
    },
  }
}

describe('Chat node rendering', () => {

  it('opens Markdown references to unmodified files with line navigation', () => {
    const h = makeHarness({
      nodes: [user(1, 'explain'), assistant(2, '[source](src/index.ts#L24-L30)', 1)],
      turnEnds: new Map([[1, 2]]),
    })
    const view = render(<h.ChatView {...h.props} />)
    fireEvent.click(view.getByRole('button', { name: 'source' }))
    expect(h.openFile).toHaveBeenCalledWith('src/index.ts', { line: 24 })
  })

  it('threads the injected file-mention vocabulary into the closing prose only', () => {
    const wrote = (seq: number, callId: string): ToolResultNode => ({
      ...toolResult(seq, callId, 'write'),
    })
    const h = makeHarness({
      nodes: [
        user(1, 'build it'),
        assistant(2, 'writing `report.html` now', 1),
        wrote(3, 'w'),
        assistant(4, 'Wrote `report.html`; `notes.md` untouched.', 1),
      ],
      turnEnds: new Map([[1, 4]]),
    })
    h.props.fileMentions = owner => ({
      resolve: (value) => {
        if (value !== 'report.html') return undefined
        return {
          open: () => { void h.openFile(`for-seq-${String(owner.seq)}/site/report.html`) },
          label: '打开 site/report.html',
          title: 'site/report.html',
        }
      },
    })
    const view = render(<h.ChatView {...h.props} />)
    // Exactly one live mention: the closing message links, the mid-turn
    // narration stays inert code, and the unknown file resolves to nothing.
    const mentions = view.container.querySelectorAll('code button')
    expect(mentions).toHaveLength(1)
    const mention = view.getByRole('button', { name: '打开 site/report.html' })
    expect(mention.getAttribute('title')).toBe('site/report.html')
    fireEvent.click(mention)
    // The vocabulary was built from the closing message's own owner currency.
    expect(h.openFile).toHaveBeenCalledWith('for-seq-4/site/report.html')
  })

  it('renders a quoted excerpt in sent text and offers copy and jump', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    const scrolled: string[] = []
    Object.defineProperty(Element.prototype, 'scrollIntoView', {
      configurable: true,
      value(this: Element) { scrolled.push(this.getAttribute('data-chat-node-key') ?? '') },
    })
    try {
      const h = makeHarness({
        nodes: [
          user(1, '原始问题'),
          user(2, '> [quoted](qilin-quote:fixture:user:1)\n> 原始问题'),
        ],
      })
      const view = render(<h.ChatView {...h.props} />)
      const quote = view.container.querySelector('[data-quote-preview]')!
      // The source marker line is contract, not excerpt: the reader sees the
      // quoted words and the surrounding message keeps its own text.
      expect(quote.querySelector('[data-quote-preview-text]')!.textContent).toBe('原始问题')
      expect(view.container.querySelectorAll('[data-quote-preview]')).toHaveLength(1)
      expect(view.container.textContent).not.toContain('qilin-quote:')
      await act(async () => {
        fireEvent.click(quote.querySelector('[data-quote-copy]')!)
      })
      expect(writeText).toHaveBeenCalledWith('原始问题')
      expect(quote.querySelector('[data-quote-copy]')!.getAttribute('aria-label')).toBe(zh['quote.copied'])
      fireEvent.click(quote.querySelector('[data-quote-jump]')!)
      expect(scrolled).toEqual(['fixture:user:1'])
      // A quote whose source is outside the loaded window has no row to reveal.
      const orphan = makeHarness({ nodes: [user(3, '> [quoted](qilin-quote:fixture:user:99)\n> 已卸载的原文')] })
      const orphanView = render(<orphan.ChatView {...orphan.props} />)
      fireEvent.click(orphanView.container.querySelector('[data-quote-jump]')!)
      expect(scrolled).toEqual(['fixture:user:1'])
    } finally {
      Reflect.deleteProperty(Element.prototype, 'scrollIntoView')
    }
  })

  it('formatRunDuration localizes units and floors partial seconds', () => {
    const t = makeTranslate(zh, commonZh)
    expect(formatRunDuration(0, t)).toBe('0秒')
    expect(formatRunDuration(-500, t)).toBe('0秒')
    expect(formatRunDuration(15_999, t)).toBe('15秒')
    expect(formatRunDuration(125_000, t)).toBe('2分5秒')
    expect(formatRunDuration(3_600_000, t)).toBe('1小时0分0秒')
    expect(formatRunDuration(3_903_000, t)).toBe('1小时5分3秒')
  })

})

describe('ChatView', () => {
  it('renders only referenced Nodes without deleting unreferenced Node data', () => {
    const snapshot = chatSnapshotFixture({ nodes: [user(1, 'included'), user(2, 'omitted')] })
    const h = makeHarness({}, {}, snapshot)
    const [included, omitted] = snapshot.order
    if (included === undefined || omitted === undefined) throw new Error('expected two Nodes')
    const groupStore = new ConversationGroupStore<ProcessGroupData>()
    groupStore.prepareAndInstall({
      entries: [{ kind: 'node', key: included as NodeKey }],
      groups: { kind: 'replace', snapshots: [] },
    }, id => snapshot.nodes.get(id))
    h.setGrouped(groupStore)

    const view = render(<h.ChatView {...h.props} />)
    expect(view.getByText('included')).toBeTruthy()
    expect(view.queryByText('omitted')).toBeNull()
    expect(snapshot.nodes.get(omitted)).toBeDefined()
  })

  it('keeps grouped Node instances mounted across presentation modes and group data updates', () => {
    const snapshot = chatSnapshotFixture({ nodes: [user(1, 'outside'), userInTurn(2, 'inside', 1)] })
    const h = makeHarness({}, {}, snapshot)
    const [outside, inside] = snapshot.order.map(key => ({ kind: 'node' as const, key: key as NodeKey }))
    if (outside === undefined || inside === undefined) throw new Error('expected two Nodes')
    const key = 'process' as GroupKey
    const groupStore = new ConversationGroupStore<ProcessGroupData>()
    const record = { key, data: { turn: 1, closed: false, summary: { counts: [], running: undefined, runningDetail: '' } }, members: [inside] }
    groupStore.prepareAndInstall({
      entries: [outside, { kind: 'group', key }],
      groups: { kind: 'replace', snapshots: [record] },
    }, id => snapshot.nodes.get(id))
    groupStore.publish()
    h.setGrouped(groupStore)
    h.setNodeRenderer((slot, owner) => {
      if (slot !== 'conversation.chat.node' || !('node' in owner)) return null
      const node = owner.node
      return <input aria-label={node.key} defaultValue={node.kind} />
    })
    const view = render(<h.ChatView {...h.props} />)
    const groupHeader = view.container.querySelector<HTMLButtonElement>('[data-chat-group-key] [data-process-activity]')!
    fireEvent.click(groupHeader)
    const input = view.getByRole('textbox', { name: inside.key }) as HTMLInputElement
    const parent = input.closest('[data-chat-group-key]')
    expect(parent).not.toBeNull()
    expect(parent?.tagName).toBe('DIV')
    fireEvent.change(input, { target: { value: 'retained local input' } })
    const observe = vi.spyOn(ResizeObserver.prototype, 'observe')
    for (const mode of ['standard', 'detailed', 'compact'] as const) {
      act(() => { h.setTranscriptView(mode) })
      expect(view.getByRole('textbox', { name: inside.key })).toBe(input)
      expect(input.value).toBe('retained local input')
      expect(input.closest('[data-chat-group-key]')).toBe(parent)
      expect(observe).not.toHaveBeenCalled()
    }
    fireEvent.click(groupHeader)
    expect(groupHeader.getAttribute('aria-expanded')).toBe('false')
    act(() => { h.setTranscriptView('detailed') })
    expect(view.getByRole('textbox', { name: inside.key })).toBe(input)
    act(() => { h.setTranscriptView('compact') })
    expect(view.queryByRole('textbox', { name: inside.key })).toBeNull()
    expect(groupHeader.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(groupHeader)
    expect(view.getByRole('textbox', { name: inside.key })).toBe(input)
    act(() => {
      groupStore.prepareAndInstall({ groups: { kind: 'apply', upserts: [{ ...record, data: { ...record.data, closed: true } }], removes: [] } }, id => snapshot.nodes.get(id))
      groupStore.publish()
    })
    expect(view.getByRole('textbox', { name: inside.key })).toBe(input)
    expect(view.getByRole('textbox', { name: outside.key }).closest('[data-chat-group-key]')).toBeNull()
    act(() => {
      groupStore.clear()
      groupStore.publish()
    })
    expect(view.queryByRole('textbox', { name: inside.key })).toBeNull()
    act(() => { h.setGrouped(groupStore) })
    expect(view.queryByRole('textbox', { name: outside.key })).toBeNull()
  })

  it('expands only the running Turn group when switching work-details modes', () => {
    const nodes = [
      userInTurn(1, 'old question', 1), reasoningAssistant(2, 'old analysis', 1, 1),
      assistant(3, 'old progress', 1, 2), steering(4, 'old direction', 1),
      reasoningAssistant(5, 'old follow-up analysis', 1, 3), assistant(6, 'old answer', 1, 4),
      userInTurn(8, 'current question', 2), reasoningAssistant(9, 'current analysis', 2, 1),
    ]
    const builder = new ChatSnapshotBuilder()
    const groups = new ConversationGroupStore<ProcessGroupData>()
    const state = new ProcessState()
    const project = (closed: boolean) => installGroupedSnapshot(builder, state, groups, chatSnapshotFixture({
      nodes: closed ? [...nodes, assistant(10, 'current answer', 2, 2)] : nodes,
      turnTimings: new Map([[1, { startTime: 0 }], [2, { startTime: 8_000 }]]),
      turnEnds: new Map(closed ? [[1, 7], [2, 11]] : [[1, 7]]),
    }))
    const h = makeHarness({ chat: project(false) }, { running: true })
    h.setGrouped(groups)
    const view = render(<h.ChatView {...h.props} />)
    // One group per Turn: the closed Turn 1 and the running Turn 2.
    const roots = [...view.container.querySelectorAll<HTMLElement>('[data-chat-group-key]')]
    const headers = roots.map(root => root.querySelector<HTMLButtonElement>('[data-process-activity]')!)
    const bodies = roots.map(root => root.querySelector<HTMLElement>('[data-step-process-body]')!)
    expect(roots).toHaveLength(2)
    expect(bodies.map(body => body.hasAttribute('hidden'))).toEqual([true, true])
    fireEvent.click(headers[0]!)

    for (const mode of ['standard', 'detailed', 'compact', 'detailed'] as const) {
      act(() => { h.setTranscriptView(mode) })
      // The reader-opened historical group stays open; the running Turn's body
      // follows the mode, and its header disappears only where the mode renders flat.
      expect(bodies.map(body => body.hasAttribute('hidden'))).toEqual([false, mode !== 'detailed'])
      expect(headers.map(header => header.closest('[hidden]') !== null)).toEqual([false, mode === 'detailed'])
      expect([...view.container.querySelectorAll('[data-chat-group-key]')]).toEqual(roots)
    }

    act(() => { h.set({ chat: project(true), running: false }) })
    const control = view.container.querySelector<HTMLButtonElement>('[data-turn-process="2"]')!
    expect(control.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(control)
    expect(roots[1]!.closest('[hidden]')).toBeNull()
    expect(headers[1]!.closest('[hidden]')).toBeNull()
    expect(bodies[1]!.hasAttribute('hidden')).toBe(true)
    expect(bodies[0]!.hasAttribute('hidden')).toBe(false)

    act(() => { h.setTranscriptView('verbose') })
    expect(roots.every(root => root.closest('[hidden]') === null)).toBe(true)
    expect(headers.every(header => header.closest('[hidden]') !== null)).toBe(true)
    expect(bodies.every(body => !body.hasAttribute('hidden'))).toBe(true)
    expect(control.disabled).toBe(true)
    expect(control.textContent).toContain(h.props.t('message.turnProcess.took') + formatRunDuration(3_000, h.props.t))
    fireEvent.click(control)
    expect(bodies.every(body => !body.hasAttribute('hidden'))).toBe(true)
    expect([...view.container.querySelectorAll<HTMLElement>('[data-chat-group-key]')]).toEqual(roots)
  })

  it.each(['compact', 'standard', 'detailed', 'verbose'] as const)(
    'defaults %s to completion-time historical presentation without motion', (mode) => {
      const h = makeCompletionHarness(mode)
      const view = render(<h.ChatView {...h.props} />)
      const roots = [...view.container.querySelectorAll<HTMLElement>('[data-chat-group-key]')]
      expect(roots).toHaveLength(2)
      expect(view.container.querySelector('[data-chat-motion]')).toBeNull()
      act(() => { h.complete() })
      expect([...view.container.querySelectorAll('[data-chat-group-key]')]).toEqual(roots)
      expect(roots.map(root => root.hasAttribute('hidden'))).toEqual([mode !== 'verbose', mode !== 'verbose'])
      expect(roots.map(root => root.querySelector('[data-step-process-body]')?.hasAttribute('hidden')))
        .toEqual([mode !== 'verbose', mode !== 'verbose'])
      const control = view.container.querySelector<HTMLButtonElement>('[data-turn-process="2"]')!
      expect(control.disabled).toBe(mode === 'verbose')
      if (mode !== 'verbose') expect(control.getAttribute('aria-expanded')).toBe('false')
      expect(view.getByText('current answer').closest('[hidden]')).toBeNull()
      expect(view.container.querySelector('[data-chat-motion]')).toBeNull()
    },
  )

  it.each(['compact', 'standard', 'detailed', 'verbose'] as const)(
    'keeps only the latest completed Turn expanded with next-input timing in %s', (mode) => {
      const h = makeCompletionHarness(mode, 'next-input')
      const view = render(<h.ChatView {...h.props} />)
      const roots = [...view.container.querySelectorAll<HTMLElement>('[data-chat-group-key]')]
      expect(roots).toHaveLength(2)
      expect(view.container.querySelector('[data-chat-flow][data-chat-motion]')).not.toBeNull()
      act(() => { h.complete() })
      expect([...view.container.querySelectorAll('[data-chat-group-key]')]).toEqual(roots)
      expect(roots[0]!.hasAttribute('hidden')).toBe(mode !== 'verbose')
      expect(roots[1]!.closest('[hidden]')).toBeNull()
      const grouped = mode === 'compact' || mode === 'standard'
      expect(roots[1]!.querySelector('[data-step-process-body]')?.hasAttribute('hidden')).toBe(grouped)
      expect(roots[1]!.querySelector('[data-process-activity]')?.closest('[hidden]') !== null).toBe(!grouped)
      const control = view.container.querySelector<HTMLButtonElement>('[data-turn-process="2"]')!
      expect(control.disabled).toBe(mode === 'verbose')
      if (mode !== 'verbose') expect(control.getAttribute('aria-expanded')).toBe('true')
      expect(view.getByText('current answer').closest('[hidden]')).toBeNull()
    },
  )

  it.each(['compact', 'standard', 'detailed', 'verbose'] as const)(
    'restores the previous Turn to %s history when an ordinary next message is sent', (mode) => {
      const h = makeCompletionHarness(mode, 'next-input')
      const view = render(<h.ChatView {...h.props} />)
      act(() => { h.complete() })
      const previous = view.container.querySelector<HTMLElement>('[data-chat-group-key][data-chat-turn="2"]')!
      const control = view.container.querySelector<HTMLButtonElement>('[data-turn-process="2"]')!
      expect(previous.closest('[hidden]')).toBeNull()
      act(() => { h.sendNext() })
      expect(view.getByText('next question').closest('[data-submission-echo]')).not.toBeNull()
      expect(previous.hasAttribute('hidden')).toBe(mode !== 'verbose')
      if (mode !== 'verbose') expect(control.getAttribute('aria-expanded')).toBe('false')
      act(() => { h.startNext() })
      expect(view.getAllByText('next question')).toHaveLength(1)
      expect(view.container.querySelector('[data-submission-echo]')).toBeNull()
      expect(view.container.querySelector('[data-chat-group-key][data-chat-turn="2"]')).toBe(previous)
      expect(previous.hasAttribute('hidden')).toBe(mode !== 'verbose')
      expect(previous.querySelector('[data-step-process-body]')?.hasAttribute('hidden')).toBe(mode !== 'verbose')
      expect(view.getByText('current answer').closest('[hidden]')).toBeNull()
    },
  )

  it.each(['compact', 'standard', 'detailed'] as const)(
    'retains manual open and closed choices when the latest %s Turn becomes history', (mode) => {
      const h = makeCompletionHarness(mode, 'next-input')
      const view = render(<h.ChatView {...h.props} />)
      act(() => { h.complete() })
      const root = view.container.querySelector<HTMLElement>('[data-chat-group-key][data-chat-turn="2"]')!
      const control = view.container.querySelector<HTMLButtonElement>('[data-turn-process="2"]')!
      expect(control.getAttribute('aria-expanded')).toBe('true')
      fireEvent.click(control)
      expect(control.getAttribute('aria-expanded')).toBe('false')
      expect(root.getAttribute('hidden')).toBe('until-found')
      act(() => { h.setSession({ running: false }) })
      expect(root.getAttribute('hidden')).toBe('until-found')
      fireEvent.click(control)
      expect(control.getAttribute('aria-expanded')).toBe('true')
      expect(root.closest('[hidden]')).toBeNull()
      act(() => { h.sendNext() })
      expect(control.getAttribute('aria-expanded')).toBe('true')
      expect(root.closest('[hidden]')).toBeNull()
      act(() => { h.startNext() })
      expect(view.container.querySelector('[data-chat-group-key][data-chat-turn="2"]')).toBe(root)
      expect(control.getAttribute('aria-expanded')).toBe('true')
      expect(root.closest('[hidden]')).toBeNull()
    },
  )

  it.each(['compact', 'standard', 'detailed', 'verbose'] as const)(
    'restores %s completion-time presentation immediately when timing changes', (mode) => {
      const h = makeCompletionHarness(mode, 'next-input')
      const view = render(<h.ChatView {...h.props} />)
      act(() => { h.complete() })
      const root = view.container.querySelector<HTMLElement>('[data-chat-group-key][data-chat-turn="2"]')!
      const control = view.container.querySelector<HTMLButtonElement>('[data-turn-process="2"]')!
      expect(root.closest('[hidden]')).toBeNull()
      act(() => { h.setCollapseTiming('completion') })
      expect(view.container.querySelector('[data-chat-motion]')).toBeNull()
      expect(view.container.querySelector('[data-chat-group-key][data-chat-turn="2"]')).toBe(root)
      expect(root.hasAttribute('hidden')).toBe(mode !== 'verbose')
      expect(root.querySelector('[data-step-process-body]')?.hasAttribute('hidden')).toBe(mode !== 'verbose')
      if (mode !== 'verbose') expect(control.getAttribute('aria-expanded')).toBe('false')
      expect(view.getByText('current answer').closest('[hidden]')).toBeNull()
    },
  )

  it.each([
    { initialHeight: 200, closed: true },
    { initialHeight: 600, closed: true },
    { initialHeight: 600, closed: false },
  ])('opens and follows a $initialHeight px process group with closed=$closed', ({ initialHeight, closed }) => {
    const observers = new Set<Observer>()
    class Observer implements ResizeObserver {
      readonly targets = new Set<Element>()
      constructor(readonly callback: ResizeObserverCallback) { observers.add(this) }
      observe(target: Element): void { this.targets.add(target) }
      unobserve(target: Element): void { this.targets.delete(target) }
      disconnect(): void { observers.delete(this) }
    }
    vi.stubGlobal('ResizeObserver', Observer)
    const snapshot = chatSnapshotFixture({ nodes: [user(1, 'inside')] })
    const h = makeHarness({}, {}, snapshot)
    const key = 'observed-process' as GroupKey
    const groups = new ConversationGroupStore<ProcessGroupData>()
    const group: GroupSnapshot<ProcessGroupData> = {
      key, members: [{ kind: 'node', key: snapshot.order[0] as NodeKey }],
      data: { turn: 1, closed, summary: { counts: [], running: undefined, runningDetail: '' } },
    }
    groups.prepareAndInstall({
      entries: [{ kind: 'group', key }],
      groups: { kind: 'replace', snapshots: [group] },
    }, key => snapshot.nodes.get(key))
    h.setGrouped(groups)
    const view = render(<h.ChatView {...h.props} />)
    const header = view.container.querySelector<HTMLButtonElement>('[data-process-activity]')!
    const body = view.container.querySelector<HTMLElement>('[data-step-process-body]')!
    let reads = 0
    let top = 0
    let height = initialHeight
    let animatedTop: number | null = null
    const scrollTo = vi.fn((options: ScrollToOptions) => {
      if (options.behavior === 'smooth') animatedTop = options.top ?? top
      else { animatedTop = null; top = options.top ?? top }
    })
    const finishScroll = (): void => {
      top = animatedTop ?? top
      animatedTop = null
      fireEvent.scroll(body)
      fireEvent(body, new Event('scrollend'))
    }
    Object.defineProperties(body, {
      scrollTop: { get: () => { reads++; return top }, set: (value: number) => { top = value } },
      clientHeight: { get: () => { reads++; return 200 } },
      scrollHeight: { get: () => { reads++; return height } },
      scrollTo: { value: scrollTo },
    })

    fireEvent.click(header)
    expect(reads).toBe(0)
    const observer = [...observers].find(observer => observer.targets.has(body))!
    expect(observer).toBeDefined()
    act(() => { observer.callback([], observer) })
    expect(top).toBe(closed ? 0 : initialHeight - 200)
    expect(body.hasAttribute('data-scroll-up')).toBe(!closed && initialHeight > 200)
    expect(body.hasAttribute('data-scroll-down')).toBe(closed && initialHeight > 200)

    height = 800
    act(() => { observer.callback([], observer) })
    finishScroll()
    expect(top).toBe(closed ? 0 : 600)

    top = 400
    fireEvent.scroll(body)
    expect(body.hasAttribute('data-scroll-up')).toBe(true)
    expect(body.hasAttribute('data-scroll-down')).toBe(true)
    height = 1_000
    act(() => { observer.callback([], observer) })
    expect(top).toBe(400)

    top = 800
    fireEvent.scroll(body)
    height = 1_200
    act(() => { observer.callback([], observer) })
    finishScroll()
    expect(top).toBe(1_000)
    expect(body.hasAttribute('data-scroll-down')).toBe(false)

    height = 1_400
    act(() => { observer.callback([], observer) })
    expect(animatedTop).toBe(1_200)
    const beforeNestedEnd = reads
    fireEvent(body.firstElementChild!, new Event('scrollend', { bubbles: true }))
    expect(reads).toBe(beforeNestedEnd)
    // Find/focus can reposition the body without firing its input handlers.
    top = 900
    animatedTop = null
    const requests = scrollTo.mock.calls.length
    finishScroll()
    expect(animatedTop).toBeNull()
    expect(scrollTo).toHaveBeenCalledTimes(requests)
    height = 1_600
    act(() => { observer.callback([], observer) })
    expect(top).toBe(900)
    expect(scrollTo).toHaveBeenCalledTimes(requests)
    const measured = reads
    fireEvent.click(header)
    expect(reads).toBe(measured)
    expect(observers.has(observer)).toBe(false)

    height = 1_400
    fireEvent.click(header)
    expect(reads).toBe(measured)
    const reopened = [...observers].find(observer => observer.targets.has(body))!
    act(() => { reopened.callback([], reopened) })
    expect(top).toBe(closed ? 0 : 1_200)
    expect(body.hasAttribute('data-scroll-down')).toBe(closed)

    top = 400
    fireEvent.scroll(body)
    act(() => {
      groups.prepareAndInstall({ groups: { kind: 'apply', removes: [], upserts: [{
        ...group, data: { ...group.data, closed: true },
      }] } }, key => snapshot.nodes.get(key))
      groups.publish()
    })
    expect(top).toBe(400)
    expect(observers.has(reopened)).toBe(true)
    height = 1_600
    act(() => { reopened.callback([], reopened) })
    expect(top).toBe(400)
    fireEvent.click(header)
    fireEvent.click(header)
    const historical = [...observers].find(observer => observer.targets.has(body))!
    act(() => { historical.callback([], historical) })
    expect(top).toBe(0)

    top = 300
    fireEvent.scroll(body)
    fireEvent.click(header)
    fireEvent(body, new Event('beforematch'))
    const found = [...observers].find(observer => observer.targets.has(body))!
    act(() => { found.callback([], found) })
    expect(top).toBe(300)
  })

  it('does not recalculate settled group titles when work-details mode changes', () => {
    const snapshot = chatSnapshotFixture({ nodes: Array.from({ length: 41 }, (_, index) => user(index + 1, `member ${index}`)) })
    const h = makeHarness({}, {}, snapshot)
    const groupStore = new ConversationGroupStore<ProcessGroupData>()
    const groups = snapshot.order.map((nodeKey, index): GroupSnapshot<ProcessGroupData> => ({
      key: `settled-${index}` as GroupKey,
      data: {
        turn: 1, closed: index < 40,
        summary: { counts: [], running: index < 40 ? undefined : 'commands', runningDetail: index < 40 ? '' : 'pwd' },
      },
      members: [{ kind: 'node', key: nodeKey as NodeKey }],
    }))
    groupStore.prepareAndInstall({
      entries: groups.map(group => ({ kind: 'group', key: group.key })),
      groups: { kind: 'replace', snapshots: groups },
    }, key => snapshot.nodes.get(key))
    h.setGrouped(groupStore)
    const translate = vi.fn(h.props.t)
    h.props.t = translate
    const view = render(<h.ChatView {...h.props} />)
    const allHeaders = [...view.container.querySelectorAll('[data-process-activity]')]
    const headers = allHeaders.slice(0, 40)
    expect(headers).toHaveLength(40)
    const titles = headers.map(header => header.textContent)

    for (const mode of ['standard', 'detailed', 'compact'] as const) {
      translate.mockClear()
      act(() => { h.setTranscriptView(mode) })
      expect(translate.mock.calls.filter(([key]) => key === 'message.stepProcess.thinking')).toHaveLength(0)
      expect([...view.container.querySelectorAll('[data-process-activity]')]).toEqual(allHeaders)
      expect(headers.map(header => header.textContent)).toEqual(titles)
      const liveLabel = h.props.t('message.stepProcess.commands')
      // The running title's shimmer copy is decorative; the label owns the text.
      const liveHeaderText = allHeaders[40]?.querySelector('[data-process-label]')?.textContent
      expect(liveHeaderText).toBe(mode === 'compact' ? liveLabel
        : `${liveLabel}${h.props.t('message.turnProcess.separator')}pwd`)
    }
    const running = groups[40]!
    act(() => {
      groupStore.prepareAndInstall({ groups: { kind: 'apply', removes: [], upserts: [{
        ...running, data: { ...running.data, closed: true },
      }] } }, key => snapshot.nodes.get(key))
      groupStore.publish()
    })
    translate.mockClear()
    act(() => { h.setTranscriptView('standard') })
    expect(translate.mock.calls.filter(([key]) => key.startsWith('message.stepProcess.'))).toHaveLength(0)
  })

  it.each([
    { counts: [], title: '正在分析请求' },
    { counts: [{ kind: 'read', count: 3 }, { kind: 'search', count: 1 }], title: '已读取文件并搜索代码，正在思考下一步' },
    {
      counts: [{ kind: 'read', count: 3 }, { kind: 'search', count: 2 }, { kind: 'write', count: 1 }, { kind: 'commands', count: 1 }],
      title: '已读取文件，已搜索代码，已写入文件等，正在思考下一步',
    },
  ] as const)('titles a running group without a live tool from its completed work: $title', ({ counts, title }) => {
    const snapshot = chatSnapshotFixture({ nodes: [user(1, 'inside')] })
    const h = makeHarness({}, {}, snapshot)
    const key = 'thinking-process' as GroupKey
    const groups = new ConversationGroupStore<ProcessGroupData>()
    groups.prepareAndInstall({
      entries: [{ kind: 'group', key }],
      groups: { kind: 'replace', snapshots: [{
        key, members: [{ kind: 'node', key: snapshot.order[0] as NodeKey }],
        data: { turn: 1, closed: false, summary: { counts, running: undefined, runningDetail: 'weighing results' } },
      }] },
    }, key => snapshot.nodes.get(key))
    h.setGrouped(groups)
    h.setTranscriptView('compact')
    const view = render(<h.ChatView {...h.props} />)
    const header = view.container.querySelector<HTMLButtonElement>('[data-process-activity]')!
    // The shimmer copy is decorative; the label owns the text.
    const label = () => header.querySelector('[data-process-label]')!.textContent
    expect(header.getAttribute('data-process-activity')).toBe('thinking')
    expect(label()).toBe(title)
    act(() => { h.setTranscriptView('standard') })
    expect(label()).toBe(`${title}${h.props.t('message.turnProcess.separator')}weighing results`)
  })

  it('holds the completed-work thinking title for its minimum time when a tool starts', () => {
    vi.useFakeTimers()
    try {
      const snapshot = chatSnapshotFixture({ nodes: [user(1, 'inside')] })
      const h = makeHarness({}, {}, snapshot)
      const key = 'thinking-then-tool' as GroupKey
      const groups = new ConversationGroupStore<ProcessGroupData>()
      const install = (summary: ProcessGroupData['summary']): void => {
        groups.prepareAndInstall({
          entries: [{ kind: 'group', key }],
          groups: { kind: 'replace', snapshots: [{
            key, members: [{ kind: 'node', key: snapshot.order[0] as NodeKey }], data: { turn: 1, closed: false, summary },
          }] },
        }, key => snapshot.nodes.get(key))
        groups.publish()
      }
      install({ counts: [{ kind: 'read', count: 1 }], running: undefined, runningDetail: '' })
      h.setGrouped(groups)
      h.setTranscriptView('compact')
      const view = render(<h.ChatView {...h.props} />)
      const header = view.container.querySelector<HTMLButtonElement>('[data-process-activity]')!
      // The shimmer copy is decorative; the label owns the text.
      const label = () => header.querySelector('[data-process-label]')!.textContent
      expect(label()).toBe('已读取文件，正在思考下一步')
      act(() => { install({ counts: [{ kind: 'read', count: 1 }, { kind: 'commands', count: 1 }], running: 'commands', runningDetail: 'pwd' }) })
      expect(label()).toBe('已读取文件，正在思考下一步')
      act(() => { vi.advanceTimersByTime(150) })
      expect(label()).toBe('正在运行命令')
    } finally {
      vi.useRealTimers()
    }
  })

  it('passes independently keyed group parts to business Node renderers', () => {
    const snapshot = chatSnapshotFixture({ nodes: [assistant(1, 'answer')] })
    const h = makeHarness({}, {}, snapshot)
    const nodeKey = snapshot.order.find(key => snapshot.nodes.get(key)?.kind === 'assistant-step') as NodeKey
    const key = 'parts' as GroupKey
    const groupStore = new ConversationGroupStore<ProcessGroupData>()
    groupStore.prepareAndInstall({
      entries: [{ kind: 'group', key }, { kind: 'node', key: nodeKey, groupPart: 'response' }],
      groups: { kind: 'replace', snapshots: [{ key, data: { turn: 1, closed: false, summary: { counts: [], running: undefined, runningDetail: '' } }, members: [{ kind: 'node', key: nodeKey, groupPart: 'reasoning' }] }] },
    }, id => snapshot.nodes.get(id))
    h.setGrouped(groupStore)
    h.setNodeRenderer((slot, owner) => {
      if (slot !== 'conversation.chat.node' || !('node' in owner)) return null
      return <span>{owner.groupPart}</span>
    })
    const view = render(<h.ChatView {...h.props} />)
    expect(view.getByText('reasoning').closest('[data-chat-group-key]')).not.toBeNull()
    expect(view.getByText('response').closest('[data-chat-group-key]')).toBeNull()
    const anchors = [...view.container.querySelectorAll('[data-chat-group-part]')]
      .map(element => element.getAttribute('data-chat-flow-key'))
    expect(new Set(anchors).size).toBe(2)
    expect([...view.container.querySelectorAll('[data-chat-group-part]')]
      .map(element => element.getAttribute('data-chat-node-key'))).toEqual([nodeKey, nodeKey])
  })

  it('rebinds grouped members when registry rebuilding replaces the Node store', () => {
    const snapshot = chatSnapshotFixture({ nodes: [user(1, 'before rebuild')] })
    const h = makeHarness({}, {}, snapshot)
    const key = 'retained-group' as GroupKey
    const members = snapshot.order.map(id => ({ kind: 'node' as const, key: id as NodeKey }))
    const groups = new ConversationGroupStore<ProcessGroupData>()
    groups.prepareAndInstall({
      entries: [{ kind: 'group', key }],
      groups: { kind: 'replace', snapshots: [{ key, data: { turn: 1, closed: false, summary: { counts: [], running: undefined, runningDetail: '' } }, members }] },
    }, id => snapshot.nodes.get(id))
    groups.publish()
    h.setGrouped(groups)
    const view = render(<h.ChatView {...h.props} />)
    const original = view.getByText('before rebuild').closest('[data-chat-anchor-key]')
    const builder = new ChatSnapshotBuilder()
    const replacement = builder.replace({ nodes: snapshot.nodes.values(), timeline: snapshot.timeline })
    act(() => { h.set({ chat: replacement }) })
    const current = replacement.nodes.get(members[0]!.key) as ChatNode<'user'>
    act(() => {
      builder.apply({
        upserts: [{ ...current, data: { ...current.data, content: [{ type: 'text', text: 'after rebuild' }] } }],
        timeline: snapshot.timeline,
      })
      builder.publish()
    })
    expect(view.queryByText('before rebuild')).toBeNull()
    expect(view.getByText('after rebuild').closest('[data-chat-anchor-key]')).toBe(original)
    expect(groups.groupSource(key).getSnapshot()?.members).toBe(members)
  })

  it('leaves the turn rail unrendered when an unrelated Chat update commits', () => {
    const snapshot = chatSnapshotFixture({
      nodes: [
        userInTurn(1, 'first prompt', 1),
        assistant(2, 'first response', 1),
        userInTurn(4, 'second prompt', 2),
        assistant(5, 'second response', 2),
      ],
      turnEnds: new Map([[1, 3], [2, 6]]),
    })
    const h = makeHarness({}, {}, snapshot)
    // The rail asks for its own accessible name once per render, so counting
    // that key counts renders without reaching into the component.
    let railRenders = 0
    const translate = h.props.t
    const counting = ((key: string, vars?: Record<string, unknown>) => {
      if (key === 'chat.turnNavigation.label') railRenders += 1
      return (translate as (k: string, v?: Record<string, unknown>) => string)(key, vars)
    }) as ChatViewSlotProps['t']
    render(<h.ChatView {...h.props} t={counting} />)
    const afterMount = railRenders
    expect(afterMount).toBeGreaterThan(0)

    act(() => { h.setTranscriptView('compact') })

    expect(railRenders).toBe(afterMount)
  })

  it('projects loaded turns into prompt and response navigation previews', async () => {
    const snapshot = chatSnapshotFixture({
      nodes: [
        userInTurn(1, 'first prompt', 1),
        assistant(2, 'first response', 1),
        userInTurn(4, 'second prompt', 2),
        assistant(5, 'second response', 2),
      ],
      turnEnds: new Map([[1, 3], [2, 6]]),
    })
    expect(snapshot.navigation.items()).toEqual([
      { turn: 1, anchorKey: 'fixture:user:1', prompt: 'first prompt', response: 'first response' },
      { turn: 2, anchorKey: 'fixture:user:4', prompt: 'second prompt', response: 'second response' },
    ])
    const h = makeHarness({}, {}, snapshot)
    const view = render(<h.ChatView {...h.props} />)
    const navigation = view.getByRole('navigation', { name: '轮次导航' })
    const first = await view.findByRole('button', { name: '跳转到第 1 轮' })
    expect(within(navigation).getAllByRole('button').map(mark => mark.getAttribute('aria-label'))).toEqual([
      '跳转到第 1 轮', '跳转到第 2 轮',
    ])
    const second = view.getByRole('button', { name: '跳转到第 2 轮' })
    expect(second.getAttribute('aria-current')).toBe('true')
    fireEvent.focus(first)
    const preview = view.getByRole('tooltip')
    expect(preview.textContent).toContain('first prompt')
    expect(preview.textContent).toContain('first response')
  })

  it('returns focus to the transcript only when the focused rail becomes hidden', async () => {
    const h = makeHarness({ nodes: [userInTurn(1, 'first prompt', 1), userInTurn(2, 'second prompt', 2)] })
    const view = render(<h.ChatView {...h.props} />)
    const rail = view.getByRole('navigation')
    const mark = await view.findByRole('button', { name: '跳转到第 1 轮' })
    act(() => { mark.focus(); mark.blur() })
    expect(document.activeElement).toBe(document.body)

    act(() => {
      mark.focus()
      rail.style.display = 'none'
      mark.blur()
    })
    expect(document.activeElement?.contains(view.getByText('second prompt'))).toBe(true)
    expect(document.activeElement).not.toBe(document.body)
  })

  it('jumps to a turn anchor and reflows stable marks after an older page arrives', async () => {
    const later = [
      userInTurn(4, 'second prompt', 2), assistant(5, 'second response', 2),
      userInTurn(7, 'third prompt', 3), assistant(8, 'third response', 3),
    ]
    const h = makeHarness({ nodes: later }, { hasMore: true })
    const view = render(<h.ChatView {...h.props} />)
    const second = await view.findByRole('button', { name: '跳转到第 2 轮' })

    const scroller = view.container.querySelector('[data-chat-flow]')!.parentElement as HTMLDivElement
    const metrics = installScrollMetrics(scroller, 1_000, 300)
    metrics.setLayout(1_000, 700)
    vi.spyOn(scroller, 'getBoundingClientRect').mockReturnValue({ top: 0, bottom: 300 } as DOMRect)
    const secondRow = view.container.querySelector('[data-chat-flow-key="fixture:user:4"]') as HTMLElement
    vi.spyOn(secondRow, 'getBoundingClientRect').mockReturnValue({ top: -500, bottom: -440 } as DOMRect)
    fireEvent.click(second)
    expect(scroller.scrollTop).toBe(176)
    expect(second.getAttribute('aria-current')).toBe('true')

    act(() => {
      h.setChat({
        nodes: [userInTurn(1, 'first prompt', 1), assistant(2, 'first response', 1), ...later],
        turnTimings: new Map([[1, { startTime: 1_000 }], [2, { startTime: 4_000 }], [3, { startTime: 7_000 }]]),
      })
    })
    const movedSecond = view.getByRole('button', { name: '跳转到第 2 轮' })
    expect(movedSecond).toBe(second)
    expect(within(view.getByRole('navigation')).getAllByRole('button').map(mark => mark.getAttribute('aria-label'))).toEqual([
      '跳转到第 1 轮', '跳转到第 2 轮', '跳转到第 3 轮',
    ])
  })

  it('extends the rail with unloaded outline turns, pages on click, and falls back when nothing lands', async () => {
    const later = [userInTurn(8, 'third prompt', 3), assistant(9, 'third response', 3)]
    const h = makeHarness({ nodes: later }, { hasMore: true })
    h.setOutline([
      { turn: 1, seq: 0, prompt: 'first prompt from outline', response: 'first answer from outline' },
      { turn: 2, seq: 4, prompt: 'second prompt from outline', response: '' },
      { turn: 3, seq: 8, prompt: 'third prompt', response: 'third response' },
    ])
    const view = render(<h.ChatView {...h.props} />)
    const first = await view.findByRole('button', { name: '加载并跳转到第 1 轮' })
    view.getByRole('button', { name: '加载并跳转到第 2 轮' })
    const third = view.getByRole('button', { name: '跳转到第 3 轮' })
    expect(third.getAttribute('aria-current')).toBe('true')
    fireEvent.focus(first)
    // An unloaded turn previews both sides from the outline.
    expect(view.getByRole('tooltip').textContent).toContain('first prompt from outline')
    expect(view.getByRole('tooltip').textContent).toContain('first answer from outline')

    fireEvent.click(first)
    expect(h.loadThrough).toHaveBeenCalledWith(0)
    expect(first.getAttribute('aria-busy')).toBe('true')

    // The fake loader never delivers rows: settlement repages once for the
    // unmoved head, then lands on the nearest rendered turn and un-busies.
    await waitFor(() => { expect(first.getAttribute('aria-busy')).toBeNull() })
    expect(h.loadThrough.mock.calls).toEqual([[0], [0]])
    expect(view.getByRole('button', { name: '跳转到第 3 轮' }).getAttribute('aria-current')).toBe('true')
  })

  it('a jump from the pinned tail releases bottom ownership so the follow snap cannot cancel it', async () => {
    const later = [userInTurn(8, 'third prompt', 3), assistant(9, 'third response', 3)]
    const h = makeHarness({ nodes: later }, { hasMore: true })
    h.setOutline([
      { turn: 1, seq: 0, prompt: 'first prompt', response: '' },
      { turn: 3, seq: 8, prompt: 'third prompt', response: '' },
    ])
    let releaseJump: (() => void) | undefined
    h.loadThrough.mockImplementation(() => new Promise<void>((resolve) => { releaseJump = resolve }))
    const view = render(<h.ChatView {...h.props} />)
    // Pinned to the tail on open: the back-to-bottom control is absent.
    expect(view.queryByRole('button', { name: '回到底部' })).toBeNull()

    const first = await view.findByRole('button', { name: '加载并跳转到第 1 轮' })
    fireEvent.click(first)
    // The click itself leaves the tail...
    expect(view.getByRole('button', { name: '回到底部' })).toBeTruthy()
    // ...so a non-reader scroll delivery at the floor (the first prepend's
    // compensation fires one) no longer snaps to the tail and cancel the jump.
    const scroller = view.container.querySelector('[data-chat-flow]')!.parentElement as HTMLElement
    fireEvent.scroll(scroller)
    expect(first.getAttribute('aria-busy')).toBe('true')
    await act(async () => { releaseJump?.() })
  })

  it('holds a jump issued while a plain pull owns the pager and resumes it when the pull settles', async () => {
    const later = [userInTurn(8, 'third prompt', 3), assistant(9, 'third response', 3)]
    const h = makeHarness({ nodes: later }, { hasMore: true, loadingOlder: true })
    h.setOutline([
      { turn: 1, seq: 0, prompt: 'first prompt', response: '' },
      { turn: 3, seq: 8, prompt: 'third prompt', response: '' },
    ])
    const view = render(<h.ChatView {...h.props} />)
    const first = await view.findByRole('button', { name: '加载并跳转到第 1 轮' })
    fireEvent.click(first)
    // The session-side guard refuses the busy-pager jump instantly, yet the
    // mark stays busy instead of degrading to the nearest loaded turn.
    await act(async () => {})
    expect(h.loadThrough.mock.calls).toEqual([[0]])
    expect(first.getAttribute('aria-busy')).toBe('true')

    // The plain pull settles: the flip re-settles the jump, which repages.
    act(() => { h.setSession({ loadingOlder: false }) })
    await waitFor(() => { expect(first.getAttribute('aria-busy')).toBeNull() })
    expect(h.loadThrough.mock.calls).toEqual([[0], [0]])
  })

  it('scrolls the fixed-pitch rail inside its frame with gradient fades at the scrollable ends', async () => {
    const h = makeHarness(
      { nodes: [userInTurn(8, 'latest prompt', 60), assistant(9, 'latest response', 60)] },
      { hasMore: true },
    )
    h.setOutline(Array.from({ length: 60 }, (_, index) => ({
      turn: index + 1,
      seq: index * 4,
      prompt: `p${String(index + 1)}`,
      response: '',
    })))
    const view = render(<h.ChatView {...h.props} />)
    const nav = view.getByRole('navigation', { name: '轮次导航' })
    const scroller = nav.querySelector('[class*="scroller"]') as HTMLElement
    const latest = await within(nav).findByRole('button', { name: '跳转到第 60 轮' })
    expect(scroller.scrollTop).toBe(302)
    expect(within(nav).getAllByRole('button').length).toBeLessThan(60)
    expect(latest.getAttribute('aria-current')).toBe('true')
    scroller.scrollTop = 0
    fireEvent.scroll(scroller)
    expect(scroller.className).toContain('fadeBottom')
    expect(scroller.className).not.toContain('fadeTop')

    scroller.scrollTop = 150
    fireEvent.scroll(scroller)
    expect(scroller.className).toContain('fadeTop')
    expect(scroller.className).toContain('fadeBottom')
    fireEvent.pointerMove(within(nav).getByRole('button', { name: '加载并跳转到第 25 轮' }))
    expect(view.getByRole('tooltip').textContent).toContain('p25')
  })

  it('lands a jump on its turn once the paged rows commit', async () => {
    const later = [userInTurn(8, 'third prompt', 3), assistant(9, 'third response', 3)]
    const h = makeHarness({ nodes: later }, { hasMore: true })
    h.setOutline([
      { turn: 1, seq: 0, prompt: 'first prompt', response: '' },
      { turn: 3, seq: 8, prompt: 'third prompt', response: '' },
    ])
    let releaseJump: (() => void) | undefined
    h.loadThrough.mockImplementation(() => new Promise<void>((resolve) => { releaseJump = resolve }))
    const view = render(<h.ChatView {...h.props} />)
    const scroller = view.container.querySelector('[data-chat-flow]')!.parentElement as HTMLDivElement
    installScrollMetrics(scroller, 1_000, 300)
    scroller.scrollTop = 700
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.dataset.chatAnchorKey === 'fixture:user:0') {
        const top = 100 - scroller.scrollTop
        return { top, bottom: top + 40 } as DOMRect
      }
      return { top: 0, bottom: 300 } as DOMRect
    })

    fireEvent.click(await view.findByRole('button', { name: '加载并跳转到第 1 轮' }))
    expect(h.loadThrough).toHaveBeenCalledWith(0)

    // The paged window commits: turn 1's rows and rail item enter the snapshot.
    act(() => {
      h.setChat({
        nodes: [userInTurn(0, 'first prompt', 1), assistant(1, 'first response', 1), ...later],
        turnTimings: new Map([[1, { startTime: 1_000 }], [3, { startTime: 8_000 }]]),
      })
    })
    const first = view.getByRole('button', { name: '跳转到第 1 轮' })
    expect(first.getAttribute('aria-current')).toBe('true')
    expect(scroller.scrollTop).toBe(76)
    // The mark stays busy until the jump settles: the loader's completion
    // runs the final landing correction after the load-earlier button leaves.
    expect(first.getAttribute('aria-busy')).toBe('true')
    await act(async () => { releaseJump?.() })
    await waitFor(() => { expect(first.getAttribute('aria-busy')).toBeNull() })
    expect(first.getAttribute('aria-current')).toBe('true')
    expect(scroller.scrollTop).toBe(76)
  })

  it('hands a windowless tool result to the Tool seat with an empty tool name', () => {
    const h = makeHarness({
      nodes: [{ ...toolResult(3, 'w1'), call: null }],
    })
    const view = render(<h.ChatView {...h.props} />)
    expect(view.getByTestId('tool-seat-w1')).toBeTruthy()
    expect(h.toolOwners[0]).toMatchObject({ callId: 'w1', toolName: '' })
  })

  it('prepend keeps the reader\'s latest pending-request scroll position anchored', () => {
    const h = makeHarness(
      { nodes: [user(9, 'first visible'), user(10, 'next visible')] },
      { hasMore: true },
    )
    const view = render(<h.ChatView {...h.props} />)
    const scroller = view.container.querySelector('[data-chat-flow]')!.parentElement as HTMLDivElement
    const first = view.container.querySelector('[data-chat-flow-key="fixture:user:9"]') as HTMLDivElement
    const next = view.container.querySelector('[data-chat-flow-key="fixture:user:10"]') as HTMLDivElement
    let firstTop = 100
    let nextTop = 300
    vi.spyOn(scroller, 'getBoundingClientRect').mockImplementation(
      () => ({ top: 0, bottom: 200 } as DOMRect),
    )
    vi.spyOn(first, 'getBoundingClientRect').mockImplementation(
      () => ({ top: firstTop, bottom: firstTop + 40 } as DOMRect),
    )
    vi.spyOn(next, 'getBoundingClientRect').mockImplementation(
      () => ({ top: nextTop, bottom: nextTop + 40 } as DOMRect),
    )
    Object.defineProperty(scroller, 'scrollHeight', { value: 800, writable: true })
    Object.defineProperty(scroller, 'clientHeight', { value: 200, writable: true })
    readerScroll(scroller, 50)
    fireEvent.click(view.getByText('加载更早'))
    act(() => { h.set({ loadingOlder: true }) })
    // The reader moves after the request starts; this, not the click-time
    // row, is the intent the arriving page must preserve.
    firstTop = -200
    nextTop = 60
    readerScroll(scroller, 90)
    Object.defineProperty(scroller, 'scrollHeight', { value: 1300, writable: true })
    nextTop = 560
    act(() => {
      h.set({ nodes: [assistant(2, 'older'), user(9, 'first visible'), user(10, 'next visible')], loadingOlder: false })
    })
    expect(scroller.scrollTop).toBe(590) // latest 90 + the anchored row's 500px prepend shift
  })

  it('bounds no-anchor hit testing before using the mounted-row fallback', () => {
    const originalHitTest = Object.getOwnPropertyDescriptor(document, 'elementsFromPoint')
    const hitTest = vi.fn((): Element[] => [])
    Object.defineProperty(document, 'elementsFromPoint', {
      configurable: true,
      value: hitTest,
    })
    try {
      const h = makeHarness({ nodes: [user(1, 'visible row')] })
      const view = render(<h.ChatView {...h.props} />)
      const scroller = view.container.querySelector('[class*="scroll"]') as HTMLDivElement
      const anchor = view.container.querySelector('[data-chat-anchor-key="fixture:user:1"]') as HTMLElement
      installScrollMetrics(scroller, 4_000, 2_000)
      vi.spyOn(scroller, 'getBoundingClientRect').mockReturnValue({
        top: 0, bottom: 2_000, left: 0, right: 1_000,
      } as DOMRect)
      vi.spyOn(anchor, 'getBoundingClientRect').mockReturnValue({
        top: 100, bottom: 140, left: 0, right: 1_000,
      } as DOMRect)

      readerScroll(scroller, 100)

      expect(hitTest).toHaveBeenCalledTimes(1)
      expect(h.chatScroll.read()?.anchorKey).toBe('fixture:user:1')
    } finally {
      if (originalHitTest !== undefined) {
        Object.defineProperty(document, 'elementsFromPoint', originalHitTest)
      } else {
        Reflect.deleteProperty(document, 'elementsFromPoint')
      }
    }
  })

  it('anchors the first transcript row for paging regardless of the viewport reading line', () => {
    const originalHitTest = Object.getOwnPropertyDescriptor(document, 'elementsFromPoint')
    const nodes = Array.from({ length: 16 }, (_, index) => user(20 + index, `row ${String(index)}`))
    const h = makeHarness(
      { nodes },
      { hasMore: true },
    )
    const view = render(<h.ChatView {...h.props} />)
    const scroller = view.container.querySelector('[data-chat-flow]')!.parentElement as HTMLDivElement
    const rows = [...view.container.querySelectorAll<HTMLElement>('[data-chat-flow-key]')]
    let prepended = false
    let rowRectCalls = 0
    vi.spyOn(scroller, 'getBoundingClientRect').mockImplementation(
      () => ({ top: 0, bottom: 200 } as DOMRect),
    )
    rows.forEach((row, index) => {
      vi.spyOn(row, 'getBoundingClientRect').mockImplementation(() => {
        rowRectCalls += 1
        const shift = prepended ? (index === 8 ? 400 : 500) : 0
        const top = 20 + (index - 8) * 60 + shift
        return { top, bottom: top + 40 } as DOMRect
      })
    })
    Object.defineProperty(scroller, 'scrollHeight', { value: 800, writable: true })
    Object.defineProperty(scroller, 'clientHeight', { value: 200, writable: true })
    readerScroll(scroller, 50)

    const hitTest = vi.fn((_x: number, _y: number): Element[] => [])
    Object.defineProperty(document, 'elementsFromPoint', {
      configurable: true,
      value: hitTest,
    })
    try {
      rowRectCalls = 0
      fireEvent.click(view.getByText('加载更早'))
      expect(hitTest).not.toHaveBeenCalled()
      expect(rowRectCalls).toBe(1)

      Object.defineProperty(scroller, 'scrollHeight', { value: 1_300, writable: true })
      prepended = true
      act(() => {
        h.setChat({ nodes: [assistant(2, 'older'), ...nodes] })
      })
      expect(scroller.scrollTop).toBe(550)
      expect(h.chatScroll.read()?.anchorKey).toBe('fixture:user:20')
    } finally {
      if (originalHitTest !== undefined) {
        Object.defineProperty(document, 'elementsFromPoint', originalHitTest)
      } else {
        Reflect.deleteProperty(document, 'elementsFromPoint')
      }
    }
  })

  it('renders the fixture main line as independently keyed business nodes', () => {
    const h = makeHarness({
      nodes: [user(1, 'do the thing'), assistant(2, 'running tools'), toolResult(3, 'a'), toolResult(4, 'b')],
    })
    const view = render(<h.ChatView {...h.props} />)
    expect(view.getByText('do the thing')).toBeTruthy()
    expect(view.getByText('running tools')).toBeTruthy()
    expect(view.getByTestId('tool-seat-a').textContent).toBe('bash:a')
    expect(view.getByTestId('tool-seat-b').textContent).toBe('bash:b')
    expect([...view.container.querySelectorAll('[data-chat-flow-key]')].map(row => ({
      key: row.getAttribute('data-chat-flow-key'),
      kind: row.getAttribute('data-chat-flow-kind'),
    }))).toEqual([
      { key: 'fixture:user:1', kind: 'user' },
      { key: 'fixture:turn-process:1', kind: 'turn-process' },
      { key: 'fixture:assistant:2', kind: 'assistant-step' },
      { key: 'fixture:tool:a', kind: 'tool-call' },
      { key: 'fixture:tool:b', kind: 'tool-call' },
    ])
    expect([...view.container.querySelectorAll('[data-chat-call-id]')].map(row => row.getAttribute('data-chat-call-id')))
      .toEqual(['a', 'b'])
    expect([...view.container.querySelectorAll('[data-chat-anchor-key]')].map(row => row.getAttribute('data-chat-anchor-key')))
      .toEqual([
        'fixture:user:1', 'fixture:turn-process:1', 'fixture:assistant:2',
        'fixture:tool:a', 'call:a', 'fixture:tool:b', 'call:b',
      ])
  })

  it('renders Host-pending steering at the flow tail and hands off to the durable node', () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    })
    const pending = {
      id: 'steer-occurrence' as never,
      role: 'user' as const,
      source: { kind: 'user' as const },
      content: [{ type: 'text' as const, text: 'interrupt now' }],
      preview: 'interrupt now',
      text: 'interrupt now',
    }
    const queued = {
      id: 'queued-occurrence' as never,
      role: 'user' as const,
      source: { kind: 'user' as const },
      content: [{ type: 'text' as const, text: 'later' }],
      preview: 'later',
      text: 'later',
    }
    const h = makeHarness(
      { nodes: [assistant(1, 'working')] },
      { inbox: testInboxView({ queue: [queued], steering: [pending] }), running: true },
    )
    const view = render(<h.ChatView {...h.props} />)

    expect(view.getByText('interrupt now').closest('[data-pending-steering]')).not.toBeNull()
    expect(view.queryByText('later')).toBeNull()
    const pendingBubble = view.getByText('interrupt now').closest('[data-pending-steering]')
    expect(pendingBubble).not.toBeNull()
    fireEvent.click(within(pendingBubble as HTMLElement).getByRole('button', { name: '复制' }))
    expect(writeText).toHaveBeenCalledWith('interrupt now')
    expect(within(pendingBubble as HTMLElement).queryByRole('button', { name: '在新对话中分支' })).toBeNull()
    act(() => {
      h.setSession({ inbox: testInboxView({ queue: [queued] }) })
      h.setChat({
        nodes: [
          assistant(1, 'working'),
          {
            kind: 'steering', messageId: pending.id,
            seq: 2, time: 2_000,
            content: [{ type: 'text', text: 'interrupt now' }], source: null,
          },
        ],
      })
    })
    expect(view.getAllByText('interrupt now')).toHaveLength(1)
    expect(view.container.querySelector('[data-pending-steering]')).toBeNull()
    // Only the durable steering bubble: the turn is still running, so its
    // assistant narration owns no footer yet, and a steering bubble never
    // carries a branch action.
    expect(view.getAllByRole('button', { name: '复制' })).toHaveLength(1)
    const durableBubble = view.getByText('interrupt now').closest('[class*="userRow"]') as HTMLElement
    expect(within(durableBubble).queryByRole('button', { name: '在新对话中分支' })).toBeNull()

    act(() => {
      h.setSession({ running: false })
      h.setChat({ turnEnds: new Map([[1, 3]]) })
    })
    // The Turn Tail belongs to the closed Turn, independently of a later
    // steering bubble's placement in the Chat list.
    const branchButtons = view.getAllByRole('button', { name: '在新对话中分支' })
    expect(branchButtons).toHaveLength(1)
    expect(branchButtons[0]!.getAttribute('aria-disabled')).toBeNull()
    fireEvent.click(branchButtons[0]!)
    // The Turn-tail branch forks at the Turn's own end event, not at the
    // assistant node the footer renders.
    expect(h.forkAt).toHaveBeenCalledWith(3)
  })

  it('keeps a later pending occurrence visible when it reuses a durable MessageId', () => {
    const pending = {
      id: 'steer-occurrence-later' as never,
      role: 'user' as const,
      source: { kind: 'user' as const },
      content: [{ type: 'text' as const, text: 'same steering' }],
      preview: 'same steering',
      text: 'same steering',
    }
    const h = makeHarness({
      nodes: [{
        kind: 'user', seq: 2, time: 2_000,
        content: pending.content, source: null,
      }],
    }, { inbox: testInboxView({ steering: [pending] }), running: true })
    const view = render(<h.ChatView {...h.props} />)

    expect(view.getAllByText('same steering')).toHaveLength(2)
    expect(view.container.querySelectorAll('[data-pending-steering]')).toHaveLength(1)
  })

  it('marks Host-projected admitting rows and starts a batch only after the opening step', () => {
    const midSteerA = {
      id: 'mid-steer-a' as never, role: 'user' as const,
      source: { kind: 'user' as const, rpcId: 'req-mid-steer-a' as never },
      content: [{ type: 'text' as const, text: 'mid-turn steer A' }],
    }
    const midSteerB = {
      id: 'mid-steer-b' as never, role: 'user' as const,
      source: { kind: 'user' as const, rpcId: 'req-mid-steer-b' as never },
      content: [{ type: 'text' as const, text: 'mid-turn steer B' }],
    }
    const base = chatSnapshotFixture({
      nodes: [userInTurn(1, 'opening', 1), assistant(2, 'working', 1, 1)],
      turnTimings: new Map([[1, { startTime: 1_000 }]]),
    })
    const turn1 = base.timeline.turns.get(1)!
    const step1 = {
      turn: 1,
      step: 1,
      start: { type: 'step/start' as const, seq: SessionSeq(1), time: 1_000, data: { turn: 1, step: 1 } },
      end: { type: 'step/end' as const, seq: SessionSeq(2), time: 1_500, data: { turn: 1, step: 1 } },
      status: 'closed' as const,
      data: turn1.data as never,
    }
    const turns = new Map(base.timeline.turns)
    turns.set(1, { ...turn1, steps: [step1] })
    const snapshot: ChatSnapshot = { ...base, timeline: { ...base.timeline, turns } }
    const h = makeHarness({}, {
      running: true,
      inbox: testInboxView({ admitting: [midSteerA, midSteerB] }),
    }, snapshot)
    const view = render(<h.ChatView {...h.props} />)
    const rowA = view.getByText('mid-turn steer A').closest('[data-inbox-admitting]')
    const rowB = view.getByText('mid-turn steer B').closest('[data-inbox-admitting]')
    expect(rowA?.getAttribute('data-chat-steering-batch')).toBe('start')
    expect(rowB?.getAttribute('data-chat-steering-batch')).toBeNull()

    const openingSecond = {
      id: 'opening-second' as never, role: 'user' as const,
      source: { kind: 'user' as const, rpcId: 'req-opening-second' as never },
      content: [{ type: 'text' as const, text: 'opening second' }],
    }
    const fresh = makeHarness({ nodes: [userInTurn(1, 'opening', 1)] }, {
      running: true,
      inbox: testInboxView({ admitting: [openingSecond] }),
    })
    const freshView = render(<fresh.ChatView {...fresh.props} />)
    const openingRow = freshView.getByText('opening second').closest('[data-inbox-admitting]')
    expect(openingRow).not.toBeNull()
    expect(openingRow?.getAttribute('data-chat-steering-batch')).toBeNull()
  })

  it('renders local submission echoes at the flow tail and swaps atomically with the durable node', () => {
    const h = makeHarness(
      { nodes: [assistant(1, 'working')] },
      {
        inbox: testInboxView({
          admitting: [{
            requestId: 'req-1' as never, placement: 'queued',
            time: 5_000, text: '即发即显', attachments: [],
          }],
        }),
      },
    )
    const view = render(<h.ChatView {...h.props} />)
    expect(view.getByText('即发即显').closest('[data-submission-echo]')).not.toBeNull()

    // The reconciler replaces the admitting echo with the durable node in the same snapshot update.
    act(() => {
      h.setChat({
        nodes: [
          assistant(1, 'working'),
          {
            kind: 'user', seq: 2, time: 2_000,
            content: [{ type: 'text', text: '即发即显' }] as never,
            source: { kind: 'user', rpcId: 'req-1' },
          },
        ],
      })
      h.setSession({ inbox: EMPTY_INBOX_DISPLAY })
    })
    expect(view.getAllByText('即发即显')).toHaveLength(1)
    expect(view.container.querySelector('[data-submission-echo]')).toBeNull()

    // A repeated empty display changes nothing visible.
    act(() => { h.setSession({ inbox: EMPTY_INBOX_DISPLAY }) })
    expect(view.getAllByText('即发即显')).toHaveLength(1)
  })

  it('renders a local steer echo as pending steering before Host image admission completes', () => {
    const h = makeHarness(
      { nodes: [assistant(1, 'working')] },
      {
        running: true,
        inbox: testInboxView({
          steering: [{
            requestId: 'req-steer' as never,
            placement: 'steering',
            time: 5_500,
            text: '带图纠偏',
            attachments: [{
              type: 'image', value: { previewUrl: 'blob:steer-preview', name: 'steer.png' },
            }],
          }],
          latestLocalChat: { requestId: 'req-steer' as never, steers: true },
        }),
      },
    )
    const view = render(<h.ChatView {...h.props} />)
    const local = view.getByText('带图纠偏').closest('[data-submission-echo]')
    expect(local?.hasAttribute('data-pending-steering')).toBe(true)

    act(() => {
      h.setSession({
        inbox: testInboxView({
          steering: [{
            id: 'steer-occurrence' as never,
            content: [{ type: 'text', text: '带图纠偏' }],
            role: 'user', source: { kind: 'user', rpcId: 'req-steer' as never },
          }],
        }),
      })
    })
    expect(view.getAllByText('带图纠偏')).toHaveLength(1)
    expect(view.container.querySelector('[data-submission-echo]')).toBeNull()
    expect(view.container.querySelector('[data-pending-steering]')).not.toBeNull()
  })

  it('does not pull the reader back to the tail when a local steer becomes Host-pending', () => {
    const h = makeHarness({ nodes: [assistant(1, 'working')] }, { running: true })
    const view = render(<h.ChatView {...h.props} />)
    const scroller = view.container.querySelector('[data-chat-flow]')!.parentElement!
    installScrollMetrics(scroller, 1_000, 300)
    act(() => {
      h.setSession({
        inbox: testInboxView({
          steering: [{
            requestId: 'req-steer' as never, placement: 'steering', time: 5_000, text: 'continue here', attachments: [],
          }],
          latestLocalChat: { requestId: 'req-steer' as never, steers: true },
        }),
      })
    })
    expect(scroller.scrollTop).toBe(700)
    readerScroll(scroller, 100)

    act(() => {
      h.setSession({
        inbox: testInboxView({
          steering: [{
            id: 'steer-occurrence' as never, role: 'user', source: { kind: 'user', rpcId: 'req-steer' as never },
            content: [{ type: 'text', text: 'continue here' }],
          }],
          steeringId: 'req-steer',
        }),
      })
    })
    expect(view.getAllByText('continue here')).toHaveLength(1)
    expect(scroller.scrollTop).toBe(100)
    expect(view.getByLabelText('回到底部')).toBeTruthy()
  })

  it('marks only the closest scrollport, for as long as it needs each mark', () => {
    const outer = document.createElement('div')
    const host = document.createElement('div')
    for (const element of [outer, host]) element.setAttribute('data-conversation-scroll', '')
    outer.append(host)
    document.body.append(outer)
    installScrollMetrics(host, 2000, 500)
    const marks = (element: HTMLElement) => ['overscroll', 'scroll-anchor'].map(name => element.getAttribute(`data-conversation-${name}`))
    try {
      const h = makeHarness({ nodes: [user(1, 'q'), assistant(2, 'a')] })
      const view = render(<StrictMode><h.ChatView {...h.props} /></StrictMode>, { container: host })
      expect(marks(host)).toEqual(['none', 'none'])
      // The scrollport keeps its scroll anchoring while the reader is away from the tail.
      readerScroll(host, 100)
      expect(marks(host)).toEqual(['none', null])
      fireEvent.click(view.getByLabelText('回到底部'))
      expect(marks(host)).toEqual(['none', 'none'])
      expect(marks(outer)).toEqual([null, null])
      view.unmount()
      expect(marks(host)).toEqual([null, null])
    } finally {
      outer.remove()
    }
  })

  it('keeps a queued echo out of the Chat flow before and after Host admission', () => {
    const h = makeHarness(
      { nodes: [assistant(1, 'working')] },
      {
        running: true,
        inbox: testInboxView({
          queue: [{
            requestId: 'req-q' as never, placement: 'queued',
            time: 6_000, text: '排队中', attachments: [],
          }],
        }),
      },
    )
    const view = render(<h.ChatView {...h.props} />)
    expect(view.queryByText('排队中')).toBeNull()
    act(() => {
      h.setSession({
        inbox: testInboxView({
          queue: [{
            id: 'q-occurrence' as never,
            content: [{ type: 'text' as const, text: '排队中' }],
            role: 'user', source: { kind: 'user', rpcId: 'req-q' as never },
          }],
        }),
      })
    })
    // The queued occurrence and its local predecessor both belong to the
    // queue dock, never the Chat flow.
    expect(view.queryByText('排队中')).toBeNull()
  })

  it('an image echo renders its previews through the message-image slot', () => {
    const h = makeHarness(
      { nodes: [] },
      {
        inbox: testInboxView({
          admitting: [{
            requestId: 'req-img' as never,
            placement: 'queued',
            time: 7_000,
            text: '',
            attachments: [
              {
                type: 'image', value: { previewUrl: 'blob:echo-a', name: 'a.png', width: 4, height: 3 },
              },
              { type: 'image', value: { previewUrl: 'blob:echo-b' } },
            ],
          }],
        }),
      },
    )
    h.setImageRenderer(({ images, compact }) => (
      <div
        data-testid="echo-image"
        data-count={images.length}
        data-compact={String(compact)}
        data-first={JSON.stringify(images[0])}
      />
    ))
    const view = render(<h.ChatView {...h.props} />)
    const images = view.getAllByTestId('echo-image')
    expect(images).toHaveLength(2)
    expect(images.every(image => image.getAttribute('data-count') === '1')).toBe(true)
    expect(images.every(image => image.getAttribute('data-compact') === 'true')).toBe(true)
    expect(images[0]?.parentElement).toBe(images[1]?.parentElement)
    expect(JSON.parse(images[0]?.getAttribute('data-first') ?? '{}')).toEqual({
      preview: { url: 'blob:echo-a', name: 'a.png', width: 4, height: 3 },
    })
  })

  it('a mixed echo renders the Web file card between its selected images', () => {
    const h = makeHarness(
      { nodes: [] },
      {
        inbox: testInboxView({
          admitting: [{
            requestId: 'req-mixed' as never,
            placement: 'queued',
            time: 7_500,
            text: '',
            attachments: [
              { type: 'image', value: { previewUrl: 'blob:first', name: 'first.png' } },
              {
                type: 'file',
                value: { attachmentId: 'file-1' as never, name: 'notes.txt', bytes: 23 },
              },
              { type: 'image', value: { previewUrl: 'blob:last', name: 'last.png' } },
            ],
          }],
        }),
      },
    )
    h.setImageRenderer(({ images, compact }) => {
      const first = images[0]
      const name = first !== undefined && 'preview' in first ? first.preview.name : undefined
      return (
        <div
          data-testid={`images-${name ?? 'unknown'}`}
          data-compact={String(compact)}
        />
      )
    })
    const view = render(<h.ChatView {...h.props} />)
    const first = view.getByTestId('images-first.png')
    const file = view.getByTitle('notes.txt')
    const last = view.getByTestId('images-last.png')
    expect(first.getAttribute('data-compact')).toBe('true')
    expect(last.getAttribute('data-compact')).toBe('true')
    expect(first.parentElement).toBe(file.parentElement)
    expect(file.parentElement).toBe(last.parentElement)
    expect(first.compareDocumentPosition(file) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0)
    expect(file.compareDocumentPosition(last) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0)
    expect(view.getByText('TXT 23B')).toBeTruthy()
  })

  it('animates only the latest unresolved model retry', () => {
    const retryNode = retry(2)
    const nextRetry = { ...retry(3), turn: 2, retry: 2 }
    const context = {
      kind: 'context', seq: 4, time: 4_000, content: [], source: null,
      producer: { role: 'inject', label: null },
      form: null,
    } as const satisfies ConversationNode
    const h = makeHarness({ nodes: [user(1, 'try'), retryNode] }, { running: true })
    const view = render(<h.ChatView {...h.props} />)
    const disclosure = view.container.querySelector('[data-retry-row]') as HTMLElement
    expect(disclosure.dataset.active).toBe('true')
    expect(within(disclosure).getByRole('status').textContent).toBe('正在重试模型请求（1/2） · 1s')

    act(() => {
      h.setChat({ nodes: [user(1, 'try'), nextRetry] })
    })
    expect(within(disclosure).getAllByRole('status')).toHaveLength(1)
    expect(view.container.querySelector('[data-retry-row]')).toBe(disclosure)
    expect(within(disclosure).getByRole('status').textContent).toBe('正在重试模型请求（2/2） · 1s')

    act(() => {
      h.setChat({
        nodes: [
          user(1, 'try'),
          { ...nextRetry, retryState: 'started' },
          context,
          assistant(5, 'done'),
        ],
      })
      h.setSession({ running: false })
    })
    expect(disclosure.dataset.active).toBeUndefined()
    expect(within(disclosure).getByRole('status').textContent).toBe('已重试模型请求（2/2） · 1s')

    act(() => {
      h.setChat({ nodes: [user(1, 'try'), { ...retry(6), retryState: 'cancelled' }] })
      h.setSession({ running: true })
    })
    const cancelledDisclosure = view.container.querySelector('[data-retry-row]') as HTMLElement
    expect(cancelledDisclosure.dataset.active).toBeUndefined()
    expect(within(cancelledDisclosure).getByRole('status').textContent).toContain('重试已取消')
  })

  it('renders terminal turn failures inline with their localized cause and next step', () => {
    const h = makeHarness({ nodes: [user(1, 'try'), turnError(2, 'AUTH'), turnError(3)] })
    const view = render(<h.ChatView {...h.props} />)
    const statuses = view.getAllByRole('status')
    expect(statuses.map(status => status.textContent)).toEqual([
      '本轮运行失败API 密钥无效或没有权限，请在「设置 → 模型」中检查密钥和 API 地址',
      '本轮运行失败QiLin 内部出错，请重新发送；多次出现时，请反馈并附上详情详情plugin exploded',
    ])
  })

  it('folds the failure code and recorded diagnostic until the user opens the details', () => {
    const h = makeHarness({ nodes: [user(1, 'try'), turnError(3, 'SERVER')] })
    const view = render(<h.ChatView {...h.props} />)
    const toggle = view.getByRole('button', { name: '详情' })
    const diagnostic = view.getByText('plugin exploded')
    expect(diagnostic.textContent).toBe('SERVERplugin exploded')
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(diagnostic.hidden).toBe(true)
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(diagnostic.hidden).toBe(false)
    fireEvent.click(toggle)
    expect(diagnostic.hidden).toBe(true)
  })

  it('offers a retry action on a failed turn and names the ended turn', () => {
    const retryTurn = vi.fn()
    const h = makeHarness({ nodes: [user(1, 'try'), turnError(2, 'AUTH')] })
    const view = render(<h.ChatView {...h.props} retryTurn={retryTurn} />)
    fireEvent.click(view.getByRole('button', { name: '重试' }))
    expect(retryTurn).toHaveBeenCalledWith(1)
  })

  it('omits the retry action without wiring and for a signed-out turn', () => {
    const h = makeHarness({ nodes: [user(1, 'try'), turnError(2, 'AUTH')] })
    const unwired = render(<h.ChatView {...h.props} />)
    expect(unwired.queryByRole('button', { name: '重试' })).toBeNull()
    cleanup()
    const signedOut = render(<h.ChatView {...h.props} retryTurn={() => {}} />)
    expect(signedOut.queryByRole('button', { name: '重试' })).not.toBeNull()
    cleanup()
    const h2 = makeHarness({
      nodes: [user(1, 'try'), { ...turnError(2), code: 'ACCOUNT_SIGNED_OUT', message: 'Stopped because you signed out of DeepSeek.' }],
    })
    const view2 = render(<h2.ChatView {...h2.props} retryTurn={() => {}} />)
    expect(view2.queryByRole('button', { name: '重试' })).toBeNull()
  })

  it('queues a retry while the turn still runs and fires it once the Session settles', () => {
    const retryTurn = vi.fn()
    const h = makeHarness({ nodes: [user(1, 'try'), turnError(2, 'AUTH')] })
    h.setSession({ running: true })
    const view = render(<h.ChatView {...h.props} retryTurn={retryTurn} />)
    fireEvent.click(view.getByRole('button', { name: '重试' }))
    expect(retryTurn).not.toHaveBeenCalled()
    expect(view.getByRole('button', { name: '重试已排队' }).hasAttribute('disabled')).toBe(true)
    act(() => { h.setSession({ running: false }) })
    expect(retryTurn).toHaveBeenCalledWith(1)
    expect(view.getByRole('button', { name: '重试' })).toBeDefined()
  })

  it('offers a continue action on a truncated turn and hides it without wiring', () => {
    const continueGeneration = vi.fn()
    const h = makeHarness({ nodes: [user(1, 'try'), turnMaxTokens(2)] })
    const view = render(<h.ChatView {...h.props} continueGeneration={continueGeneration} />)
    expect(view.getByRole('status').textContent).toContain('已达到输出 token 上限')
    fireEvent.click(view.getByRole('button', { name: '继续生成' }))
    expect(continueGeneration).toHaveBeenCalledTimes(1)
    cleanup()
    const unwired = render(<h.ChatView {...h.props} />)
    expect(unwired.queryByRole('button', { name: '继续生成' })).toBeNull()
  })

  it('renders every localized terminal failure and hides only the interruption code', () => {
    const h = makeHarness({
      nodes: [
        user(1, 'try'),
        { ...turnError(2), code: 'INTERRUPTED', message: 'The QiLin process exited before this turn finished.' },
        { ...turnError(3), code: 'ACCOUNT_SIGNED_OUT', message: 'Stopped because you signed out of DeepSeek.' },
        { ...turnError(4), code: 'ACCOUNT_SIGN_IN_REQUIRED' },
        { ...turnError(5), code: 'QUOTA' },
        { ...turnError(6), code: 'ACCOUNT_QUOTA' },
      ],
    })
    const view = render(<h.ChatView {...h.props} />)
    const statuses = view.getAllByRole('status')
    expect(statuses.map(status => status.textContent)).toEqual([
      '任务已停止QiLin 进程在本轮完成前退出（例如被强制结束、崩溃或关闭超时），重新启动后本轮已中止。未完成的工具调用结果未知。',
      '任务已停止任务已因退出 DeepSeek 登录而停止。',
      '本轮运行失败需要登录 DeepSeek 账号，请登录后重新发送；如已登录，请检查 API 地址',
      '本轮运行失败API 余额或额度已用完，请到模型服务商处充值，或改选其他模型',
      '本轮运行失败DeepSeek 账号没有可用余额，请充值后重新发送，或改选其他模型',
    ])
  })

  it('renders a Host-projected admitting row past an input Node whose payload carries no message source', () => {
    const base = chatSnapshotFixture({ nodes: [user(1, 'question')] })
    const snapshot = new ChatSnapshotBuilder().replace({
      nodes: [...base.nodes.values(), {
        key: 'plugin-input', id: 'plugin-input', kind: 'plugin-input', target: 'chat', anchorSeq: 2,
        location: { kind: 'session' }, visibility: 'visible', groupTree: 'input', data: null,
      }],
      timeline: base.timeline,
    })
    const h = makeHarness({}, { inbox: testInboxView({ admitting: [{
      id: 'pending' as never,
      role: 'user' as const,
      source: { kind: 'user' as const },
      content: [{ type: 'text' as const, text: 'pending text' }],
    }] }) }, snapshot)
    const view = render(<h.ChatView {...h.props} />)
    expect(view.getByText('pending text')).toBeTruthy()
    expect(view.container.querySelector('[data-inbox-admitting]')).not.toBeNull()
  })

  it('renders the max-tokens notice with localized guidance, distinct from turn errors', () => {
    const h = makeHarness({ nodes: [user(1, 'try'), assistant(2, 'truncated'), turnMaxTokens(3)] })
    const view = render(<h.ChatView {...h.props} />)
    const statuses = view.getAllByRole('status')
    expect(statuses.map(status => status.textContent)).toEqual([
      '已达到输出 token 上限回答被截断，已有输出保留在对话中。发送“继续”可让模型接着输出。',
    ])
    expect(view.queryByText('本轮运行失败')).toBeNull()
  })

  it('hands the trajectory callback to the Tool seat', () => {
    const h = makeHarness({
      nodes: [toolResult(3, 'a')],
    })
    render(<h.ChatView {...h.props} />)
    h.toolOwners[0]?.inspectCall?.('a')
    expect(h.openTrajectory).toHaveBeenCalledWith('a')
  })

  it('shows assistant IconActions only on the last content message of each turn', () => {
    const h = makeHarness({
      nodes: [
        user(1, 'hi'),
        assistant(2, 'mid-turn text', 1, 1),
        toolResult(3, 'a'),
        assistant(4, 'final answer', 1, 2),
        user(5, 'next'),
        assistant(6, 'second turn', 2),
      ],
      turnEnds: new Map([[1, 4], [2, 6]]),
    })
    const view = render(<h.ChatView {...h.props} />)
    // Branch renders only under assistant answers; user bubbles keep copy alone.
    expect(view.getAllByRole('button', { name: '复制' })).toHaveLength(4)
    const branchButtons = view.getAllByRole('button', { name: '在新对话中分支' })
    expect(branchButtons).toHaveLength(2)
    expect(branchButtons.map(button => button.getAttribute('aria-disabled'))).toEqual([null, null])
  })

  it('folds Think and Tool rows before the final answer without unmounting them', () => {
    const first = {
      ...assistant(2, 'earlier reply', 1, 1),
      blocks: [
        { kind: 'reasoning' as const, text: 'inspect the repository' },
        { kind: 'text' as const, text: 'earlier reply' },
      ],
    }
    const second = assistant(5, 'final answer', 1, 2)
    const h = makeHarness({
      nodes: [
        user(1, 'question'),
        first,
        toolResult(3, 'a'),
        toolResult(4, 'b', 'subagent'),
        second,
      ],
      turnTimings: new Map([[1, { startTime: 1_000, endTime: 5_000 }]]),
      turnEnds: new Map([[1, 6]]),
    })
    const view = render(<h.ChatView {...h.props} />)
    // The tail time pill carries the same duration text, so select the control
    // by its own seat attribute.
    const toggle = turnProcessControl(view.container)!
    expect(toggle.textContent).toBe('已完成，用时 4秒')
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(toggle.getAttribute('data-turn-process-tool-calls')).toBe('1')
    expect(toggle.getAttribute('data-turn-process-messages')).toBe('1')
    // A settled Turn keeps the plain label (no running sweep).
    expect(toggle.getAttribute('data-turn-running')).toBe(null)
    expect(toggle.getAttribute('data-turn-process-subagents')).toBe('1')
    const members = [...view.container.querySelectorAll<HTMLElement>('[data-turn-process-member]')]
    expect(members).toHaveLength(3)
    expect(members.map(member => member.getAttribute('hidden')))
      .toEqual(['until-found', 'until-found', 'until-found'])
    expect(members[0]?.textContent).toContain('inspect the repository')
    expect(members[1]?.textContent).toContain('bash:a')
    expect(members[2]?.textContent).toContain('subagent:b')
    expect(view.getByText('final answer')).toBeTruthy()

    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(members.map(member => member.getAttribute('hidden'))).toEqual([null, null, null])

    fireEvent.click(toggle)
    expect(members.map(member => member.getAttribute('hidden')))
      .toEqual(['until-found', 'until-found', 'until-found'])
    fireEvent(members[1]!, new Event('beforematch'))
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(members.map(member => member.getAttribute('hidden'))).toEqual([null, null, null])

    act(() => { h.set({ nodes: [user(1, 'question'), first] }) })
    const trimmedToggle = turnProcessControl(view.container)!
    expect(trimmedToggle.textContent).toBe('已完成，用时 4秒')
    expect(trimmedToggle.getAttribute('aria-expanded')).toBe('false')
    expect(members[0]?.getAttribute('hidden')).toBeNull()
    act(() => { h.set({
      nodes: [user(1, 'question'), first, toolResult(3, 'a'), toolResult(4, 'b', 'subagent'), second],
    }) })
    const renewedToggle = turnProcessControl(view.container)!
    expect(renewedToggle.getAttribute('aria-expanded')).toBe('true')
    expect(members[0]?.getAttribute('hidden')).toBeNull()
  })

  it('omits injected Context while folding and revealing the visible Turn process', () => {
    const h = makeHarness({
      nodes: [
        user(1, 'question'),
        context(2, 'runtime policy changed', 1),
        reasoningAssistant(3, 'inspect the repository', 1, 1),
        toolResult(4, 'a'),
        assistant(5, 'final answer', 1, 2),
      ],
      turnEnds: new Map([[1, 6]]),
    })
    const view = render(<h.ChatView {...h.props} />)
    const contextRow = view.container.querySelector<HTMLElement>('[data-chat-flow-kind="context"]')
    const members = [...view.container.querySelectorAll<HTMLElement>('[data-turn-process-member]')]

    // The injected Context keeps its disclosure row inside the fold, so the
    // reader can open what the model received without leaving the transcript.
    expect(members).toHaveLength(3)
    expect(members.map(member => member.dataset.chatFlowKind)).toEqual(['context', 'assistant-step', 'tool-call'])
    expect(contextRow).not.toBeNull()
    // The row is collapsed until opened: its body text stays out of find-in-page.
    expect(view.queryByText('runtime policy changed')).toBeNull()
    expect(members.map(member => member.getAttribute('hidden'))).toEqual(['until-found', 'until-found', 'until-found'])
    fireEvent(members[2]!, new Event('beforematch'))
    expect(turnProcessControl(view.container)?.getAttribute('aria-expanded')).toBe('true')
    expect(members.map(member => member.getAttribute('hidden'))).toEqual([null, null, null])
    fireEvent.click(within(contextRow!).getByRole('button'))
    expect(view.getByText('runtime policy changed')).toBeTruthy()
  })

  it('shows workspace instructions and the skill catalog as expandable context rows', () => {
    const instructions = {
      ...context(2, 'workspace instructions', 1),
      source: { kind: 'agent-instructions', form: 'instructions', changes: [{ path: '/w/AGENTS.md', action: 'set' }] },
      form: 'instructions' as const,
      producer: { role: 'inject' as const, label: '/w/AGENTS.md' },
    }
    const catalog = {
      ...context(3, 'skill catalog', 1),
      source: { kind: 'skill-catalog', form: 'catalog', entries: [{ name: 'demo-skill', description: 'Explains the demo.' }] },
      form: 'catalog' as const,
      producer: { role: 'inject' as const, label: 'skills' },
    }
    const h = makeHarness({ nodes: [user(1, 'question'), instructions, catalog, assistant(4, 'final answer', 1, 1)], turnEnds: new Map([[1, 5]]) })
    const view = render(<h.ChatView {...h.props} />)
    const rows = [...view.container.querySelectorAll<HTMLElement>('[data-chat-flow-kind="context"]')]
    expect(rows).toHaveLength(2)
    // The fold hides its members until opened; the rows then disclose their bodies.
    fireEvent.click(turnProcessControl(view.container)!)
    for (const row of rows) fireEvent.click(within(row).getByRole('button'))
    expect(view.getAllByText(/AGENTS\.md/).length).toBeGreaterThan(0)
    expect(view.getByText('demo-skill')).toBeTruthy()
    expect(view.getByText('Explains the demo.')).toBeTruthy()
  })

  it('omits the System prompt through Turn completion and process expansion', () => {
    const builder = new ChatSnapshotBuilder()
    const initial = withSystemPrompt(chatSnapshotFixture({
      nodes: [userInTurn(2, 'question', 1), context(3, 'runtime policy', 1)],
    }), builder)
    const h = makeHarness({ chat: initial }, { running: true })
    const view = render(<h.ChatView {...h.props} />)

    // The System prompt stays steering state, not a Chat row; the injected
    // Context keeps its disclosure row so the model's input stays inspectable.
    expect(renderedFlowKinds(view.container)).toEqual(['user', 'context'])
    expect(view.container.querySelector('[data-chat-flow-kind="system-prompt"]')).toBeNull()
    expect(view.container.querySelector('[data-chat-flow-kind="context"]')).not.toBeNull()

    act(() => {
      h.set({
        chat: withSystemPrompt(chatSnapshotFixture({
          nodes: [
            userInTurn(2, 'question', 1),
            context(3, 'runtime policy', 1),
            reasoningAssistant(4, 'inspect', 1, 1),
          ],
        }), builder),
        running: true,
      })
    })
    expect(renderedFlowKinds(view.container)).toEqual([
      'user', 'turn-process', 'context', 'assistant-step',
    ])
    expect(view.container.querySelector('[data-chat-flow-kind="system-prompt"]')).toBeNull()

    act(() => {
      h.set({
        chat: withSystemPrompt(chatSnapshotFixture({
          nodes: [
            userInTurn(2, 'question', 1),
            context(3, 'runtime policy', 1),
            reasoningAssistant(4, 'inspect', 1, 1),
            assistant(6, 'final answer', 1, 2),
          ],
          turnEnds: new Map([[1, 7]]),
        }), builder),
        running: false,
      })
    })
    const toggle = turnProcessControl(view.container)!
    const members = [...view.container.querySelectorAll<HTMLElement>('[data-turn-process-member]')]
    expect(renderedFlowKinds(view.container)).toEqual([
      'user', 'turn-process', 'context', 'assistant-step', 'assistant-step', 'turn-tail',
    ])
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(members.map(member => member.dataset.chatFlowKind)).toEqual(['context', 'assistant-step'])
    expect(members.map(member => member.getAttribute('hidden'))).toEqual(['until-found', 'until-found'])

    fireEvent.click(toggle)
    expect(renderedFlowKinds(view.container)).toEqual([
      'user', 'turn-process', 'context', 'assistant-step', 'assistant-step', 'turn-tail',
    ])
    expect(view.container.querySelector('[data-chat-flow-kind="system-prompt"]')).toBeNull()
    expect(members.map(member => member.getAttribute('hidden'))).toEqual([null, null])
  })

  it('folds a Turn whose only process evidence is Context', () => {
    const h = makeHarness({
      nodes: [user(1, 'question'), context(2, 'runtime policy', 1), assistant(3, 'final answer', 1, 1)],
      turnEnds: new Map([[1, 4]]),
    })
    const view = render(<h.ChatView {...h.props} />)
    const toggle = view.getByRole('button', { name: '已完成' })
    const contextRow = view.container.querySelector<HTMLElement>('[data-chat-flow-kind="context"]')

    // The Context disclosure alone gives this Turn something to fold: the
    // control is enabled, opens on click, and keeps the row inspectable.
    expect(toggle.hasAttribute('data-open')).toBe(false)
    expect(toggle.hasAttribute('disabled')).toBe(false)
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(toggle.getAttribute('data-turn-process-tool-calls')).toBe('0')
    expect(toggle.getAttribute('data-turn-process-messages')).toBe('0')
    expect(toggle.getAttribute('data-turn-process-subagents')).toBe('0')
    expect(contextRow).not.toBeNull()
    const member = view.container.querySelector('[data-turn-process-member]')!
    expect(member.getAttribute('hidden')).toBe('until-found')
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(member.getAttribute('hidden')).toBeNull()
    expect(view.container.querySelector('[data-chat-flow-kind="context"]')).not.toBeNull()
    expect(view.getByText('final answer').closest('[hidden]')).toBeNull()
  })

  it('keeps ordinary spacing when steering separates the process control from its answer', () => {
    const h = makeHarness({
      nodes: [
        user(1, 'question'),
        reasoningAssistant(2, 'inspect', 1, 1),
        steering(3, 'also mention safety', 1),
        assistant(4, 'final answer', 1, 2),
      ],
      turnEnds: new Map([[1, 5]]),
    })
    const view = render(<h.ChatView {...h.props} />)
    const answer = view.container.querySelector<HTMLElement>('[data-chat-flow-kind="assistant-step"]:not([hidden])')

    expect(view.getByText('also mention safety')).toBeTruthy()
    expect(answer?.hasAttribute('data-turn-process-answer')).toBe(false)
  })

  it('lets the answer own the disclosure when steering precedes the first process evidence', () => {
    const h = makeHarness({
      nodes: [
        steering(1, 'question', 1),
        steering(2, 'also mention safety', 1),
        reasoningAssistant(3, 'inspect', 1, 1),
        assistant(4, 'final answer', 1, 2),
      ],
      turnEnds: new Map([[1, 5]]),
    })
    const view = render(<h.ChatView {...h.props} />)
    const answer = view.container.querySelector<HTMLElement>('[data-chat-flow-kind="assistant-step"]:not([hidden])')

    // The opening input is the last one before the recorded process; steering
    // ahead of that opening neither splits the range nor holds the disclosure open.
    expect(view.getByText('also mention safety')).toBeTruthy()
    expect(answer?.hasAttribute('data-turn-process-answer')).toBe(true)
  })

  it('keeps a live Turn expanded and folds it once at turn/end', () => {
    const process = assistant(2, 'inspect', 1, 1)
    const h = makeHarness({
      nodes: [user(1, 'question'), process],
      partial: { turn: 1, step: 2, blocks: [{ kind: 'text', text: 'streaming answer' }] },
      running: true,
    })
    const view = render(<h.ChatView {...h.props} />)
    // A Turn whose start lies outside the loaded window is unknown, not live:
    // it owns no row until the window carries its turn/start.
    expect(turnProcessControl(view.container)).toBeNull()
    const processRow = view.getByText('inspect').closest('[data-chat-flow-kind="assistant-step"]') as HTMLElement

    act(() => {
      h.set({
        nodes: [user(1, 'question'), process, assistant(4, 'settled answer', 1, 2)],
        partial: null,
        running: false,
        turnEnds: new Map([[1, 5]]),
      })
    })
    const toggle = turnProcessControl(view.container)!
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(processRow.getAttribute('hidden')).toBe('until-found')
  })

  it('switches completed Turns between the persisted Normal and Compact modes', () => {
    const process = assistant(2, 'inspect', 1, 1)
    const h = makeHarness({
      nodes: [user(1, 'question'), process, assistant(4, 'final answer', 1, 2)],
      turnEnds: new Map([[1, 5]]),
    })
    const view = render(<h.ChatView {...h.props} />)
    const processRow = view.getByText('inspect').closest('[data-chat-flow-kind="assistant-step"]') as HTMLElement

    expect(turnProcessControl(view.container)?.getAttribute('aria-expanded')).toBe('false')
    expect(processRow.getAttribute('hidden')).toBe('until-found')

    act(() => { h.setTranscriptView('verbose') })
    // Verbose mode inlines every process row; the control stays mounted as a
    // disabled, permanently open header instead of unmounting.
    const verboseControl = turnProcessControl(view.container)
    expect(verboseControl?.disabled).toBe(true)
    expect(verboseControl?.hasAttribute('data-open')).toBe(true)
    expect(processRow.getAttribute('hidden')).toBeNull()

    act(() => { h.setTranscriptView('compact') })
    expect(turnProcessControl(view.container)?.getAttribute('aria-expanded')).toBe('false')
    expect(processRow.getAttribute('hidden')).toBe('until-found')
  })

  it('gates the turn-tail usage pill on the performance and usage detail', () => {
    const h = makeHarness({
      nodes: [user(1, 'question'), assistant(2, 'final answer', 1, 1)],
      turnTimings: new Map([[1, { startTime: 1_000, endTime: 9_000 }]]),
      turnEnds: new Map([[1, 3]]),
      turnUsages: new Map([[
        1,
        { uncachedInputTokens: 100, outputTokens: 20, totalTokens: 120, cacheReadTokens: 0, cacheWriteTokens: 0 },
      ]]),
    })
    const detailed = render(<h.ChatView {...h.props} />)
    // Detailed appends the usage pill beside the branch action; elapsed time
    // stays on the Turn-process control, outside the footer.
    const detailedTail = detailed.container.querySelector<HTMLElement>('[data-turn-tail="1"]')!
    expect(detailed.getByText(/^用量 /)).toBeTruthy()
    expect(within(detailedTail).queryByText(/^用时 /)).toBeNull()
    detailed.unmount()

    h.setPerformanceUsage('compact')
    const compact = render(<h.ChatView {...h.props} />)
    // Compact renders the bare action row: no usage pill.
    expect(compact.queryByText(/^用量 /)).toBeNull()
  })

  it('folds final-step reasoning under the worked title when the Turn carries no timings', () => {
    const final = {
      ...assistant(3, 'final answer', 1, 1),
      blocks: [
        { kind: 'reasoning' as const, text: 'private analysis' },
        { kind: 'text' as const, text: 'final answer' },
      ],
    }
    const h = makeHarness({ nodes: [user(1, 'question'), final], turnEnds: new Map([[1, 4]]) })
    const view = render(<h.ChatView {...h.props} />)
    const toggle = view.getByRole('button', { name: '已完成' })
    const reasoning = view.container.querySelector<HTMLElement>('[data-turn-process-inline]')
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(reasoning?.getAttribute('hidden')).toBe('until-found')
    expect(view.getByText('final answer')).toBeTruthy()
    fireEvent.click(toggle)
    expect(view.getByText('private analysis')).toBeTruthy()
  })

  it('folds a completed Turn even while the reader is away from the tail', () => {
    const first = assistant(2, 'first answer', 1, 1)
    const h = makeHarness({ nodes: [user(1, 'question'), first], running: true })
    const view = render(<h.ChatView {...h.props} />)
    const scroller = view.container.querySelector('[class*="scroll"]') as HTMLDivElement
    Object.defineProperty(scroller, 'scrollHeight', { value: 1_000, writable: true })
    Object.defineProperty(scroller, 'clientHeight', { value: 300, writable: true })
    const firstRow = view.getByText('first answer').closest('[data-chat-flow-kind="assistant-step"]') as HTMLElement
    readerScroll(scroller, 100)

    act(() => { h.set({
      nodes: [user(1, 'question'), first, assistant(4, 'new answer', 1, 2)],
      turnEnds: new Map([[1, 5]]),
    }) })
    const toggle = turnProcessControl(view.container)!
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(firstRow.getAttribute('hidden')).toBe('until-found')
    expect(view.getByLabelText('回到底部')).toBeTruthy()
  })

  it('folds when the process controller first appears off-tail', () => {
    const process = reasoningAssistant(2, 'inspect the repository', 1, 1)
    const h = makeHarness({
      nodes: [user(1, 'question'), process],
      running: true,
    })
    const view = render(<h.ChatView {...h.props} />)
    expect(turnProcessControl(view.container)).toBeNull()
    const scroller = view.container.querySelector('[class*="scroll"]') as HTMLDivElement
    Object.defineProperty(scroller, 'scrollHeight', { value: 1_000, writable: true })
    Object.defineProperty(scroller, 'clientHeight', { value: 300, writable: true })
    const processRow = view.container.querySelector<HTMLElement>('[data-chat-node-key="fixture:assistant:2"]')!
    expect(processRow.getAttribute('hidden')).toBeNull()
    readerScroll(scroller, 100)

    act(() => { h.set({
      nodes: [
        user(1, 'question'),
        process,
        assistant(3, 'final answer', 1, 2),
      ],
      running: false,
      turnEnds: new Map([[1, 4]]),
    }) })
    const toggle = turnProcessControl(view.container)!
    expect(toggle.hasAttribute('data-open')).toBe(false)
    expect(processRow.getAttribute('hidden')).toBe('until-found')
    expect(view.getByLabelText('回到底部')).toBeTruthy()
  })

  it('records nothing when focus lands on the disclosure itself', () => {
    const h = makeHarness({
      nodes: [
        user(1, 'question'),
        assistant(3, 'working', 1, 1),
        assistant(4, 'final answer', 1, 2),
      ],
      turnEnds: new Map([[1, 5]]),
    })
    const view = render(<h.ChatView {...h.props} />)
    turnProcessControl(view.container)!.focus()
    expect(h.chat.store.getSnapshot().turnProcesses).toEqual([])
  })

  it('keeps a focused process row visible when a live Turn completes', () => {
    const process = reasoningAssistant(2, 'inspect the repository', 1, 1)
    const h = makeHarness({
      nodes: [user(1, 'question'), process],
      running: true,
    })
    const view = render(<h.ChatView {...h.props} />)
    const processRow = view.container.querySelector<HTMLElement>('[data-chat-node-key="fixture:assistant:2"]')!
    const thinkToggle = within(processRow).getByRole('button', { name: /^思考/ })
    thinkToggle.focus()
    expect(document.activeElement).toBe(thinkToggle)

    act(() => { h.set({
      nodes: [
        user(1, 'question'),
        process,
        assistant(3, 'final answer', 1, 2),
      ],
      running: false,
      turnEnds: new Map([[1, 4]]),
    }) })
    const processToggle = turnProcessControl(view.container)!
    expect(processToggle.hasAttribute('data-open')).toBe(true)
    expect(processRow.getAttribute('hidden')).toBeNull()
    expect(document.activeElement).toBe(thinkToggle)

    // Collapsing moves focus to the control that owns the fold.
    fireEvent.click(processToggle)
    expect(document.activeElement).toBe(processToggle)
    expect(processToggle.getAttribute('aria-expanded')).toBe('false')
    expect(processRow.getAttribute('hidden')).toBe('until-found')
  })

  it('folds a completed Turn whose start is outside a partial history window', () => {
    const h = makeHarness({
      nodes: [
        user(1, 'question'),
        context(2, 'runtime policy', 1),
        assistant(3, 'working', 1, 1),
        assistant(4, 'final answer', 1, 2),
      ],
      turnEnds: new Map([[1, 5]]),
      hasMore: true,
    })
    const view = render(<h.ChatView {...h.props} />)
    const processRow = view.getByText('working').closest('[data-chat-flow-kind="assistant-step"]') as HTMLElement

    // A loaded end is enough to fold a Turn: unloaded older history no longer
    // withholds the process disclosure.
    const toggle = turnProcessControl(view.container)!
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(processRow.getAttribute('hidden')).toBe('until-found')
    expect(processRow.hasAttribute('data-turn-process-member')).toBe(true)

    act(() => { h.set({ hasMore: false }) })
    expect(turnProcessControl(view.container)?.getAttribute('aria-expanded')).toBe('false')
  })

  it('withholds process controls for partial history and folds final-page groups', () => {
    const h = makeHarness({
      nodes: [user(9, 'visible question'), assistant(10, 'visible answer', 2)],
      hasMore: true,
    })
    const view = render(<h.ChatView {...h.props} />)
    expect(turnProcessControl(view.container)).toBeNull()

    act(() => {
      h.set({
        nodes: [
          user(1, 'older question'),
          assistant(2, 'older first answer', 1, 1),
          assistant(4, 'older final answer', 1, 2),
          user(9, 'visible question'),
          assistant(10, 'visible answer', 2),
        ],
        turnEnds: new Map([[1, 5]]),
        hasMore: false,
      })
    })

    const toggle = turnProcessControl(view.container)!
    const member = view.container.querySelector<HTMLElement>('[data-turn-process-member]')
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(member?.getAttribute('hidden')).toBe('until-found')

    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(member?.getAttribute('hidden')).toBeNull()
  })

  it('refreshes process layout without reordering when the final page only changes Turn data', () => {
    const source = chatSnapshotFixture({
      nodes: [
        user(1, 'question'),
        context(2, 'runtime policy', 1),
        assistant(3, 'working', 1, 1),
        assistant(4, 'final answer', 1, 2),
      ],
      turnEnds: new Map([[1, 5]]),
    })
    const process = source.nodes.values()
      .find((candidate): candidate is ChatNode<'turn-process'> => candidate.kind === 'turn-process')
    if (process === undefined
      || (process.location.kind !== 'turn' && process.location.kind !== 'step')
      || process.data.answerAnchorSeq === null) throw new Error('fixture lacks a completed Turn process')
    const turnData = process.location.turn.data as typeof process.location.turn.data & {
      set(key: 'turn-process', value: TurnProcessSpec): void
      publish(): void
    }
    const partialSpec = { ...process.data, processStartSeq: process.data.answerAnchorSeq }
    turnData.set('turn-process', partialSpec)
    const partialProcess = { ...process, data: partialSpec }
    const builder = new ChatSnapshotBuilder()
    const partial = builder.replace({
      nodes: source.nodes.values().map(node => node.key === process.key ? partialProcess : node),
      timeline: source.timeline,
    })
    builder.publish()
    const h = makeHarness({ chat: partial, hasMore: true })
    const view = render(<h.ChatView {...h.props} />)
    // The disclosure control stays mounted for a partial process range; only
    // its foldable members are absent until the range fills in. The range is
    // not yet collapsible content, so it carries no aria-expanded.
    expect(turnProcessControl(view.container)).toBeTruthy()

    const beforeKeys = partial.locations.getTurn(1)
    const completeSpec = { ...partialSpec, processStartSeq: 2 }
    turnData.set('turn-process', completeSpec)
    const complete = builder.apply({
      upserts: [{ ...partialProcess, data: completeSpec }],
      timeline: source.timeline,
    })
    builder.publish()
    expect(complete.order).toBe(partial.order)
    expect(complete.nodes).toBe(partial.nodes)
    expect(complete.locations.getTurn(1)).not.toBe(beforeKeys)
    expect(complete.order.map(key => complete.nodes.get(key)?.kind)).toEqual([
      'user', 'turn-process', 'context', 'assistant-step', 'assistant-step', 'turn-tail',
    ])

    act(() => {
      turnData.publish()
      h.set({ chat: complete, hasMore: false })
    })
    expect(turnProcessControl(view.container)?.getAttribute('aria-expanded')).toBe('false')
  })

  it('keeps a manual expansion when the reader returns from another view', () => {
    const host = document.createElement('div')
    host.setAttribute('data-conversation-scroll', '')
    Object.defineProperty(host, 'scrollHeight', { value: 2_000, writable: true, configurable: true })
    Object.defineProperty(host, 'clientHeight', { value: 500, writable: true, configurable: true })
    Object.defineProperty(host, 'scrollTop', { value: 0, writable: true, configurable: true })
    document.body.appendChild(host)
    try {
      const first = assistant(2, 'first answer', 1, 1)
      const h = makeHarness({
        nodes: [user(1, 'question'), first, assistant(4, 'new answer', 1, 2)],
        turnEnds: new Map([[1, 5]]),
      })
      const view = render(<h.ChatView {...h.props} />, { container: host })
      fireEvent.click(turnProcessControl(view.container)!)
      expect(turnProcessControl(view.container)?.getAttribute('aria-expanded')).toBe('true')

      view.rerender(<div />)
      view.rerender(<h.ChatView {...h.props} />)
      expect(turnProcessControl(view.container)?.getAttribute('aria-expanded')).toBe('true')
    } finally {
      host.remove()
    }
  })

  it('withholds assistant IconActions while the turn is still running', () => {
    const h = makeHarness({
      runningCalls: [runningCall('a')],
      nodes: [
        user(1, 'first'),
        assistant(2, 'previous answer', 1),
        user(4, 'second'),
        assistant(5, 'mid-turn text', 2),
      ],
      // Boundary seqs follow the log: a turn/end is strictly after its own nodes.
      turnEnds: new Map([[1, 3]]),
    }, { running: true })
    const view = render(<h.ChatView {...h.props} />)
    // 2 user + the settled turn-1 tail, which keeps its seat while a later
    // turn runs; turn 2's narration stays chrome-free while its tool runs, so
    // the footer never appears and then moves.
    expect(view.getAllByRole('button', { name: '复制' })).toHaveLength(3)
    expect(view.getByText('mid-turn text')).toBeTruthy()
    // turn/end lands: the same node becomes the settled answer and takes the seat.
    act(() => {
      h.setSession({ running: false })
      h.setChat({ runningCalls: [], turnEnds: new Map([[1, 3], [2, 6]]) })
    })
    expect(view.getAllByRole('button', { name: '复制' })).toHaveLength(4)
  })

  it('the assistant footer omits turn run time', () => {
    const h = makeHarness({
      nodes: [
        user(1, 'hi'), // time 1_000
        assistant(2, 'mid-turn text', 1, 1),
        assistant(16, 'final answer', 1, 2),
        toolResult(18, 'trailing'),
      ],
      turnTimings: new Map([[1, { startTime: 1_000, endTime: 20_000 }]]),
      turnEnds: new Map([[1, 20]]),
    })
    const view = render(<h.ChatView {...h.props} />)
    // The exact turn/end includes trailing tool activity after the final text;
    // elapsed time lives on the Turn-process control, not in the footer.
    expect(view.container.querySelector('[data-turn-tail="1"]')?.textContent).not.toContain('已完成，用时 19秒')
  })

  it('the assistant footer omits hour-scale run time', () => {
    const h = makeHarness({
      nodes: [
        user(1, 'hi'),
        assistant(2, 'mid-turn text', 1, 1),
        assistant(16, 'final answer', 1, 2),
        toolResult(18, 'trailing'),
      ],
      turnTimings: new Map([[1, { startTime: 1_000, endTime: 3_904_000 }]]),
      turnEnds: new Map([[1, 20]]),
    })
    const view = render(<h.ChatView {...h.props} />)
    expect(view.container.querySelector('[data-turn-tail="1"]')?.textContent)
      .not.toContain('已完成，用时 1小时05分03秒')
  })

  it('the settled footer exposes usage as the only details trigger', () => {
    const first: AssistantMessageNode = {
      kind: 'assistant', seq: 2, time: 2_000, turn: 1, step: 1, blocks: [{ kind: 'text', text: 'mid' }],
      timing: { stepStartTime: 1_000, firstTokenTime: 2_200, completedTime: 5_200 },
      usage: { outputTokens: 40 },
    }
    const second: AssistantMessageNode = {
      kind: 'assistant', seq: 16, time: 16_000, turn: 1, step: 2, blocks: [{ kind: 'text', text: 'final' }],
      timing: { stepStartTime: 10_000, firstTokenTime: 10_200, completedTime: 12_200 },
      usage: { outputTokens: 60 },
    }
    const h = makeHarness({
      nodes: [user(1, 'hi'), first, second],
      turnTimings: new Map([[1, { startTime: 1_000, endTime: 20_000 }]]),
      turnEnds: new Map([[1, 20]]),
      turnUsages: new Map([[1, {
        uncachedInputTokens: 5_060,
        cacheReadTokens: 4_940,
        outputTokens: 100,
        totalTokens: 10_100,
      }]]),
    })
    const view = render(<h.ChatView {...h.props} />)
    // The usage pill carries the compact total; cache hit stays dialog-only.
    const trigger = view.getByRole('button', { name: /用量 10\.1K tok/ })
    expect(trigger.textContent).toBe('用量 10.1K tok')
    expect(view.queryByRole('dialog')).toBeNull()
    fireEvent.click(trigger)
    const dialog = view.getByRole('dialog')
    expect(dialog.getAttribute('aria-label')).toBe('本轮用量')
    expect(dialog.firstChild?.textContent).toBe('本轮用量10,100 tok')
    expect(dialog.textContent).toContain('缓存命中49.4%')
    expect(dialog.textContent).toContain('未缓存输入5,060 tok')
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(view.queryByRole('dialog')).toBeNull()
    // The footer owns the usage disclosure alone: elapsed time stays on the
    // Turn-process control, and neither ttft nor decode throughput appears.
    const footer = view.container.querySelector<HTMLElement>('[data-turn-tail="1"]')!
    expect(within(footer).queryByRole('button', { name: /用时/ })).toBeNull()
    expect(turnProcessControl(view.container)?.textContent).toBe('已完成，用时 19秒')
    expect(view.queryByText(/速度 20 tok\/s|首 token/)).toBeNull()
  })

  it('withholds the usage-details trigger when turn usage is outside the window', () => {
    const settled: AssistantMessageNode = {
      kind: 'assistant', seq: 2, time: 2_000, turn: 1, step: 1, blocks: [{ kind: 'text', text: 'answer' }],
      timing: { stepStartTime: 1_000, firstTokenTime: 2_200, completedTime: 5_200 },
      usage: { outputTokens: 40 },
    }
    const h = makeHarness({
      nodes: [user(1, 'hi'), settled],
      turnTimings: new Map([[1, { startTime: 1_000, endTime: 20_000 }]]),
      turnEnds: new Map([[1, 20]]),
    })
    const view = render(<h.ChatView {...h.props} />)
    // With no usage in the window there is no usage pill to click; the elapsed
    // time stays on the Turn-process control.
    const footer = view.container.querySelector<HTMLElement>('[data-turn-tail="1"]')!
    expect(within(footer).queryByRole('button', { name: /用时/ })).toBeNull()
    expect(turnProcessControl(view.container)?.textContent).toBe('已完成，用时 19秒')
    expect(view.queryByRole('button', { name: /用量/ })).toBeNull()
  })

  it('withholds ttft and throughput while the turn is still running', () => {
    const settled: AssistantMessageNode = {
      kind: 'assistant', seq: 2, time: 2_000, turn: 1, step: 1, blocks: [{ kind: 'text', text: 'answer' }],
      timing: { stepStartTime: 1_000, firstTokenTime: 1_500, completedTime: 2_000 },
      usage: { outputTokens: 10 },
    }
    const h = makeHarness({
      nodes: [user(1, 'hi'), settled],
      turnTimings: new Map([[1, { startTime: 1_000 }]]),
      turnEnds: new Map(),
    }, { running: true })
    const view = render(<h.ChatView {...h.props} />)
    expect(view.queryByText(/首 token|tok\/s/)).toBeNull()
  })

  it('keeps only the latest turn tail actions permanently visible', () => {
    const h = makeHarness({
      nodes: [
        user(1, 'hi'),
        assistant(2, 'answer'),
        user(4, 'again'),
        assistant(5, 'later answer', 2),
      ],
      turnTimings: new Map([
        [1, { startTime: 1_000, endTime: 2_000 }],
        [2, { startTime: 4_000, endTime: 5_000 }],
      ]),
      turnEnds: new Map([[1, 3], [2, 6]]),
    })
    const view = render(<h.ChatView {...h.props} />)
    const tails = view.container.querySelectorAll('[data-turn-tail]')
    expect(new Map([...tails].map(tail => [
      tail.getAttribute('data-turn-tail'), tail.getAttribute('data-actions-reveal'),
    ]))).toEqual(new Map([['1', 'hover'], ['2', 'always']]))
    expect(view.container.querySelectorAll('[data-chat-flow-kind="user"]')).toHaveLength(2)
  })

  it('the run-time label is withheld when the turn start is outside the window', () => {
    const h = makeHarness({
      nodes: [assistant(16, 'tail without trigger')],
      turnEnds: new Map([[1, 16]]),
    })
    const view = render(<h.ChatView {...h.props} />)
    expect(view.queryByText(/用时/)).toBeNull()
  })

  it('enables fork only on the finalized assistant at the completed transcript tail', () => {
    const h = makeHarness({
      nodes: [user(1, 'question'), assistant(2, 'answer')],
      turnEnds: new Map([[1, 3]]),
    })
    const view = render(<h.ChatView {...h.props} />)
    // The user bubble offers no branch; the settled answer's is live.
    const buttons = view.getAllByRole('button', { name: '在新对话中分支' })
    expect(buttons).toHaveLength(1)
    expect(buttons[0]!.getAttribute('aria-disabled')).toBeNull()
    fireEvent.click(buttons[0]!)
    expect(h.forkAt.mock.calls).toEqual([[3]])
  })

  it('offers the branch even when the indexed Turn has a later steering Node', () => {
    // The branch action owns boundary resolution: the Host cuts at the turn/end seq, so a
    // later steering claim of the same Turn stays inside the parent's history window.
    const base = chatSnapshotFixture({
      nodes: [user(1, 'question'), assistant(2, 'answer')],
      turnEnds: new Map([[1, 4]]),
    })
    const chat = {
      ...base,
      locations: {
        getTurn: (turn: number) => turn === 1
          ? [...base.locations.getTurn(turn), 'fixture:steering:later']
          : base.locations.getTurn(turn),
        getStep: (turn: number, step: number) => base.locations.getStep(turn, step),
      },
    }
    const h = makeHarness({}, {}, chat)
    const view = render(<h.ChatView {...h.props} />)
    const branch = view.getByRole('button', { name: '在新对话中分支' })
    expect(branch.getAttribute('aria-disabled')).not.toBe('true')
    fireEvent.click(branch)
    expect(h.forkAt).toHaveBeenCalled()
  })


  it('keeps final content actions and branches at the Turn end when Tool and interrupted Think follow it', () => {
    const interruptedThink: AssistantMessageNode = {
      kind: 'assistant', seq: 4.1, time: 4_100, turn: 1, step: 2,
      blocks: [{ kind: 'reasoning', text: 'bad path' }], interrupted: true,
    }
    const h = makeHarness({
      nodes: [user(1, 'question'), assistant(2, 'answer'), toolResult(3, 'a'), interruptedThink],
      turnEnds: new Map([[1, 5]]),
    })
    const view = render(<h.ChatView {...h.props} />)
    expect(view.getAllByRole('button', { name: '复制' })).toHaveLength(2)
    const buttons = view.getAllByRole('button', { name: '在新对话中分支' })
    expect(buttons).toHaveLength(1)
    expect(buttons[0]!.getAttribute('aria-disabled')).toBeNull()
    fireEvent.click(buttons[0]!)
    expect(h.forkAt.mock.calls).toEqual([[5]])
  })

  it('disables fork and reveals the unavailable reason on an interrupted Turn', () => {
    const chat = chatSnapshotFixture({
      nodes: [user(1, 'question'), assistant(2, 'answer')],
      turnEnds: new Map([[1, 4]]),
      turnEndReasons: new Map([[1, { kind: 'interrupted' }]]),
    })
    const h = makeHarness({}, {}, chat)
    const view = render(<h.ChatView {...h.props} />)
    const branch = view.getByRole('button', { name: '在新对话中分支' })
    expect(branch.getAttribute('aria-disabled')).toBe('true')
    fireEvent.pointerDown(branch, { pointerType: 'touch' })
    fireEvent.click(branch)
    expect(h.forkAt).not.toHaveBeenCalled()
  })

  it('renders assistant Markdown across history, streaming, final, and interrupted states while user text stays literal', () => {
    const markdown = '# Rendered\n\n- **one**\n- `two`'
    const h = makeHarness({ nodes: [user(1, markdown), assistant(2, markdown)] })
    const view = render(<h.ChatView {...h.props} />)
    expect(view.container.querySelectorAll('h1')).toHaveLength(1)
    const literal = view.getByText((_content, element) => (
      element?.tagName === 'SPAN' && element.childElementCount === 0 && element.textContent === markdown
    ))
    expect(literal.querySelector('h1')).toBeNull()

    act(() => {
      h.setChat({ partial: { turn: 2, step: 1, blocks: [{ kind: 'text', text: markdown }] } })
    })
    expect(view.container.querySelectorAll('h1')).toHaveLength(2)
    expect(view.container.querySelector('[data-streaming="true"] h1')?.textContent).toBe('Rendered')

    act(() => {
      h.setChat({
        nodes: [user(1, markdown), assistant(2, markdown), assistant(3, markdown)],
        partial: null,
      })
    })
    expect(view.container.querySelectorAll('h1')).toHaveLength(2)
    expect(view.container.querySelector('[data-streaming="true"]')).toBeNull()

    act(() => {
      h.setChat({
        nodes: [
          user(1, markdown),
          assistant(2, markdown, 1, 1),
          { ...assistant(3, markdown, 1, 2), interrupted: true },
        ],
      })
    })
    expect(view.getByText('已停止')).toBeTruthy()
    expect(view.container.querySelectorAll('h1')).toHaveLength(2)
  })

  it('streaming partial frames update the tail without replacing a sibling Tool row', () => {
    const h = makeHarness({
      nodes: [user(1, 'q'), assistant(2, 'old answer'), toolResult(3, 'a')],
    })
    const view = render(<h.ChatView {...h.props} />)
    const tool = view.getByTestId('tool-seat-a')
    const beforeHtml = tool.innerHTML
    act(() => {
      h.setChat({ partial: { turn: 2, step: 1, blocks: [{ kind: 'text', text: 'streaming…' }] } })
    })
    act(() => {
      h.setChat({ partial: { turn: 2, step: 1, blocks: [{ kind: 'text', text: 'streaming… more' }] } })
    })
    expect(view.getByText('streaming… more')).toBeTruthy()
    expect(view.getByTestId('tool-seat-a')).toBe(tool)
    expect(tool.innerHTML).toBe(beforeHtml)
  })

  it('streaming leaves neighbor tool rows and history items at zero re-renders', () => {
    const h = makeHarness({
      nodes: [user(1, 'q'), assistant(2, 'old'), toolResult(3, 'a')],
    })
    // Count renderSlot invocations: the memo boundary holds when CallRow does
    // not re-render, so the row's renderSlot call count freezes during chunks.
    let rowRenders = 0
    h.setNodeRenderer((key, owner) => {
      if (key !== 'conversation.chat.node'
        || owner.node.kind !== 'tool-call') return null
      rowRenders += 1
      return <div data-testid="counting-row" />
    })
    const view = render(<h.ChatView {...h.props} />)
    expect(view.getByTestId('counting-row')).toBeTruthy()
    const afterMount = rowRenders
    act(() => {
      h.setChat({ partial: { turn: 2, step: 1, blocks: [{ kind: 'text', text: 'chunk1' }] } })
    })
    act(() => {
      h.setChat({ partial: { turn: 2, step: 1, blocks: [{ kind: 'text', text: 'chunk1 chunk2' }] } })
    })
    expect(rowRenders).toBe(afterMount)
  })

  it('hands running calls to a live Tool group', () => {
    const h = makeHarness({ runningCalls: [runningCall('r1')] }, { running: true })
    const view = render(<h.ChatView {...h.props} />)
    expect(view.getByTestId('tool-seat-r1')).toBeTruthy()
    expect(h.toolOwners[0]?.block).toMatchObject({ callId: 'r1', argsRaw: '{"command":"cmd-r1"}' })
  })

  it('keeps the Tool renderer mounted when a running call settles into log order', () => {
    const mounted = vi.fn()
    const unmounted = vi.fn()
    function StatefulToolNode({ node }: { readonly node: ChatNode<'tool-call'> }) {
      useEffect(() => {
        mounted()
        return () => { unmounted() }
      }, [])
      const root = node.data.root
      return (
        <div data-testid="stateful-tool" data-state={'kind' in root ? 'settled' : 'running'}>
          {root.callId}
        </div>
      )
    }

    const h = makeHarness({
      nodes: [user(1, 'q'), assistant(4, 'later')],
      runningCalls: [runningCall('r1')],
    }, { running: true })
    h.setNodeRenderer((key, owner, opts) => {
      const routed = owner
      return key === 'conversation.chat.node' && routed.node.kind === 'tool-call'
        ? <StatefulToolNode node={routed.node} />
        : opts.fallback ?? null
    })
    const view = render(<h.ChatView {...h.props} />)
    const tool = view.getByTestId('stateful-tool')
    const row = view.container.querySelector('[data-chat-flow-key="fixture:tool:r1"]')
    expect(tool.dataset.state).toBe('running')
    expect(mounted).toHaveBeenCalledTimes(1)

    act(() => {
      h.setChat({
        nodes: [user(1, 'q'), toolResult(3, 'r1'), assistant(4, 'later')],
        runningCalls: [],
      })
      h.setSession({ running: false })
    })

    expect(view.getByTestId('stateful-tool')).toBe(tool)
    expect(view.container.querySelector('[data-chat-flow-key="fixture:tool:r1"]')).toBe(row)
    expect(tool.dataset.state).toBe('settled')
    expect(mounted).toHaveBeenCalledTimes(1)
    expect(unmounted).not.toHaveBeenCalled()
  })

  it('the running clock anchors on the latest open Turn start and stays out of the live region', () => {
    const startTime = Date.now() - 125_000
    const trigger: UserMessageNode = { ...user(1, 'go'), time: startTime + 1 }
    const h = makeHarness(
      { nodes: [trigger, assistant(2, 'reading the workspace', 1, 1)], turnTimings: new Map([[1, { startTime }]]) },
      { running: true },
    )
    const view = render(<h.ChatView {...h.props} />)
    // Freshly mounted (as after a reload) yet already past the 2-minute mark;
    // the live region carries only the plain label, never the ticking text.
    const running = view.container.querySelector<HTMLElement>('[data-chat-running]')
    if (running === null) throw new Error('the running indicator is missing')
    const status = within(running).getByRole('status')
    expect(status.textContent).toBe('QiLin Super Agent...')
    expect(status.getAttribute('aria-live')).toBe('polite')
    const content = running.lastElementChild
    expect(content).not.toBe(status)
    expect(content?.textContent).toMatch(/^QiLin Super Agent，用时 2分\d{1,2}秒\.\.\.$/)
    // Steering entering the inbox neither resets nor blanks the anchored clock.
    act(() => {
      h.setSession({ inbox: testInboxView({ steering: [{
        id: 'steering-occurrence' as never,
        content: [{ type: 'text', text: 'also' }],
        role: 'user', source: { kind: 'user' },
      }] }) })
    })
    expect(running.lastElementChild?.textContent).toMatch(/^QiLin Super Agent，用时 2分\d{1,2}秒\.\.\.$/)
    expect(within(running).getByRole('status').textContent).toBe('QiLin Super Agent...')
  })

  it('a Turn whose start fell outside the window anchors the clock on its earliest loaded step', () => {
    const stepStart = Date.now() - 45_000
    const base = chatSnapshotFixture({ nodes: [user(1, 'go'), assistant(2, 'working', 1, 1)] })
    const turn = base.timeline.turns.get(1)
    if (turn === undefined) throw new Error('fixture lacks Turn 1')
    const step: StepLocation = {
      turn: 1, step: 1,
      start: { type: 'step/start', seq: SessionSeq(2), time: stepStart, data: { turn: 1, step: 1 } },
      end: undefined, status: 'closed',
      data: turn.data,
    }
    const h = makeHarness({}, { running: true }, {
      ...base,
      timeline: {
        turnOrder: [1],
        turns: new Map([[1, { ...turn, start: undefined, steps: [step] }]]),
      },
    })
    const view = render(<h.ChatView {...h.props} />)
    expect(view.container.querySelector('[data-chat-running] > :last-child')?.textContent)
      .toMatch(/^QiLin Super Agent，用时 \d+秒\.\.\.$/)
  })

  it('the clock drops back to the plain label once the latest Turn closes', () => {
    const startTime = Date.now() - 30_000
    const h = makeHarness(
      { nodes: [user(1, 'go'), assistant(2, 'working', 1, 1)], turnTimings: new Map([[1, { startTime }]]) },
      { running: true },
    )
    const view = render(<h.ChatView {...h.props} />)
    expect(view.container.querySelector('[data-chat-running] > :last-child')?.textContent)
      .toMatch(/^QiLin Super Agent，用时 \d+秒\.\.\.$/)
    act(() => { h.setChat({ turnEnds: new Map([[1, 3]]) }) })
    expect(view.container.querySelector('[data-chat-running] > :last-child')?.textContent).toBe('QiLin Super Agent...')
  })

  it('hands each ordered root call to the keyed business-node slot', () => {
    const block = toolResult(3, 'a')
    const h = makeHarness({ nodes: [block] })
    const calls: { key: string; owner: object; entryKey?: string }[] = []
    h.setNodeRenderer((key, owner, opts) => {
      calls.push({ key, owner, ...(opts.entryKey !== undefined ? { entryKey: opts.entryKey } : {}) })
      return opts.fallback ?? null
    })
    render(<h.ChatView {...h.props} />)
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({
      key: 'conversation.chat.node',
      owner: { node: { kind: 'tool-call' } },
      entryKey: 'tool-call',
    })
    const owner = calls[0]?.owner as RoutedChatNodeOwner
    expect((owner.node.data as { readonly root: ToolCallBlock }).root).toBe(block)
    expect(owner.openFile).not.toBe(h.openFile)
    owner.openFile('src/a.ts')
    expect(h.openFile).toHaveBeenCalledWith('src/a.ts')
    owner.inspectCall?.('a')
    expect(h.openTrajectory).toHaveBeenCalledWith('a')
  })

  it('shows a Host open refusal with the reason and retries the same path', async () => {
    const openFile = vi.fn<(path: string) => Promise<void>>()
      .mockRejectedValueOnce(new Error('xdg-open is not available'))
      .mockResolvedValueOnce(undefined)
    const h = makeHarness({ nodes: [toolResult(3, 'a')] })
    h.props.openFile = openFile
    render(<h.ChatView {...h.props} />)
    await act(async () => { h.toolOwners[0]!.openFile('src/a.ts') })
    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: '无法打开文件' })).toBeTruthy()
    })
    expect(screen.getByRole('dialog', { name: '无法打开文件' }).textContent).toContain('xdg-open is not available')
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '重试' })) })
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    expect(openFile).toHaveBeenCalledTimes(2)
    expect(openFile).toHaveBeenNthCalledWith(1, 'src/a.ts')
    expect(openFile).toHaveBeenNthCalledWith(2, 'src/a.ts')
  })

  it('keeps a non-Error Host refusal visible and dismisses it on cancel', async () => {
    const openFile = vi.fn<(path: string) => Promise<void>>()
      .mockRejectedValueOnce('permission denied')
    const h = makeHarness({ nodes: [toolResult(3, 'a')] })
    h.props.openFile = openFile
    render(<h.ChatView {...h.props} />)
    await act(async () => { h.toolOwners[0]!.openFile('notes.md') })
    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: '无法打开文件' }).textContent).toContain('permission denied')
    })
    fireEvent.click(screen.getByRole('button', { name: '取消' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(openFile).toHaveBeenCalledTimes(1)
  })

  it('substitutes the unknown-open copy when the Host refusal has no text', async () => {
    const openFile = vi.fn<(path: string) => Promise<void>>()
      .mockRejectedValueOnce(new Error(''))
    const h = makeHarness({ nodes: [toolResult(3, 'a')] })
    h.props.openFile = openFile
    render(<h.ChatView {...h.props} />)
    await act(async () => { h.toolOwners[0]!.openFile('empty.ts') })
    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: '无法打开文件' }).textContent).toContain('无法打开此文件')
    })
  })

  it('ignores a Host refusal that settles after the dialog is dismissed', async () => {
    let rejectRetry!: (error: unknown) => void
    const openFile = vi.fn<(path: string) => Promise<void>>()
      .mockRejectedValueOnce(new Error('first refusal'))
      .mockImplementationOnce(() => new Promise<void>((_resolve, reject) => {
        rejectRetry = reject
      }))
    const h = makeHarness({ nodes: [toolResult(3, 'a')] })
    h.props.openFile = openFile
    render(<h.ChatView {...h.props} />)
    await act(async () => { h.toolOwners[0]!.openFile('src/a.ts') })
    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: '无法打开文件' }).textContent).toContain('first refusal')
    })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '重试' })) })
    fireEvent.click(screen.getByRole('button', { name: '取消' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    await act(async () => { rejectRetry(new Error('late refusal')) })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('ignores a Host open that succeeds after the dialog is dismissed', async () => {
    let resolveRetry!: () => void
    const openFile = vi.fn<(path: string) => Promise<void>>()
      .mockRejectedValueOnce(new Error('first refusal'))
      .mockImplementationOnce(() => new Promise<void>((resolve) => {
        resolveRetry = () => { resolve() }
      }))
    const h = makeHarness({ nodes: [toolResult(3, 'a')] })
    h.props.openFile = openFile
    render(<h.ChatView {...h.props} />)
    await act(async () => { h.toolOwners[0]!.openFile('src/a.ts') })
    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: '无法打开文件' }).textContent).toContain('first refusal')
    })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '重试' })) })
    fireEvent.click(screen.getByRole('button', { name: '取消' }))
    await act(async () => { resolveRetry() })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('prepend preserves a semantic row; a trailing user node force-scrolls', () => {
    const h = makeHarness(
      { nodes: [user(5, 'later'), assistant(6, 'a')] },
      { hasMore: true },
    )
    const view = render(<h.ChatView {...h.props} />)
    const scroller = view.container.querySelector('[data-chat-flow]')!.parentElement as HTMLDivElement
    // jsdom has no layout: fake the metrics the anchor math reads.
    Object.defineProperty(scroller, 'scrollHeight', { value: 1000, writable: true })
    Object.defineProperty(scroller, 'clientHeight', { value: 400, writable: true })
    const anchored = view.container.querySelector('[data-chat-flow-key="fixture:user:5"]') as HTMLDivElement
    let anchoredTop = 100
    vi.spyOn(anchored, 'getBoundingClientRect').mockImplementation(
      () => ({ top: anchoredTop, bottom: anchoredTop + 40 } as DOMRect),
    )
    readerScroll(scroller, 80)
    // Arm the paging anchor, then deliver an older page (head seq decreases).
    fireEvent.click(view.getByText('加载更早'))
    Object.defineProperty(scroller, 'scrollHeight', { value: 1600, writable: true })
    anchoredTop = 700
    act(() => {
      h.setChat({ nodes: [user(1, 'old'), assistant(2, 'b'), user(5, 'later'), assistant(6, 'a')] })
    })
    expect(scroller.scrollTop).toBe(680) // reader offset 80 + the anchored row's 600px shift
    // A new trailing user bubble (own words) force-scrolls to the bottom.
    act(() => {
      h.setChat({
        nodes: [user(1, 'old'), assistant(2, 'b'), user(5, 'later'), assistant(6, 'a'), user(9, 'mine')],
      })
    })
    expect(scroller.scrollTop).toBe(1200)
  })

  it('back-to-bottom cancels an in-flight paging anchor', () => {
    const h = makeHarness({ nodes: [user(9, 'late')] }, { hasMore: true })
    const view = render(<h.ChatView {...h.props} />)
    const scroller = view.container.querySelector('[data-chat-flow]')!.parentElement as HTMLDivElement
    Object.defineProperty(scroller, 'scrollHeight', { value: 800, writable: true })
    Object.defineProperty(scroller, 'clientHeight', { value: 200, writable: true })
    readerScroll(scroller, 50)
    fireEvent.click(view.getByText('加载更早'))
    fireEvent.click(view.getByLabelText('回到底部'))
    Object.defineProperty(scroller, 'scrollHeight', { value: 1_300, writable: true })
    act(() => { h.setChat({ nodes: [assistant(2, 'older'), user(9, 'late')] }) })
    expect(scroller.scrollTop).toBe(1_100)
    expect(h.chatScroll.read()).toBeNull()
  })

  it('scrolling away disables follow and shows the back-to-bottom button; clicking returns', () => {
    const h = makeHarness({ nodes: [user(1, 'q'), assistant(2, 'a')] })
    const view = render(<h.ChatView {...h.props} />)
    const scroller = view.container.querySelector('[data-chat-flow]')!.parentElement as HTMLDivElement
    Object.defineProperty(scroller, 'scrollHeight', { value: 1000, writable: true })
    Object.defineProperty(scroller, 'clientHeight', { value: 300, writable: true })
    readerScroll(scroller, 100) // far from bottom
    const backButton = view.getByLabelText('回到底部')
    expect(backButton).toBeTruthy()
    expect(view.container.querySelector('[data-chat-following-tail]')).toBeNull()
    // Streaming growth must NOT drag a scrolled-away reader down.
    act(() => {
      h.setChat({ partial: { turn: 1, step: 1, blocks: [{ kind: 'text', text: 'grow' }] } })
    })
    expect(scroller.scrollTop).toBe(100)
    fireEvent.click(backButton)
    expect(scroller.scrollTop).toBe(700)
    expect(view.container.querySelector('[data-chat-following-tail]')).not.toBeNull()
    // At the bottom again: follow re-arms and the button unmounts.
    expect(view.queryByLabelText('回到底部')).toBeNull()
  })

  it('keeps following when a stream-finalization shrink clamp delivers its scroll', () => {
    const h = makeHarness({ nodes: [user(1, 'q'), assistant(2, 'a')] })
    const view = render(<h.ChatView {...h.props} />)
    const scroller = view.container.querySelector('[class*="scroll"]') as HTMLDivElement
    const metrics = installScrollMetrics(scroller, 1_000, 300)
    scroller.scrollTop = 700
    fireEvent.scroll(scroller)

    // Stream finalization shrinks the column: the browser clamps the pinned
    // position onto the new floor and delivers a scroll event. The clamp
    // lands exactly on the ledger's floor min, so it is not reader input.
    metrics.setLayout(800, 700)
    fireEvent.scroll(scroller)
    fireEvent(scroller, new Event('scrollend'))
    expect(scroller.scrollTop).toBe(500)
    expect(view.queryByLabelText('回到底部')).toBeNull()
    expect(h.chatScroll.read()).toBeNull()

    metrics.setHeight(1_200)
    act(() => { h.setSession({ running: true }) })
    expect(scroller.scrollTop).toBe(900)
  })

  it('keeps following when a shrink clamp regrows before scrollend', () => {
    const h = makeHarness({ nodes: [user(1, 'q'), assistant(2, 'a')] })
    const view = render(<h.ChatView {...h.props} />)
    const scroller = view.container.querySelector('[class*="scroll"]') as HTMLDivElement
    const metrics = installScrollMetrics(scroller, 1_000, 300)
    scroller.scrollTop = 700
    fireEvent.scroll(scroller)
    fireEvent(scroller, new Event('scrollend'))

    metrics.setLayout(800, 700)
    fireEvent.scroll(scroller)
    metrics.setHeight(962)
    act(() => { h.setSession({ running: true }) })
    fireEvent(scroller, new Event('scrollend'))

    expect(scroller.scrollTop).toBe(662)
    expect(view.queryByLabelText('回到底部')).toBeNull()
    expect(h.chatScroll.read()).toBeNull()
  })

  it('settles pinned deliveries before observer growth without reading row geometry', () => {
    let notify: (() => void) | undefined
    class ResizeObserverStub {
      constructor(callback: ResizeObserverCallback) {
        notify = () => { callback([], this as unknown as ResizeObserver) }
      }

      observe = vi.fn()
      disconnect = vi.fn()
    }
    vi.stubGlobal('ResizeObserver', ResizeObserverStub)
    const h = makeHarness({ nodes: [user(1, 'q'), assistant(2, 'a')] })
    const view = render(<h.ChatView {...h.props} />)
    const scroller = view.container.querySelector('[class*="scroll"]') as HTMLDivElement
    const metrics = installScrollMetrics(scroller, 9_931, 300)
    expect(notify).toBeDefined()
    scroller.scrollTop = 9_631
    fireEvent.scroll(scroller)
    fireEvent(scroller, new Event('scrollend'))
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    rect.mockClear()
    try {
      metrics.setLayout(9_918, 9_631)
      fireEvent.scroll(scroller)
      metrics.setHeight(10_013)
      act(() => { notify?.() })
      expect(scroller.scrollTop).toBe(9_713)
      fireEvent.scroll(scroller)
      metrics.setHeight(10_093)
      act(() => { notify?.() })
      expect(scroller.scrollTop).toBe(9_793)
      expect(rect).not.toHaveBeenCalled()
      expect(h.chatScroll.read()).toBeNull()
    } finally {
      rect.mockRestore()
    }
  })

  it('lets small reader movements accumulate past the follow threshold during growth', () => {
    let notify: (() => void) | undefined
    class ResizeObserverStub {
      constructor(callback: ResizeObserverCallback) {
        notify = () => { callback([], this as unknown as ResizeObserver) }
      }

      observe = vi.fn()
      disconnect = vi.fn()
    }
    vi.stubGlobal('ResizeObserver', ResizeObserverStub)
    const h = makeHarness({ nodes: [user(1, 'q'), assistant(2, 'a')] })
    const view = render(<h.ChatView {...h.props} />)
    const scroller = view.container.querySelector('[class*="scroll"]') as HTMLDivElement
    const metrics = installScrollMetrics(scroller, 1_000, 300)
    expect(notify).toBeDefined()
    scroller.scrollTop = 700
    fireEvent.scroll(scroller)
    fireEvent(scroller, new Event('scrollend'))
    scroller.scrollTop = 690
    fireEvent.scroll(scroller)
    metrics.setHeight(1_020)
    act(() => { notify?.() })
    expect(scroller.scrollTop).toBe(690)
    scroller.scrollTop = 680
    fireEvent.scroll(scroller)
    fireEvent(scroller, new Event('scrollend'))
    expect(view.getByLabelText('回到底部')).toBeTruthy()
    metrics.setHeight(1_040)
    act(() => { notify?.() })
    expect(scroller.scrollTop).toBe(680)
  })

  it('clears an away sample when a back-to-bottom delivery restores pinned ownership', () => {
    const h = makeHarness({ nodes: [user(1, 'q'), assistant(2, 'a')] })
    const view = render(<h.ChatView {...h.props} />)
    const scroller = view.container.querySelector('[class*="scroll"]') as HTMLDivElement
    const metrics = installScrollMetrics(scroller, 1_000, 300)
    scroller.scrollTop = 700
    fireEvent.scroll(scroller)
    scroller.scrollTop = 500
    fireEvent.scroll(scroller)
    fireEvent(scroller, new Event('scrollend'))
    scroller.scrollTop = 400
    fireEvent.scroll(scroller)
    fireEvent.click(view.getByLabelText('回到底部'))
    fireEvent.scroll(scroller)
    metrics.setHeight(1_200)
    act(() => { h.setSession({ running: true }) })
    expect(scroller.scrollTop).toBe(900)
    expect(h.chatScroll.read()).toBeNull()
  })

  it('samples away-reader geometry on the interval or scrollend and cancels it on unmount', () => {
    vi.useFakeTimers()
    try {
      const h = makeHarness({ nodes: [user(1, 'q'), assistant(2, 'a')] })
      const view = render(<h.ChatView {...h.props} />)
      const scroller = view.container.querySelector('[class*="scroll"]') as HTMLDivElement
      installScrollMetrics(scroller, 1_000, 300)
      scroller.scrollTop = 700
      fireEvent.scroll(scroller)
      scroller.scrollTop = 500
      fireEvent.scroll(scroller)
      fireEvent(scroller, new Event('scrollend'))
      expect(view.getByLabelText('回到底部')).toBeTruthy()
      const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      try {
        act(() => { vi.advanceTimersByTime(500) })
        rect.mockClear()
        scroller.scrollTop = 400
        fireEvent.scroll(scroller)
        scroller.scrollTop = 300
        fireEvent.scroll(scroller)
        act(() => { vi.advanceTimersByTime(499) })
        expect(rect).not.toHaveBeenCalled()
        act(() => { vi.advanceTimersByTime(1) })
        expect(rect).toHaveBeenCalled()
        rect.mockClear()
        scroller.scrollTop = 200
        fireEvent.scroll(scroller)
        expect(rect).not.toHaveBeenCalled()
        fireEvent(scroller, new Event('scrollend'))
        expect(rect).toHaveBeenCalled()
        scroller.scrollTop = 100
        fireEvent.scroll(scroller)
        view.unmount()
        rect.mockClear()
        act(() => { vi.advanceTimersByTime(500) })
        expect(rect).not.toHaveBeenCalled()
      } finally {
        rect.mockRestore()
      }
    } finally {
      vi.useRealTimers()
    }
  })

  it('uses the last delivered top when compositor scrolling precedes scroll delivery', () => {
    const h = makeHarness({ nodes: [user(1, 'q'), assistant(2, 'a')] })
    const view = render(<h.ChatView {...h.props} />)
    const scroller = view.container.querySelector('[class*="scroll"]') as HTMLDivElement
    installScrollMetrics(scroller, 1_000, 300)
    scroller.scrollTop = 700
    fireEvent.scroll(scroller)

    // Chromium advances compositor geometry before delivering the event:
    // attribution must compare against the observed-top ledger, never a
    // baseline sampled from already-moved raw geometry.
    scroller.scrollTop = 500
    fireEvent.scroll(scroller)
    fireEvent(scroller, new Event('scrollend'))
    expect(view.getByLabelText('回到底部')).toBeTruthy()
  })

  it('one ResizeObserver owns pinned dynamic-height follow and ignores growth while away', () => {
    let notify: (() => void) | undefined
    const observe = vi.fn<(element: Element) => void>()
    class ResizeObserverStub {
      constructor(callback: ResizeObserverCallback) {
        notify = () => { callback([], this as unknown as ResizeObserver) }
      }

      observe = observe
      disconnect = vi.fn()
    }
    vi.stubGlobal('ResizeObserver', ResizeObserverStub)
    const h = makeHarness({ nodes: [user(1, 'q'), assistant(2, 'a')] })
    const view = render(<h.ChatView {...h.props} />)
    const scroller = view.container.querySelector('[data-chat-flow]')!.parentElement as HTMLDivElement
    Object.defineProperty(scroller, 'scrollHeight', { value: 1_000, writable: true })
    Object.defineProperty(scroller, 'clientHeight', { value: 300, writable: true })
    scroller.scrollTop = 700
    fireEvent.scroll(scroller)
    fireEvent(scroller, new Event('scrollend'))
    Object.defineProperty(scroller, 'scrollHeight', { value: 1_200, writable: true })
    act(() => { notify?.() })
    expect(scroller.scrollTop).toBe(900)
    readerScroll(scroller, 200)
    Object.defineProperty(scroller, 'scrollHeight', { value: 1_400, writable: true })
    act(() => { notify?.() })
    expect(scroller.scrollTop).toBe(200)
    expect(observe.mock.calls.map(([element]) => element)).toEqual([
      view.container.querySelector('[data-chat-flow]'), scroller,
    ])
  })

  it('restores the reader row when a layout change moves it while away from the tail', () => {
    let notify: (() => void) | undefined
    class ResizeObserverStub {
      constructor(callback: ResizeObserverCallback) {
        notify = () => { callback([], this) }
      }

      observe = vi.fn()
      unobserve = vi.fn()
      disconnect = vi.fn()
    }
    vi.stubGlobal('ResizeObserver', ResizeObserverStub)
    const h = makeHarness({ nodes: [user(1, 'q'), assistant(2, 'a')] })
    const view = render(<h.ChatView {...h.props} />)
    const scroller = view.container.querySelector('[data-chat-flow]')!.parentElement as HTMLDivElement
    installScrollMetrics(scroller, 1_000, 300)
    const row = view.container.querySelector<HTMLElement>('[data-chat-flow-key]')!
    let rowTop = 120
    vi.spyOn(row, 'getBoundingClientRect').mockImplementation(
      () => ({ top: rowTop, bottom: rowTop + 40 } as DOMRect),
    )
    vi.spyOn(scroller, 'getBoundingClientRect').mockImplementation(
      () => ({ top: 0, bottom: 300 } as DOMRect),
    )
    readerScroll(scroller, 200)

    // A sidebar reflow rewraps the rows above the sampled one and slides it down.
    rowTop = 300
    act(() => { notify?.() })

    expect(scroller.scrollTop).toBe(380)
    expect(h.chatScroll.read()?.anchorKey).toBe(row.dataset.chatAnchorKey)
  })

  it('pinned dynamic-height updates select the latest Turn without reading row geometry', async () => {
    let notify: (() => void) | undefined
    let nextFrame = 0
    const frames = new Map<number, FrameRequestCallback>()
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      nextFrame += 1
      frames.set(nextFrame, callback)
      return nextFrame
    })
    vi.stubGlobal('cancelAnimationFrame', (id: number) => { frames.delete(id) })
    const RailObserver = ResizeObserver
    class ResizeObserverStub extends RailObserver {
      private readonly onResize: () => void

      constructor(callback: ResizeObserverCallback) {
        super(callback)
        this.onResize = () => { callback([], this) }
      }

      override observe(element: Element): void {
        super.observe(element)
        if (element.closest('nav') === null) notify = this.onResize
      }
    }
    vi.stubGlobal('ResizeObserver', ResizeObserverStub)
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockReturnValue({ top: 0, bottom: 40 } as DOMRect)
    const h = makeHarness({
      nodes: [
        userInTurn(1, 'first', 1), assistant(2, 'first answer', 1),
        userInTurn(4, 'second', 2), assistant(5, 'second answer', 2),
      ],
      turnEnds: new Map([[1, 3], [2, 6]]),
    })
    const view = render(<h.ChatView {...h.props} />)
    await view.findByRole('button', { name: '跳转到第 2 轮' })
    const scroller = view.container.querySelector('[data-chat-flow]')!.parentElement as HTMLDivElement
    const metrics = installScrollMetrics(scroller, 1_000, 300)
    scroller.scrollTop = 700
    act(() => {
      const pending = [...frames.values()]
      frames.clear()
      for (const callback of pending) callback(0)
    })
    rect.mockClear()

    metrics.setHeight(1_200)
    act(() => { notify?.() })
    act(() => {
      const pending = [...frames.values()]
      frames.clear()
      for (const callback of pending) callback(0)
    })

    expect(scroller.scrollTop).toBe(900)
    expect(view.getByRole('button', { name: '跳转到第 2 轮' }).getAttribute('aria-current')).toBe('true')
    expect(rect).not.toHaveBeenCalled()
  })

  it('entering the at-bottom threshold does not snap the remaining scroll distance', () => {
    const h = makeHarness({ nodes: [user(1, 'q'), assistant(2, 'a')] })
    const view = render(<h.ChatView {...h.props} />)
    const scroller = view.container.querySelector('[class*="scroll"]') as HTMLDivElement
    Object.defineProperty(scroller, 'scrollHeight', { value: 1000, writable: true })
    Object.defineProperty(scroller, 'clientHeight', { value: 300, writable: true })
    // Inside FOLLOW_THRESHOLD (24) but not flush with the floor — the chrome
    // re-render from setAtBottom must not force scrollTop to scrollHeight.
    readerScroll(scroller, 690) // distance-to-bottom = 10
    expect(view.queryByLabelText('回到底部')).toBeNull()
    expect(scroller.scrollTop).toBe(690)
  })

  it('under data-conversation-scroll, bottom-follow targets the host scrollport', () => {
    const host = document.createElement('div')
    host.setAttribute('data-conversation-scroll', '')
    Object.defineProperty(host, 'scrollHeight', { value: 2000, writable: true, configurable: true })
    Object.defineProperty(host, 'clientHeight', { value: 500, writable: true, configurable: true })
    Object.defineProperty(host, 'scrollTop', { value: 0, writable: true, configurable: true })
    document.body.appendChild(host)
    try {
      const h = makeHarness({ nodes: [user(1, 'q'), assistant(2, 'a')] })
      const view = render(<h.ChatView {...h.props} />, { container: host })
      // Open jump uses the host, not the local .scroll node.
      expect(host.scrollTop).toBe(1500)
      readerScroll(host, 100)
      expect(view.getByLabelText('回到底部')).toBeTruthy()
      fireEvent.click(view.getByLabelText('回到底部'))
      expect(host.scrollTop).toBe(1500)
    } finally {
      host.remove()
    }
  })

  it('a remount restores the saved semantic row after width reflow', () => {
    const host = document.createElement('div')
    host.setAttribute('data-conversation-scroll', '')
    Object.defineProperty(host, 'scrollHeight', { value: 2000, writable: true, configurable: true })
    Object.defineProperty(host, 'clientHeight', { value: 500, writable: true, configurable: true })
    Object.defineProperty(host, 'scrollTop', { value: 0, writable: true, configurable: true })
    document.body.appendChild(host)
    let anchorOffset = 180
    vi.spyOn(host, 'getBoundingClientRect').mockImplementation(
      () => ({ top: 0, bottom: 500 } as DOMRect),
    )
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.dataset.chatAnchorKey === 'fixture:user:1') {
        const anchorTop = anchorOffset - host.scrollTop
        return { top: anchorTop, bottom: anchorTop + 40 } as DOMRect
      }
      return { top: 0, bottom: 40 } as DOMRect
    })
    try {
      const h = makeHarness({ nodes: [user(1, 'q'), assistant(2, 'a')] })
      // Fresh open (nothing saved): the bottom jump stands.
      const view = render(<h.ChatView {...h.props} />, { container: host })
      expect(host.scrollTop).toBe(1500)
      // Reader scrolls up; the position is recorded continuously.
      readerScroll(host, 100)
      // View-tab switch away and back: the view unmounts, then remounts.
      view.rerender(<div />)
      anchorOffset = 660
      host.scrollTop = 0
      view.rerender(<h.ChatView {...h.props} />)
      expect(host.scrollTop).toBe(580)
      // The restored position is above the floor: follow stays disarmed.
      expect(view.getByLabelText('回到底部')).toBeTruthy()
    } finally {
      rect.mockRestore()
      host.remove()
    }
  })

  it('normalizes a semantic restore clamped to the bottom before an immediate remount', () => {
    const host = document.createElement('div')
    host.setAttribute('data-conversation-scroll', '')
    Object.defineProperty(host, 'scrollHeight', { value: 2_000, writable: true, configurable: true })
    Object.defineProperty(host, 'clientHeight', { value: 500, writable: true, configurable: true })
    let scrollTop = 0
    Object.defineProperty(host, 'scrollTop', {
      configurable: true,
      get: () => scrollTop,
      set: (value: number) => { scrollTop = Math.min(value, 1_500) },
    })
    document.body.appendChild(host)
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.dataset.chatAnchorKey === 'fixture:user:1') {
        const top = 1_700 - host.scrollTop
        return { top, bottom: top + 40 } as DOMRect
      }
      return { top: 0, bottom: 500 } as DOMRect
    })
    try {
      const h = makeHarness({ nodes: [user(1, 'q'), assistant(2, 'a')] })
      h.chatScroll.save({ anchorKey: 'fixture:user:1', anchorTop: 80, scrollTop: 1_400 })
      const view = render(<h.ChatView {...h.props} />, { container: host })
      expect(host.scrollTop).toBe(1_500)
      expect(h.chatScroll.read()).toBeNull()
      view.rerender(<div />)
      host.scrollTop = 0
      view.rerender(<h.ChatView {...h.props} />)
      expect(host.scrollTop).toBe(1_500)
    } finally {
      rect.mockRestore()
      host.remove()
    }
  })

  it('a remount while pinned to the bottom keeps the bottom jump', () => {
    const host = document.createElement('div')
    host.setAttribute('data-conversation-scroll', '')
    Object.defineProperty(host, 'scrollHeight', { value: 2000, writable: true, configurable: true })
    Object.defineProperty(host, 'clientHeight', { value: 500, writable: true, configurable: true })
    Object.defineProperty(host, 'scrollTop', { value: 0, writable: true, configurable: true })
    document.body.appendChild(host)
    try {
      const h = makeHarness({ nodes: [user(1, 'q'), assistant(2, 'a')] })
      const view = render(<h.ChatView {...h.props} />, { container: host })
      // At the bottom: the scroll event records the pinned state (null).
      fireEvent.scroll(host)
      expect(h.chatScroll.read()).toBeNull()
      view.rerender(<div />)
      host.scrollTop = 0
      view.rerender(<h.ChatView {...h.props} />)
      expect(host.scrollTop).toBe(1500)
    } finally {
      host.remove()
    }
  })

  it('paging button loads older and shows its busy label', () => {
    const h = makeHarness({ nodes: [user(5, 'later')] }, { hasMore: true })
    const view = render(<h.ChatView {...h.props} />)
    fireEvent.click(view.getByText('加载更早'))
    expect(h.loadOlder).toHaveBeenCalledTimes(1)
    act(() => { h.setSession({ loadingOlder: true }) })
    expect(view.getByText('加载中…')).toBeTruthy()
  })

  it('shows open error and loading states', () => {
    const h = makeHarness({}, {
      openState: 'error',
      openError: { code: 'gateway/internal', message: 'boom' } as never,
    })
    const view = render(<h.ChatView {...h.props} />)
    expect(view.getByText(/历史加载失败：boom/)).toBeTruthy()
    const loading = makeHarness({}, { openState: 'loading' })
    const lv = render(<loading.ChatView {...loading.props} />)
    expect(lv.getByText('载入历史…')).toBeTruthy()
  })

  it('renders command nodes as durable rows: settled text, error state, executing spinner, run-less soft-fall', () => {
    // Settled success: the bare command name is the title, the outcome text
    // the summary — neither the dispatched `/` nor its arguments reach the row
    // (the settlement text already says what the command did).
    const settled = makeHarness({ nodes: [user(1, 'hi'), command({ args: ' now' })] })
    const view = render(<settled.ChatView {...settled.props} />)
    expect(view.getByText('plan')).toBeTruthy()
    expect(view.queryByText('/plan')).toBeNull()
    expect(view.queryByText('/plan now')).toBeNull()
    expect(view.getByText('已进入 plan mode')).toBeTruthy()

    // Error outcome flips the row state; a text-less error gets the default copy.
    const failed = makeHarness({
      nodes: [command({ seq: 6, commandId: 'cmd-2' as CommandNode['commandId'], outcome: { kind: 'error' } })],
    })
    const fv = render(<failed.ChatView {...failed.props} />)
    expect(fv.container.querySelector('[data-state="error"]')).not.toBeNull()
    expect(fv.getByText('指令失败')).toBeTruthy()
    expect(fv.getByText('失败')).toBeTruthy()

    // Still executing: running state with the executing copy.
    const executing = makeHarness({
      nodes: [command({ seq: 7, commandId: 'cmd-3' as CommandNode['commandId'], outcome: null })],
    })
    const xv = render(<executing.ChatView {...executing.props} />)
    expect(xv.container.querySelector('[data-state="running"]')).not.toBeNull()
    expect(xv.getByText('执行中…')).toBeTruthy()
    expect(xv.getByText('运行中')).toBeTruthy()

    // Cross-window soft-fall (run page truncated): generic title, outcome preserved.
    const orphan = makeHarness({
      nodes: [command({ seq: 8, commandId: 'cmd-4' as CommandNode['commandId'], name: null, args: null, outcome: { kind: 'success' } })],
    })
    const ov = render(<orphan.ChatView {...orphan.props} />)
    expect(ov.getByText('指令')).toBeTruthy()
    expect(ov.getByText('已完成')).toBeTruthy()
  })

  it('renders /compact as one stateful disclosure from running through completion', () => {
    const running = command({
      commandId: 'cmd-compact' as CommandNode['commandId'],
      name: 'compact',
      outcome: null,
    })
    const h = makeHarness({ nodes: [running] })
    const view = render(<h.ChatView {...h.props} />)
    expect(view.getByText('正在压缩…')).toBeTruthy()
    expect(view.container.querySelector('[data-state="running"]')).not.toBeNull()

    act(() => {
      h.setChat({
        nodes: [{
          ...running,
          outcome: {
            kind: 'success',
            text: 'Compacted 16 history items (~11309 tokens).',
            sourceEventSeq: 7,
          },
        }, compaction()],
      })
    })

    expect(view.queryByText('正在压缩…')).toBeNull()
    expect(view.queryByText('上下文已压缩')).toBeNull()
    expect(view.getByText('已压缩 16 条历史记录（约 11309 tokens）')).toBeTruthy()
    const row = view.getByRole('button', { name: /compact/ })
    expect(row.getAttribute('aria-expanded')).toBe('false')
    expect(row.querySelector('[data-compaction-icon="context"]')).not.toBeNull()
    expect(row.querySelector('[data-compaction-disclosure="collapsed"]')).not.toBeNull()
    expect(view.queryByText('保留的事实。')).toBeNull()
    fireEvent.click(row)
    expect(row.getAttribute('aria-expanded')).toBe('true')
    expect(row.querySelector('[data-compaction-disclosure="expanded"]')).not.toBeNull()
    expect(view.getByRole('heading', { name: '压缩摘要' })).toBeTruthy()
  })

  it('keeps /compact no-history and error settlements on the generic command row', () => {
    const noHistory = makeHarness({
      nodes: [command({
        name: 'compact',
        outcome: { kind: 'success', text: 'No compactable history yet.' },
      })],
    })
    const noHistoryView = render(<noHistory.ChatView {...noHistory.props} />)
    expect(noHistoryView.getByText('No compactable history yet.')).toBeTruthy()
    expect(noHistoryView.queryByRole('button')).toBeNull()

    const failed = makeHarness({
      nodes: [command({
        commandId: 'cmd-compact-failed' as CommandNode['commandId'],
        name: 'compact',
        outcome: { kind: 'error', text: 'Compaction cancelled.' },
      })],
    })
    const failedView = render(<failed.ChatView {...failed.props} />)
    expect(failedView.getByText('Compaction cancelled.')).toBeTruthy()
    expect(failedView.container.querySelector('[data-state="error"]')).not.toBeNull()
  })

  it('a local submission echo supersedes away reading and follows the tail', () => {
    const h = makeHarness({ nodes: [user(1, 'q'), assistant(2, 'a')] })
    const view = render(<h.ChatView {...h.props} />)
    const scroller = view.container.querySelector('[data-chat-flow]')!.parentElement as HTMLDivElement
    installScrollMetrics(scroller, 1_000, 300)
    readerScroll(scroller, 400)
    expect(view.getByLabelText('回到底部')).toBeTruthy()

    act(() => {
      h.setSession({
        inbox: testInboxView({
          admitting: [{
            requestId: 'req-late' as never, placement: 'queued',
            time: 6_000, text: '再补一句', attachments: [],
          }],
          latestLocalChat: { requestId: 'req-late' as never, steers: false },
        }),
      })
    })

    expect(view.getByText('再补一句')).toBeTruthy()
    expect(scroller.scrollTop).toBe(700)
    expect(view.queryByLabelText('回到底部')).toBeNull()
    expect(h.chatScroll.read()).toBeNull()
  })

  it('processes a session commit only after the pending reader sample settles', () => {
    vi.useFakeTimers()
    try {
      const h = makeHarness({ nodes: [user(1, 'q'), assistant(2, 'a')] })
      const view = render(<h.ChatView {...h.props} />)
      const scroller = view.container.querySelector('[data-chat-flow]')!.parentElement as HTMLDivElement
      installScrollMetrics(scroller, 1_000, 300)
      readerScroll(scroller, 400)

      // A layout-attributed move arms a new sample; the running flip commits
      // while it is pending, so scroll policy must defer to the settled read.
      scroller.scrollTop = 350
      fireEvent.scroll(scroller)
      act(() => { h.setSession({ running: true }) })
      expect(scroller.scrollTop).toBe(350)
      expect(view.getByLabelText('回到底部')).toBeTruthy()

      fireEvent(scroller, new Event('scrollend'))
      expect(view.getByLabelText('回到底部')).toBeTruthy()
      expect(h.chatScroll.read()?.scrollTop).toBe(350)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('single Turn process group', () => {
  /** One stopped Turn whose two Steps each carry reasoning, prose, and a call. */
  function stoppedTurn() {
    const base = chatSnapshotFixture({
      nodes: [
        userInTurn(1, 'go', 1),
        assistant(2, 'reading files', 1, 1),
        toolResult(3, 'a', 'read'),
        reasoningAssistant(4, 'plan b', 1, 2),
        toolResult(5, 'b', 'bash'),
      ],
      turnTimings: new Map([[1, { startTime: 0 }]]),
      turnEnds: new Map([[1, 6]]),
    })
    const location = base.timeline.turns.get(1)!
    // Node Locations share this object with the timeline, so patching the end
    // reason in place reaches both readers.
    Reflect.set(location.end!.data, 'reason', { kind: 'aborted', reason: { kind: 'user' } })
    const builder = new ChatSnapshotBuilder()
    const groups = new ConversationGroupStore<ProcessGroupData>()
    const state = new ProcessState()
    const grouped = installGroupedSnapshot(builder, state, groups, base)
    const h = makeHarness({ chat: grouped }, { running: false })
    h.setGrouped(groups)
    return { h }
  }

  it('keeps a stopped multi-Step Turn visible behind one summary header', () => {
    const { h } = stoppedTurn()
    const view = render(<h.ChatView {...h.props} />)
    // (a) One group per Turn however many Steps the Turn produced.
    const roots = [...view.container.querySelectorAll<HTMLElement>('[data-chat-group-key]')]
    expect(roots).toHaveLength(1)
    const members = [...roots[0]!.querySelectorAll<HTMLElement>('[data-chat-flow-kind]')]
    expect(members.map(row => row.dataset.chatFlowKind))
      .toEqual(['assistant-step', 'tool-call', 'assistant-step', 'tool-call'])
    expect(members.every(row => row.hasAttribute('data-turn-process-member'))).toBe(true)
    // (b) A stopped Turn stays visible: whole-Turn hiding is unavailable, and its
    // header carries the whole Turn's summary, not one Step's.
    expect(roots[0]!.hasAttribute('hidden')).toBe(false)
    const header = roots[0]!.querySelector<HTMLElement>('[data-process-activity]')!
    expect(header.textContent).toContain(h.props.t('message.stepProcess.done.read'))
    expect(header.textContent).toContain(h.props.t('message.stepProcess.done.commands'))
    // The Turn control summarizes the stop instead of offering a collapse action.
    const control = turnProcessControl(view.container)!
    expect(control.disabled).toBe(true)
    expect(control.textContent).toContain(h.props.t('message.stopped'))
    // The group's own disclosure still opens its member rows.
    const body = roots[0]!.querySelector<HTMLElement>('[data-step-process-body]')!
    expect(body.hasAttribute('hidden')).toBe(true)
    fireEvent.click(header)
    expect(body.hasAttribute('hidden')).toBe(false)
  })

  it('nests an expanded Step row one level and its call and reasoning rows two', () => {
    const { h } = stoppedTurn()
    const view = render(<h.ChatView {...h.props} />)
    fireEvent.click(turnProcessControl(view.container)!)
    const depthOf = (selector: string) => [...view.container.querySelectorAll<HTMLElement>(selector)]
      .map(row => row.dataset.chatDepth)
    // (c) The Step's own prose row reads one step in; its reasoning and Tool
    // rows read two.
    expect(depthOf('[data-chat-group-key] [data-chat-flow-kind="assistant-step"][data-chat-group-part="response"]'))
      .toEqual(['1'])
    expect(depthOf('[data-chat-group-key] [data-chat-flow-kind="assistant-step"][data-chat-group-part="reasoning"]'))
      .toEqual(['2'])
    expect(depthOf('[data-chat-group-key] [data-chat-flow-kind="tool-call"]')).toEqual(['2', '2'])
  })

  it('leaves every loaded process row in the transcript on incomplete history', () => {
    // Turn 2 has no loaded start and no end, so the partial-window guard must
    // not hide a row it cannot classify; the Turn still spans one group.
    const builder = new ChatSnapshotBuilder()
    const groups = new ConversationGroupStore<ProcessGroupData>()
    const state = new ProcessState()
    const grouped = installGroupedSnapshot(builder, state, groups, chatSnapshotFixture({
      nodes: [
        user(1, 'older question'),
        userInTurn(9, 'visible question', 2),
        context(10, 'runtime policy', 2),
        assistant(11, 'visible answer', 2),
        toolResult(12, 'a', 'read'),
      ],
    }))
    const h = makeHarness({ chat: grouped }, { running: false, hasMore: true })
    h.setGrouped(groups)
    const view = render(<h.ChatView {...h.props} />)
    const loaded = [...view.container.querySelectorAll<HTMLElement>('[data-chat-flow-kind]')]
    expect(loaded.map(row => row.dataset.chatFlowKind))
      .toEqual(['user', 'user', 'turn-process', 'context', 'assistant-step', 'tool-call'])
    // Only the collapse control is withheld while the window is incomplete; no
    // loaded content row is hidden by the Turn process guard.
    expect(loaded.filter(row => row.hasAttribute('data-turn-process-hidden'))
      .map(row => row.dataset.chatFlowKind)).toEqual(['turn-process'])
    // The context row is grouped on its own, so the Turn's process group still
    // holds exactly the tool call it loaded.
    expect(view.container.querySelectorAll('[data-chat-group-key] [data-chat-flow-kind="tool-call"]')).toHaveLength(1)
    expect(turnProcessControl(view.container)).toBeNull()
  })
})
