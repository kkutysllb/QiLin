/** Recorded npm evidence stays intact while authored files and exact edits remain checked. */

import { describe, expect, it } from 'vitest'
import { exactEditState, isRescopeExcluded, patterns, rewriteLine } from './rescope-vendor.ts'

const ANCHOR = '\n## Sync procedure'
const INSERTED = `\n15. **rescope**: one log entry.\n${ANCHOR}`

describe('rescope file selection', () => {
  it('preserves the recorded npm resolution and its generated projection', () => {
    expect(isRescopeExcluded('scripts/dependency-catalog/package-lock.json')).toBe(true)
    expect(isRescopeExcluded('docs/dependency-catalog.json')).toBe(true)
  })

  it.each([
    'scripts/dependency-catalog/package.json',
    'scripts/dependency-catalog/source.ts',
    'scripts/other/package-lock.json',
    'packages/example/src/index.ts',
    'packages/example/package.json',
  ])('keeps %s subject to upstream package-name checks', (file) => {
    expect(isRescopeExcluded(file)).toBe(false)
  })
})

describe('DSH-snapshot aliases', () => {
  it('rewrites @deepseek-ai spellings onto the scoped name in the forward pass only', () => {
    const forward = patterns(false)
    expect(forward.find(pattern => pattern.from === '@deepseek-ai/cordis')?.to).toBe('@qilin-agent/kylin')
    expect(forward.find(pattern => pattern.from === '@deepseek-ai/cordis-plugin-loader')?.to).toBe('@qilin-agent/kylin-plugin-loader')
    const reverse = patterns(true)
    expect(reverse.some(pattern => pattern.from === '@deepseek-ai/cordis')).toBe(false)
    expect(reverse.find(pattern => pattern.from === '@qilin-agent/kylin')?.to).toBe('cordis')
  })

  it('rewrites an alias token in a vendor file and leaves an unvendored DSH package alone', () => {
    const all = patterns(false)
    expect(rewriteLine("import { Context } from '@deepseek-ai/cordis'", 'vendor/cordis/src/fiber.ts', all)).toBe("import { Context } from '@qilin-agent/kylin'")
    expect(rewriteLine("import loader from '@deepseek-ai/cordis-plugin-loader'", 'vendor/loader/src/index.ts', all)).toBe("import loader from '@qilin-agent/kylin-plugin-loader'")
    // fetch-file is not vendored, so its DSH spelling names another package.
    expect(rewriteLine("import x from '@deepseek-ai/cordis-fetch-file'", 'vendor/cordis/src/index.ts', all)).toBe("import x from '@deepseek-ai/cordis-fetch-file'")
  })

  it('keeps a skip keyed by the primary name while rewriting a DSH alias elsewhere', () => {
    const all = patterns(false)
    // The alias table's keys are upstream spellings it maps itself.
    expect(rewriteLine("export const X = { '@deepseek-ai/cordis': '@qilin-agent/kylin' }", 'packages/util/dsh-compat/src/aliases.ts', all))
      .toBe("export const X = { '@deepseek-ai/cordis': '@qilin-agent/kylin' }")
  })
})

describe('exactEditState', () => {
  it('classifies an insertion by its target form, so a duplicate is invalid', () => {
    expect(exactEditState(`log\n${ANCHOR}\n`, ANCHOR, INSERTED, 1)).toBe('pending')
    expect(exactEditState(`log${INSERTED}\n`, ANCHOR, INSERTED, 1)).toBe('applied')
    // The anchor survives an insertion, so counting the source form would have
    // called this pending and inserted the entry a second time.
    expect(exactEditState(`log${INSERTED}${INSERTED}\n`, ANCHOR, INSERTED, 1)).toBe('invalid')
    expect(exactEditState('log\n', ANCHOR, INSERTED, 1)).toBe('invalid')
  })

  it('classifies a deletion by its source form, and requires its remainder to survive', () => {
    const remainder = 'exclude:\n'
    const withEntries = 'exclude:\n  - cordis@4\n'
    expect(exactEditState(withEntries, withEntries, remainder, 1)).toBe('pending')
    expect(exactEditState(remainder, withEntries, remainder, 1)).toBe('applied')
    // Upstream dropped the whole field: the source form is gone, but so is the
    // remainder, so this is a moved site rather than a completed deletion.
    expect(exactEditState('unrelated:\n', withEntries, remainder, 1)).toBe('invalid')
  })

  it('requires a replacement to leave no source form and the exact target count', () => {
    expect(exactEditState('a = 1\n', 'a = 1', 'b = 2', 1)).toBe('pending')
    expect(exactEditState('b = 2\n', 'a = 1', 'b = 2', 1)).toBe('applied')
    expect(exactEditState('b = 2\nb = 2\n', 'a = 1', 'b = 2', 1)).toBe('invalid')
    // A moved or partially applied site: neither state is complete.
    expect(exactEditState('a = 1\nb = 2\n', 'a = 1', 'b = 2', 1)).toBe('invalid')
    expect(exactEditState('x\n', 'a = 1', 'b = 2', 1)).toBe('invalid')
  })
})
