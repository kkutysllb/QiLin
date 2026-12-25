/**
 * The delegating parent's live options for the subagent tool's model-selection
 * surfaces. The parent's routed request header names provider, model, and
 * effort after its first request; before that, its creation options are the
 * fallback and retain the configured output-token limit.
 * @module @qilin-agent/tool-subagent/parent-options
 */

import type { Agent, AgentOptions } from '@qilin-agent/agent'

/**
 * Read the parent's live delegation options.
 * @param parent - the delegating parent Agent.
 * @returns the options a child inherits by default, with the live route
 * replacing the created route when the parent has already sent a request.
 */
export function parentDelegationOptions(parent: Agent): AgentOptions {
  const requestConfig = parent.session.requestHeader()?.config
  if (requestConfig === undefined) return { ...parent.options }
  const {
    provider: _createdProvider,
    model: _createdModel,
    reasoningEffort: _createdReasoningEffort,
    ...createdOptions
  } = parent.options
  return {
    ...createdOptions,
    provider: requestConfig.provider,
    model: requestConfig.model,
    ...requestConfig.reasoningEffort === undefined
      ? {}
      : { reasoningEffort: requestConfig.reasoningEffort },
  }
}
