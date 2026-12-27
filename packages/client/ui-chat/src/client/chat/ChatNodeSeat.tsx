import { memo, useCallback, useEffect, useMemo, useState } from 'react'
import { createSnapshotStore } from '@qilin-agent/client-store'
import { JsonBlock } from '@qilin-agent/client-ui-primitives'
import type { ConversationLocationDataStore, ConversationTurnDataMap } from '@qilin-agent/client-ui-conversation/client'
import type {
  ChatNodeHookContext, ChatNodeOwnerProps, ChatFlowSlotProps, UsePresentation,
} from '../contract/slots.ts'
import type { ChatNode } from '../contract/chat-nodes.ts'
import type { ChatNodeStore } from '../contract/snapshot.ts'
import { isAtOrOutside } from '../contract/group-tree.ts'
import { turnProcessAlwaysOpen } from '../contract/turn-process.ts'
import { hasAssistantReplyContent } from '../contract/assistant-content.ts'
import { turnProcessOpen } from '../stores.ts'
import { hiddenOrCollapsing } from './flow-motion.ts'
import { stepRunsGrouped } from './step-process.ts'
import css from './ChatView.module.css'

interface ChatNodeSeatProps extends ChatNodeOwnerProps {
  readonly nodeKey: string
  /** Nesting level inside a process group; absent for a root row. */
  readonly depth?: number
  /** A replaced Builder must rebind keyed hooks even when references and keys survive. */
  readonly nodeStore: ChatNodeStore
  readonly useChatNode: ChatFlowSlotProps['useChatNode']
  readonly useChatNodeProcess: ChatFlowSlotProps['useChatNodeProcess']
  readonly usePresentation: UsePresentation
  readonly useStore: ChatFlowSlotProps['useStore']
  readonly actions: ChatFlowSlotProps['actions']
  readonly renderSlot: ChatFlowSlotProps['renderSlot']
  readonly t: ChatFlowSlotProps['t']
  readonly useChatNodeBottom: ChatFlowSlotProps['useChatNodeBottom']
  readonly deferCollapse: boolean
  readonly useGroupAction: ChatFlowSlotProps['useGroupAction']
}

type RoutedChatNodeOwner = {
  [Kind in ChatNode['kind']]: ChatNodeOwnerProps & { readonly node: ChatNode<Kind> }
}[ChatNode['kind']]

function turnDataOf(node: ChatNode | undefined): ConversationLocationDataStore<ConversationTurnDataMap> | undefined {
  const location = node?.location
  return location?.kind === 'turn' || location?.kind === 'step' ? location.turn.data : undefined
}

function turnOf(node: ChatNode | undefined): number | undefined {
  const location = node?.location
  return location?.kind === 'turn' || location?.kind === 'step' ? location.turn.turn : undefined
}

/**
 * Subscribe, apply Turn-process visibility, and dispatch one stable Context key.
 * Policy reads select this seat's own conclusion, so a mode change re-renders
 * only seats whose visibility actually changes.
 */
