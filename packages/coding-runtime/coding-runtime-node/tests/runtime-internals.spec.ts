import { describe, expect, it, onTestFinished } from 'vitest'
import { createProgramEvaluator } from '../src/evaluators/index.ts'
import { ImportEvaluationEndedError } from '../src/imports/evaluation-ended.ts'
import type { ProgramEvaluator } from '../src/evaluators/types.ts'

type EvaluationResult = Parameters<Parameters<ProgramEvaluator['evaluate']>[1]>[0]

function evaluate(format: 'repl' | 'script' | 'scoped-repl', options: { disableNodeApi?: boolean; importHandler?: Parameters<typeof createProgramEvaluator>[2] } = {}) {
  const instance = createProgramEvaluator(format, () => {}, options.importHandler, options.disableNodeApi)
  onTestFinished(() => { instance.close() })
  const run = (code: string) => new Promise<EvaluationResult>((resolve) => {
    try { instance.evaluate(code, resolve) } catch (error: unknown) { resolve({ ok: false, error }) }
  })
  return { instance, run }
}

describe('ImportEvaluationEndedError', () => {
  it('describes active and pending evaluation endings and exposes whether state is retained', () => {
    const ended = new ImportEvaluationEndedError(false)
    expect(ended.retainsState).toBe(false)
    expect(ended.message).toBe('PTC evaluation has ended; import modules from a new run_code evaluation')
    const pending = new ImportEvaluationEndedError(true, true)
    expect(pending.retainsState).toBe(true)
    expect(pending.message).toBe('PTC evaluation ended before its import completed')
  })
})

describe('disableNodeApi in native and legacy evaluators', () => {
  it('strips Node globals from the legacy REPL and rejects default imports', async () => {
    const { run } = evaluate('repl', { disableNodeApi: true })
    const result = await run('[typeof process, typeof Buffer, typeof setImmediate, typeof setTimeout]')
    expect(result).toEqual({ ok: true, value: ['undefined', 'undefined', 'undefined', 'function'] })
    const reported = new Promise<string>((resolve) => {
      const evaluator = createProgramEvaluator('repl', resolve, undefined, true)
      onTestFinished(() => { evaluator.close() })
      evaluator.evaluate("await import('node:fs')", () => { throw new Error('unexpected completion') })
    })
    expect(await reported).toContain('Module loading (import) is disabled when disableNodeApi is enabled (node:fs)')
  })

  it('rejects redirected imports in the legacy REPL when disableNodeApi is true', async () => {
    const reported = new Promise<string>((resolve) => {
      const evaluator = createProgramEvaluator('repl', resolve, () => ({ type: 'redirect', specifier: 'node:fs' }), true)
      onTestFinished(() => { evaluator.close() })
      evaluator.evaluate('await import("virtual:fs")', () => { throw new Error('unexpected completion') })
    })
    expect(await reported).toContain('Module loading (import) is disabled when disableNodeApi is enabled (node:fs)')
  })

  it('contains ended-evaluation imports from a temporary REPL handler without resuming them', async () => {
    const { run } = evaluate('repl', {
      importHandler: () => { throw new ImportEvaluationEndedError(false) },
    })
    expect(await run('void import("runner:ended"); 42')).toEqual({ ok: true, value: 42 })
  })
})
