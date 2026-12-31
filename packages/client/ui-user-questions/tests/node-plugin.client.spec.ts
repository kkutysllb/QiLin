import { Context } from '@qilin-agent/kylin'
import { afterEach, describe, expect, it } from 'vitest'
import ToolRuntime from '@qilin-agent/tools'
import SystemPrompt from '@qilin-agent/system-prompt'
import UserQuestionService from '@qilin-agent/user-questions'
import { apply } from '../src/index.ts'

let ctx: Context | undefined

afterEach(async () => {
  await ctx?.fiber.dispose()
  ctx = undefined
})

describe('ui-user-questions node plugin', () => {
  it('mounts no model-facing tool', async () => {
    ctx = new Context()
    await ctx.use(SystemPrompt)
    await ctx.use(ToolRuntime)
    await ctx.use(UserQuestionService)

    await ctx.use({ apply }).await()

    // Host UI registration must leave each preset's model-facing tool list intact.
    expect(ctx.tools.get('ask_user_question')).toBeUndefined()
  })
})