export const ChatNodeSeat = memo(function ChatNodeSeat({
  nodeKey, groupPart, depth, useChatNode, useChatNodeProcess, usePresentation,
  cwd, openFile, openSkill, inspectCall, inspectRequest, forkAt, editUserMessage, retryTurn, continueGeneration, retryQueuedTurn,
  loadImage, renderMessageImages, useStore, actions, renderSlot, t, useChatNodeBottom, deferCollapse, useGroupAction,
}: ChatNodeSeatProps) {
  const bottom = useChatNodeBottom(nodeKey)
  const node = useChatNode(nodeKey)
  const routedNode = node as ChatNode | undefined
  const turn = turnOf(routedNode)
  const processPresentation = useChatNodeProcess(nodeKey)
  const processSpec = processPresentation?.spec
  const storedOpen = useStore(state => processSpec !== undefined
    && turnProcessOpen(state, processSpec, bottom === true && deferCollapse))
  const liveProcess = processPresentation !== undefined && !processPresentation.turnClosed
  const interleavedInput = processPresentation?.hasInterleavedInput === true
  const alwaysOpen = liveProcess || interleavedInput || turnProcessAlwaysOpen(routedNode)
  const processOpen = alwaysOpen || storedOpen
  const writeOpen = useCallback((open: boolean, reader: boolean) => {
    if (processSpec !== undefined && !alwaysOpen) {
      actions.setTurnProcessOpen(processSpec.turn, processSpec.answerStep ?? 0, open, reader)
    }
  }, [actions, processSpec, alwaysOpen])
  /** The reader's own toggle: its expansion outlives the answer generation. */
  const setOpen = useCallback((open: boolean) => { writeOpen(open, true) }, [writeOpen])
  const foldCompleted = usePresentation(policy => policy.foldCompletedTurns)
  // With every reply kept, an Assistant reply stays outside whole-Turn folding; its reasoning remains process content.
  // QiLin exposes only the final-reply fold today, so this reads false and matches the standard completion fold.
  const keepReplies = usePresentation(policy => policy.foldedReplies === 'all')
  const replyRow = keepReplies
    && routedNode?.kind === 'assistant-step'
    && groupPart !== 'reasoning'
    && hasAssistantReplyContent(routedNode.data.blocks)
  // A loaded end makes a partial historical Turn eligible without its start.
  const processWindowReady = processSpec !== undefined
    && processPresentation !== undefined
    && foldCompleted
    && processPresentation.turn === processSpec.turn
    && (processPresentation.turnStarted || processPresentation.turnClosed)
  const processMember = routedNode !== undefined
    && processWindowReady
    && !replyRow
    && !isAtOrOutside(routedNode, 'turn')
    && routedNode.anchorSeq >= processSpec.processStartSeq
    && (liveProcess || processSpec.answerAnchorSeq === null || routedNode.anchorSeq < processSpec.answerAnchorSeq
      || (groupPart === 'reasoning' && routedNode.kind === 'assistant-step' && routedNode.data.step === processSpec.answerStep))
  const processAnswer = routedNode !== undefined
    && processWindowReady
    && !liveProcess
    && groupPart !== 'reasoning'
    && routedNode.kind === 'assistant-step'
    && routedNode.data.step === processSpec.answerStep
  const ownsDisclosure = routedNode?.kind === 'turn-process' || processAnswer || replyRow
  const foldable = processWindowReady
    && (liveProcess || processMember || ownsDisclosure)
  const turnProcess = useMemo(() => processSpec === undefined
    ? undefined
    : {
      spec: processSpec,
      foldable,
      hasContent: !interleavedInput
        && (processSpec.inlineReasoning || processPresentation?.hasExternalProcess === true),
      open: processOpen,
      setOpen,
    }, [
    foldable, interleavedInput, processOpen, processSpec, processPresentation?.hasExternalProcess, setOpen,
  ])
  const controllerInactive = routedNode?.kind === 'turn-process'
    && foldCompleted && !foldable
  const compactAnswer = processAnswer
    && foldable
    && processPresentation.compactAnswer
    && !processOpen
  const processHidden = controllerInactive || (foldable && processMember && !processOpen)
  const revealProcess = useCallback(() => {
    // Revealing because a member scrolled into view is automatic, not the
    // reader's choice, so it folds again with its own generation.
    if (processMember) writeOpen(true, false)
  }, [processMember, setOpen])
  /**
   * The reader focusing a member is attention on this process, so the intent
   * lands while the Turn is still live and the completion fold sees it in its
   * first frame instead of racing a reveal. A hidden row cannot receive focus.
   */
  const captureFocus = useCallback(() => {
    // Focus alone is not a writing action, so it only marks the reader's
    // presence: the fold this row sits in stays open at the answer boundary,
    // and the flow's restoration learns which row carried the focus.
    if (processMember) {
      actions.setTurnProcessOpen(processSpec.turn, processSpec.answerStep ?? 0, true, true, routedNode.key)
    }
  }, [actions, processMember, processSpec, routedNode])
  const wrapperRef = useGroupAction(processHidden, revealProcess)
  const truncatedLabel = useCallback((total: number) => t('json.truncated', { total }), [t])
  const [disclosureReset] = useState(() => createSnapshotStore(0))
  const turnData = turnDataOf(routedNode)
  const hookContext = useMemo<ChatNodeHookContext>(
    () => ({ turnData, disclosureReset, useGroupAction, usePresentation }),
    [turnData, disclosureReset, useGroupAction, usePresentation],
  )
  useEffect(() => {
    if (processMember && processHidden && wrapperRef.current !== null && hiddenOrCollapsing(wrapperRef.current)) {
      disclosureReset.set(disclosureReset.getSnapshot() + 1)
    }
  }, [processMember, processHidden, wrapperRef, disclosureReset])
  const turnStatus = routedNode?.location.kind === 'turn' || routedNode?.location.kind === 'step'
    ? routedNode.location.turn.status
    : undefined
  const stepRunsGroupedHere = usePresentation(policy =>
    stepRunsGrouped(policy.stepGrouping, turnStatus === 'open', bottom === true && deferCollapse))
  const owner = useMemo<ChatNodeOwnerProps | null>(() => node === undefined
    ? null
    : {
      ...groupPart === undefined ? {} : { groupPart },
      cwd,
      openFile,
      openSkill,
      inspectCall,
      inspectRequest,
      forkAt,
      editUserMessage,
      retryTurn,
      continueGeneration,
      retryQueuedTurn,
      loadImage,
      stepRunsGrouped: stepRunsGroupedHere,
      renderMessageImages,
      turnProcess,
    }, [
    node, groupPart, cwd, openFile, openSkill, inspectCall, inspectRequest, forkAt, editUserMessage, retryTurn,
    continueGeneration, retryQueuedTurn, loadImage, renderMessageImages, turnProcess, stepRunsGroupedHere,
  ])
  if (routedNode === undefined || owner === null) return null
  // Runtime dispatch owns the correlation: every Node's discriminant is the
  // keyed-slot entry passed alongside that same Node. TypeScript does not
  // distribute an object containing a union into a union of objects itself.
  const routedOwner = { ...owner, node: routedNode } as RoutedChatNodeOwner
  // TurnProcessNodeView shows nothing until the Turn ends, and an empty row takes no spacing.
  const empty = routedNode.kind === 'turn-process' && turnStatus !== 'closed'
  // Messages of earlier exchanges show their actions on hover or focus.
  const earlierInput = (routedNode.kind === 'user' || routedNode.kind === 'steering') && bottom !== true
  const flowKey = groupPart === undefined || groupPart === 'response' ? routedNode.key : JSON.stringify([routedNode.key, groupPart])
  return (
    <div
      ref={wrapperRef}
      className={css.flowItem}
      data-chat-anchor-key={flowKey}
      data-chat-flow-key={flowKey}
      data-chat-paging-anchor={routedNode.kind !== 'turn-process' || undefined}
      data-chat-node-key={routedNode.key}
      data-chat-depth={depth}
      data-chat-group-part={groupPart}
      data-chat-flow-kind={routedNode.kind}
      data-chat-empty={empty || undefined}
      data-chat-steering-batch={routedNode.kind === 'steering' && routedNode.data.batchStart === true ? 'start' : undefined}
      data-actions-reveal={earlierInput ? 'hover' : undefined}
      data-chat-turn={turn}
      data-turn-process-member={processMember || undefined}
      data-turn-process-hidden={processHidden || undefined}
      data-turn-process-answer={compactAnswer || undefined}
      onFocus={captureFocus}
    >
      {renderSlot('conversation.chat.node', routedOwner, {
        entryKey: routedNode.kind,
        hookContext,
        fallback: (
          <JsonBlock
            label={t('message.unknownSurface', { type: routedNode.kind })}
            payload={routedNode.data}
            truncatedLabel={truncatedLabel}
          />
        ),
      })}
    </div>
  )
})
