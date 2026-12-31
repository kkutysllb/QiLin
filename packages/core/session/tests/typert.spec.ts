import { describe, expect, it } from 'vitest'
import { Context } from '@qilin-agent/kylin'
import SessionStore, { SessionId } from '@qilin-agent/session'
import TypertRegistry from '@qilin-agent/typert-registry'

describe('Session Typert provider', () => {
  it('contributes live Session lookup in either service load order', async () => {
    const ctx = new Context()
    const sessionFiber = ctx.use(SessionStore)
    await sessionFiber
    await ctx.use(TypertRegistry)
    const session = ctx.sessions.create(SessionId('remote-session'))

    const lookup = ctx.typert.lookups.get('session')
    expect(lookup).toMatchObject({
      parameter: 'session',
      wire: 'sessionId',
      hostTypeSymbol: '@qilin-agent/session#Session',
      wireTypeSymbol: '@qilin-agent/session/types#SessionId',
    })
    expect(lookup?.resolve(session.id)).toBe(session)

    await sessionFiber.dispose()
    expect(ctx.typert.lookups.get('session')).toBeUndefined()
  })
})
