/** Durable model choice helpers shared by live and cold subagent selection. */

import type { ModelSelection } from '@qilin-agent/agent'
import type { SessionEvent } from '@qilin-agent/session'

/**
 * Compare two complete child model choices.
 * @param left - one selection.
 * @param right - another selection.
 * @returns whether provider, model, and explicit effort match.
 */
export function sameModelSelection(
  left: ModelSelection | undefined,
  right: ModelSelection | undefined,
): boolean {
  return left === right || (left !== undefined && right !== undefined
    && left.provider === right.provider
    && left.model === right.model
    && left.reasoningEffort === right.reasoningEffort)
}

/**
 * Fold the next model choice from one ordered event list. A model request
 * consumes only the pending choice that matches its route; an earlier pending
 * choice remains until a later selection replaces it.
 * @param events - child Session events in seq order.
 * @returns a detached next choice, or undefined when none was recorded.
 */
export function recordedModelSelection(events: readonly SessionEvent[]): ModelSelection | undefined {
  let pending: ModelSelection | undefined
  let lastUsed: ModelSelection | undefined
  for (const event of events) {
    if (event.type === 'model/selection') {
      pending = { ...event.data }
      continue
    }
    if (event.type !== 'request/header') continue
    const config = event.data.header.config
    lastUsed = {
      provider: config.provider,
      model: config.model,
      ...config.reasoningEffort === undefined ? {} : { reasoningEffort: config.reasoningEffort },
    }
    if (sameModelSelection(pending, lastUsed)) pending = undefined
  }
  return pending ?? lastUsed
}
