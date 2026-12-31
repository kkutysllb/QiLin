/** Ordered Chat rows, local echoes, and running status share the flow slot's parent. */
import { memo, type ReactElement, useEffect, useRef } from 'react'
import { useCallback } from 'react'
import type { PendingSubmission } from '@qilin-agent/api-session-controller/client'
import type { RenderMessageImages } from '@qilin-agent/client-ui-conversation/client'
import { assertNever } from '@qilin-agent/util-values'
import type { ChatFlowSlotProps } from '../contract/slots.ts'
import type { ChatSnapshot } from '../contract/snapshot.ts'
import { ChatNodeSeat } from './ChatNodeSeat.tsx'
import { ChatGroupSeat } from './ChatGroupSeat.tsx'
import { PendingSteeringBubble, PendingSubmissionBubble } from './MessageItem.tsx'
import { chatRenderKey } from './render-entry.ts'
import { RunningStatus } from './RunningStatus.tsx'

function openTurnOf(snapshot: ChatSnapshot) {
  const lastTurn = snapshot.timeline.turnOrder.at(-1)
  const turn = lastTurn === undefined ? undefined : snapshot.timeline.turns.get(lastTurn)
  return turn?.status === 'open' ? turn : undefined
}

/**
 * Whether the latest Turn is open and has progressed past its opening step
 * (at least one step has closed, or step 2+ has started). Open step 1 before
 * durable `user/message` is still the Turn's opening input, never mid-turn steering.
 * @param snapshot - current Chat snapshot.
 * @returns true when an open Turn has progressed beyond its opening step.
 */
export function openTurnHasProgressed(snapshot: ChatSnapshot): boolean {
  const turn = openTurnOf(snapshot)
  return turn !== undefined && turn.steps.some(step => step.status === 'closed' || step.step > 1)
}

function openTurnHasContent(snapshot: ChatSnapshot): boolean {
  const turn = openTurnOf(snapshot)
  if (turn === undefined) return false
  if (turn.steps.some(step => step.status === 'closed' || step.step > 1)) return true
  for (let i = snapshot.order.length - 1; i >= 0; i--) {
    const key = snapshot.order[i]
    const node = key === undefined ? undefined : snapshot.nodes.get(key)
    const location = node?.location
    if (location?.kind !== 'turn' && location?.kind !== 'step') continue
    if (location.turn.turn !== turn.turn) break
    if (node?.kind !== 'turn-process') return true
  }
  return false
}

/** A local submission echo, or a Host-projected admitting/steering item without a local submission. */
type PendingInput = ChatFlowSlotProps['pendingInputs'][number]

/** Whether the echo is a local submission rather than a Host-projected Inbox item. */
function isLocalSubmission(item: PendingInput): item is PendingSubmission {
  return 'requestId' in item
}

