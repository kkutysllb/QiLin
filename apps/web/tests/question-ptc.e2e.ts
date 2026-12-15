/** A typed answer outlives a run_code deadline: the withdrawn question moves to the composer. */
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Browser, Page } from 'playwright'
import { chromium } from 'playwright'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ToolCallId } from '@qilin-agent/llm'
import type { ReplayEntry } from '@qilin-agent/llm-replay'
import type {} from '@qilin-agent/tools/types'
import type { SessionEvent } from '@qilin-agent/session'
import { launchWebScaffold, watchConsole, webSnapshotMode, type WebScaffold } from './scaffold.ts'
import { connectFreshWorkspace, newEnglishPage } from './support.ts'

const deadlineQuestion = 'Which database should the reporting service use?'
const deadlineAnswer = 'Postgres, because the team already runs it in production.'
// The composer holds the kept answer as one paragraph per line.
const keptAnswer = [deadlineQuestion, `Answer: ${deadlineAnswer}`]
const deadlineArgs = JSON.stringify({
  description: 'Ask which database to use',
  // The budget also covers the program runtime start, so a loaded machine still renders the card in time.
  timeoutMs: 15_000,
  code: `await tools.ask_user_question(${JSON.stringify({ questions: [{ id: 'database', question: deadlineQuestion }] })});`,
})
const deadlineScript: ReplayEntry[] = [
  { kind: 'chunks', chunks: [
    { type: 'block-start', index: 0, blockType: 'tool-call' },
    { type: 'tool-call-delta', index: 0, id: ToolCallId('ptc-deadline'), name: 'run_code', argumentsDelta: deadlineArgs },
    { type: 'block-end', index: 0, block: { type: 'tool-call', id: ToolCallId('ptc-deadline'), name: 'run_code', arguments: deadlineArgs } },
    { type: 'finish', reason: { kind: 'tool-calls' } },
  ] },
  { kind: 'chunks', chunks: [
    { type: 'block-start', index: 0, blockType: 'text' },
    { type: 'text-delta', index: 0, text: 'The program stopped before you answered.' },
    { type: 'block-end', index: 0, block: { type: 'text', text: 'The program stopped before you answered.' } },
    { type: 'finish', reason: { kind: 'stop' } },
  ] },
]

describe.skipIf(webSnapshotMode() === 'record')('web e2e: PTC question withdrawn at the run_code deadline', () => {
  let directory: string | undefined
  let scaffold: WebScaffold | undefined
  let browser: Browser | undefined
  let page: Page
  let tripwire: ReturnType<typeof watchConsole>
  const events: SessionEvent[] = []

  beforeAll(async () => {
    directory = await mkdtemp(join(tmpdir(), 'qilin-question-ptc-deadline-'))
    const replayOverride = join(directory, 'replay.override.json')
    await writeFile(replayOverride, JSON.stringify(deadlineScript))
    scaffold = await launchWebScaffold({
      agentPresets: { default: 'ptc' },
      replayFixture: join(directory, 'override-only.jsonl'), replayOverride,
    })
    scaffold.ctx.on('session/event', (_session, event: SessionEvent) => { events.push(event) })
    browser = await chromium.launch()
    page = await newEnglishPage(browser)
    tripwire = watchConsole(page)
    await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
    await page.waitForSelector('[class*="frame"]', { timeout: 30_000 })
    await connectFreshWorkspace(page, scaffold.workspaceCwd)
  }, 120_000)

  afterAll(async () => {
    const failures: unknown[] = []
    await browser?.close().catch((error: unknown) => failures.push(error))
    await scaffold?.close().catch((error: unknown) => failures.push(error))
    if (directory !== undefined) await rm(directory, { recursive: true, force: true }).catch((error: unknown) => failures.push(error))
    if (failures.length > 0) throw new AggregateError(failures, 'PTC deadline question cleanup failed')
  })

  it('moves the answered question to the composer when the deadline withdraws it', async () => {
    const settled = scaffold!.whenTurnSettled(60_000)
    const input = page.locator('[data-composer-input]').first()
    await input.fill('Set up the reporting service.')
    await input.press('Enter')
    const card = page.locator('[data-question-key]')
    await card.waitFor({ state: 'visible' })
    await card.getByPlaceholder('Type your answer').fill(deadlineAnswer)
    await card.waitFor({ state: 'detached', timeout: 30_000 })
    await expect.poll(() => input.locator('p').allInnerTexts()).toEqual(keptAnswer)
    await settled
    const dispatch = events.find(event => event.type === 'tool/ptc-dispatch' && event.data.name === 'ask_user_question')
    if (dispatch?.type !== 'tool/ptc-dispatch') throw new Error('missing PTC question settlement')
    expect(dispatch.data.error?.code).toBe('ASK_ABORTED')
    expect(await input.locator('p').allInnerTexts()).toEqual(keptAnswer)
    expect(tripwire.pageErrors).toEqual([])
    expect(tripwire.warnings).toEqual([])
  }, 120_000)
})
