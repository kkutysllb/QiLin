import { describe, expect, it, vi } from 'vitest'
import { Context } from '@qilin-agent/kylin'
import * as PtcToolRegistry from '@qilin-agent/tool-registry-ptc/src/index.ts'

describe('@qilin-agent/tool-registry-ptc', () => {
  it('exposes the no-config plugin shape: name, inject, no Config export', () => {
    expect(PtcToolRegistry.name).toBe('ptc-tool-registry')
    expect(PtcToolRegistry.inject).toEqual(['tools'])
    expect('Config' in PtcToolRegistry).toBe(false)
  })

  it('waits for codingRuntime, then presents the mounting scope as coding', async () => {
    const ctx = new Context()
    const presentAs = vi.fn()
    const injected: string[][] = []
    Object.defineProperty(ctx, 'inject', {
      configurable: true,
      value: (_services: string[], fn: (inner: { tools: { presentAs: typeof presentAs } }) => void) => {
        injected.push(_services)
        fn({ tools: { presentAs } })
      },
    })

    PtcToolRegistry.apply(ctx as never)

    expect(injected).toEqual([['codingRuntime']])
    expect(presentAs).toHaveBeenCalledWith('coding')
  })

  it('stays pending, without declaring anything, until the runtime arrives', () => {
    const ctx = new Context()
    let deliverRuntime: ((inner: unknown) => void) | undefined
    Object.defineProperty(ctx, 'inject', {
      configurable: true,
      value: (_services: string[], fn: (inner: unknown) => void) => {
        deliverRuntime = fn
      },
    })

    PtcToolRegistry.apply(ctx as never)

    // Nothing declared yet: an unusable row is reported by the mount audit
    // instead of presenting coding without a runtime.
    expect(deliverRuntime).toBeDefined()
    const presentAs = vi.fn()
    deliverRuntime!({ tools: { presentAs } })
    expect(presentAs).toHaveBeenCalledTimes(1)
  })
})