/** Render the flow without adding a DOM parent or changing keyed row positions. */
export const ChatFlow = memo(function ChatFlow({
  entries, admittingInputs, pendingInputs, lastInputTurn, deferCollapse,
  useSession, useChat, useChatNode, useChatNodeBottom, useChatNodeProcess, useChatGroup, usePresentation,
  useStore, actions, renderSlot, renderFactorySlot, t, useGroupAction, useGroupHeaderAction,
  cwd, openFile, openSkill, inspectCall, inspectRequest, forkAt, editUserMessage, retryTurn, continueGeneration, retryQueuedTurn,
  loadImage,
}: ChatFlowSlotProps) {
  const nodeStore = useChat(snapshot => snapshot.nodes)
  const running = useSession(snapshot => snapshot.running)
  // The running clock anchors on the timeline's latest open Turn — the same
  // fact the settled Turn-process header reads. Node Locations are no anchor:
  // session-scoped rows carry none, and the latest Node's Location can stay
  // unresolved while the Turn is running. A Turn whose start fell outside the
  // loaded window falls back to its earliest loaded step start.
  const runningStartTime = useChat((snapshot) => {
    const latest = snapshot.timeline.turnOrder.at(-1)
    const turn = latest === undefined ? undefined : snapshot.timeline.turns.get(latest)
    if (turn === undefined || turn.status !== 'open') return undefined
    return turn.start?.time ?? turn.steps.find(step => step.start !== undefined)?.start?.time
  })
  const latestTurnOpen = useChat((snapshot) => {
    const latest = snapshot.timeline.turnOrder.at(-1)
    return latest === undefined ? false : snapshot.timeline.turns.get(latest)?.status === 'open'
  })
  const hasProgressed = useChat(openTurnHasProgressed)
  const latestTurnHasContent = useChat(openTurnHasContent)
  const renderMessageImages = useCallback<RenderMessageImages>(
    owner => renderSlot('conversation.message.images', { ...owner, loadImage }),
    [loadImage, renderSlot],
  )
  const holding = !running && latestTurnOpen
  // The completion regroup replaces member subtrees without re-rendering every
  // The completion regroup replaces member subtrees without re-rendering every
  // owning seat, dropping the focused control to the document body. This flow
  // outlives that regroup: while a record names the focused member of a closed
  // Turn, an observer retries the restoration after each DOM change until the
  // recorded row takes focus. The reader focusing anything else consumes the
  // record and stops this.
  const focusRecordKey = useStore((state) => {
    const entry = [...state.turnProcesses].reverse().find(item => item.focusedNode !== undefined)
    return entry === undefined ? undefined : `${entry.turn}:${entry.focusedNode}`
  })
  const focusedNode = focusRecordKey === undefined ? undefined : focusRecordKey.slice(focusRecordKey.indexOf(':') + 1)
  const recordTurnKey = focusRecordKey === undefined ? undefined : Number(focusRecordKey.slice(0, focusRecordKey.indexOf(':')))
  // The timeline's Turn status is the closed signal that survives full
  // settlement: a node's process presentation can detach once the answer
  // settles, which would disarm the observer mid-restoration.
  const recordTurnClosed = useChat(snapshot => recordTurnKey === undefined
    ? false : snapshot.timeline.turns.get(recordTurnKey)?.status === 'closed')
  const restoreObserverRef = useRef<MutationObserver | null>(null)
  useEffect(() => {
    if (focusRecordKey === undefined || !recordTurnClosed) {
      restoreObserverRef.current?.disconnect()
      restoreObserverRef.current = null
      return
    }
    const recordTurn = Number(focusRecordKey.slice(0, focusRecordKey.indexOf(':')))
    // Same-key wrappers can coexist while the regroup swaps a row between
    // groupings, so every wrapper carrying the recorded key takes part.
    const recordedRows = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('[data-chat-node-key]')]
      .filter(element => element.dataset.chatNodeKey === focusedNode)
    const attempt = (): void => {
      const active = document.activeElement
      const rows = recordedRows()
      if (active !== null && active !== document.body) {
        // Focus still standing inside a recorded row keeps the record for the
        // regroup that follows; anywhere else is the reader moving on.
        if (!rows.some(row => row.contains(active))) actions.consumeTurnProcessFocus(recordTurn)
        return
      }
      // Row controls include role=button elements, not just <button>.
      for (const control of rows.flatMap(row => [...row.querySelectorAll<HTMLElement>('button:not([disabled]), [role="button"]:not([disabled]):not([aria-disabled="true"])')])) {
        // Collapsed content hides its own buttons, and a hidden button
        // silently refuses focus; walk until one actually takes it.
        control.focus()
        if (document.activeElement === control) {
          actions.consumeTurnProcessFocus(recordTurn)
          return
        }
      }
    }
    // A reader focusing another control moves on in that instant. Waiting for the
    // next DOM change would read that control's own removal as a dropped regroup
    // and hand focus back to the recorded row, scrolling the transcript away.
    const consumeOutside = (event: FocusEvent): void => {
      const target = event.target
      if (!(target instanceof Node) || recordedRows().some(row => row.contains(target))) return
      actions.consumeTurnProcessFocus(recordTurn)
    }
    attempt()
    document.addEventListener('focusin', consumeOutside, true)
    const observer = new MutationObserver(() => { attempt() })
    observer.observe(document.body, { childList: true, subtree: true })
    restoreObserverRef.current = observer
    return () => {
      document.removeEventListener('focusin', consumeOutside, true)
      observer.disconnect()
    }
  }, [focusRecordKey, focusedNode, recordTurnClosed, actions])

  const seatProps = {
    nodeStore, useChatNode, useChatNodeBottom, useChatNodeProcess, usePresentation,
    useStore, actions, renderSlot, t, useGroupAction, deferCollapse,
    cwd, openFile, openSkill, inspectCall, inspectRequest, forkAt, editUserMessage, retryTurn, continueGeneration,
    retryQueuedTurn, loadImage, renderMessageImages,
  }
  const rows = entries.map((entry) => {
    switch (entry.kind) {
      case 'node':
        return <ChatNodeSeat {...seatProps} key={chatRenderKey(entry)} nodeKey={entry.key}
          {...entry.groupPart === undefined ? {} : { groupPart: entry.groupPart }} />
      case 'group':
        return <ChatGroupSeat {...seatProps} key={chatRenderKey(entry)} groupKey={entry.key}
          useChatGroup={useChatGroup} useGroupHeaderAction={useGroupHeaderAction} />
      default:
        return assertNever(entry)
    }
  })
  const tail = entries.at(-1)
  const node = tail?.kind === 'node' ? nodeStore.get(tail.key) : undefined
  const opensFreshTurn = node?.kind === 'turn-process' && node.location.kind === 'turn'
    && node.location.turn.status === 'open' && node.location.turn.turn !== lastInputTurn
  // Steering claimed mid-turn renders before the running status while keeping the tail slot's 44px top gap.
  // Only a Turn past its opening step can claim mid-turn steering; multi-input opening batches keep 4px spacing.
  // Admitting messages have entered preStep() and precede the running status;
  // pending steering items wait for the next step boundary after it.
  const admitsBatchStart = hasProgressed && node?.kind !== 'steering'
  const admittingRows: ReactElement[] = admittingInputs.map((item, index) => (
    isLocalSubmission(item)
      ? <PendingSubmissionBubble key={item.requestId} submission={item} pending={false}
        batchStart={admitsBatchStart && index === 0}
        loadImage={loadImage} renderFactorySlot={renderFactorySlot} t={t} />
      : <PendingSteeringBubble key={item.id} content={item.content} pending={false}
        batchStart={admitsBatchStart && index === 0}
        loadImage={loadImage} renderFactorySlot={renderFactorySlot} t={t} />
  ))
  const pendingRows: ReactElement[] = pendingInputs.map(item => (
    isLocalSubmission(item)
      ? <PendingSubmissionBubble key={item.requestId} submission={item} pending
        loadImage={loadImage} renderFactorySlot={renderFactorySlot} t={t} />
      : <PendingSteeringBubble key={item.id} content={item.content} pending
        loadImage={loadImage} renderFactorySlot={renderFactorySlot} t={t} />
  ))
  // An empty opening control follows the admitting messages that lead its Turn.
  // All rows share this keyed list so inserting the control keeps them mounted.
  if (opensFreshTurn) {
    rows.splice(rows.length - 1, 0, ...admittingRows.splice(0))
  }
  // Rows enter before the keyed status and pending steering after it, so React never moves its DOM node. The
  // running bit and the Turn's end arrive separately: after the bit clears, an open latest Turn keeps
  // the status slot (hidden) until its actions row takes the slot in the same commit. Conversely, a bare
  // open Turn or an uncollapsed previous Turn awaiting the next input waits for admitting or durable
  // content so RunningStatus never expands the tail before the fold begins.
  const awaitingTurnContent = latestTurnOpen ? !latestTurnHasContent : deferCollapse
  const showStatus = holding || (running && (
    !awaitingTurnContent || admittingInputs.length > 0 || pendingInputs.length > 0
  ))
  return showStatus
    ? [
      ...rows, ...admittingRows,
      <RunningStatus key="running" startTime={runningStartTime} holding={holding} t={t} />,
      ...pendingRows,
    ]
    : [...rows, ...admittingRows, ...pendingRows]
})
