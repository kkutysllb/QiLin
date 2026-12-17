import type { Context } from '@qilin-agent/kylin'
import type { ToolExecutionInput, ToolExecutionResult } from '@qilin-agent/tools'

/** Dispatch one fixture call through the selected root tool registry. */
export async function executeTool(
  ctx: Context,
  { agent, arguments: args, callId, name, signal }: ToolExecutionInput,
): Promise<ToolExecutionResult> {
  // QiLin executes one call per invocation; the transport batch lives in the caller.
  return ctx.tools.execute({
    callId,
    name,
    arguments: args,
    ...(agent === undefined ? {} : { agent }),
    signal,
  })
}
