/** ComputerUseRegistry registration exclusivity and disposal behavior. */
import { Context } from '@qilin-agent/kylin'
import { expect, test } from 'vitest'
import ComputerUseRegistry from '../src/index.ts'
import { brandString } from '@qilin-agent/brand'
import type { ComputerUseProviderName } from '../src/types.ts'

const MCP = brandString<ComputerUseProviderName>('cua-driver-mcp')
const NATIVE = brandString<ComputerUseProviderName>('cua-driver-native')

test('register accepts one exclusive provider and disposer releases the slot', async () => {
  const ctx = new Context()
  await ctx.plugin(ComputerUseRegistry)
  const registry = ctx.get('computerUse')
  if (registry === undefined) throw new Error('computerUse service missing')
  const remove = registry.register(MCP)
  expect(registry.providerName).toBe(MCP)
  await remove()
  expect(registry.providerName).toBeUndefined()
  const second = registry.register(NATIVE)
  expect(registry.providerName).toBe(NATIVE)
  await second()
})
