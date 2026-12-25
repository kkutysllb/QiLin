/** Canonical tool-definition fixtures for repository tests. @module @qilin-agent/tool-testkit */

import type { Context } from '@qilin-agent/kylin'
import type { ContentBlock } from '@qilin-agent/llm'
import { defineContentToolFixture, type InferArgs, type ParameterSchemaSpec, type ToolDefinition, type ToolExecutionInput, type ToolExecutionResult, type ToolRunContext } from '@qilin-agent/tools'
import type { DefineToolOptions } from '@qilin-agent/tools'

export { defineContentToolFixture }
/** Options for a content-returning tool fixture; the fixture supplies output and execute. */
export type ContentToolFixtureOptions<S extends ParameterSchemaSpec> = Omit<
  DefineToolOptions<S, { type: 'array'; items: { type: 'json' } }>, 'output' | 'execute'
> & {
  execute(args: InferArgs<S>, exec: ToolRunContext): Promise<ContentBlock[]>
}

/**
 * Exercise one tool through the QiLin tool executor.
 * @param ctx - context owning the tool registry.
 * @param input - parsed invocation.
 * @returns the settled execution result.
 * @internal
 */
export async function executeToolFixture(ctx: Context, input: ToolExecutionInput): Promise<ToolExecutionResult> {
  return await ctx.tools.execute(input)
}

/**
 * Exercise invocation stages for one known definition.
 * @param ctx - context owning the tool registry.
 * @param definition - the definition to run.
 * @param input - parsed invocation.
 * @returns the settled execution result.
 * @internal
 */
export async function executeDefinitionFixture(
  ctx: Context, definition: ToolDefinition, input: ToolExecutionInput,
): Promise<ToolExecutionResult> {
  return await ctx.tools.execute({ ...input, name: definition.name })
}

/**
 * Run one model-facing call through the QiLin tool executor.
 * @param ctx - context owning the tool registry.
 * @param input - invocation without the outer model batch wrapper.
 * @returns the settled result.
 * @internal
 */
export async function executeModelToolFixture(
  ctx: Context,
  input: Pick<ToolExecutionInput, 'callId' | 'name' | 'arguments' | 'signal' | 'agent'>,
): Promise<ToolExecutionResult> {
  return await ctx.tools.execute({
    callId: input.callId, name: input.name, arguments: input.arguments, signal: input.signal,
    ...(input.agent === undefined ? {} : { agent: input.agent }),
  })
}

/** The parts of a prompt assembly that name the tools one model step can call. */
export interface StepToolAssembly {
  readonly tools: readonly { readonly name: string }[]
  readonly sections: readonly { readonly name: string; readonly text: string }[]
}

/**
 * List the tools one assembled model step can call.
 * @param assembly - prompt assembly.
 * @returns tool names, sorted.
 * @internal
 */
export function stepToolNames(assembly: StepToolAssembly): string[] {
  return assembly.tools.map(tool => tool.name).sort()
}
