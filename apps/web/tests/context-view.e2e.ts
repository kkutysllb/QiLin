// Web e2e scenario: the built-in Context View after Trajectory renders a
// seeded Session's context dashboard, steps through requests, and expands a
// browser group without making a model call.
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import type { Browser, Page } from 'playwright'
import { chromium } from 'playwright'
import { afterAll, beforeAll, describe, expect, it, onTestFailed } from 'vitest'
import {
  assertFixtureInventory, captureStableAria, compareOrRefreshGolden, launchWebScaffold, seedSession,
  watchConsole, webSnapshotMode, type WebScaffold,
} from './scaffold.ts'
import { expandOwningTurnProcess, newEnglishPage, saveFailureShot } from './support.ts'

const FIXTURE = fileURLToPath(new URL('../../../snapshots/session/skill-load/session.v8.jsonl', import.meta.url))
const SNAPSHOT_DIR = fileURLToPath(new URL('../../../snapshots/web/context-view', import.meta.url))
const UI_EXPECTED = fileURLToPath(new URL('../../../snapshots/web/context-view/ui.expected.md', import.meta.url))
const MODE = webSnapshotMode()
const SEED_ID = 'context-view-web-e2e'

describe.skipIf(MODE === 'record')('web e2e: built-in Context View', () => {
  let scaffold: WebScaffold
  let browser: Browser
  let page: Page
  let tripwire: ReturnType<typeof watchConsole>

  beforeAll(async () => {
    const fixture = await readFile(FIXTURE, 'utf8')
    scaffold = await launchWebScaffold({})
    await seedSession(scaffold, fixture, SEED_ID)
    browser = await chromium.launch()
    page = await newEnglishPage(browser)
    tripwire = watchConsole(page)
    await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
    await page.waitForSelector('[class*="frame"]', { timeout: 30_000 })
    const groupRow = page.locator('[role="treeitem"]').first()
    await groupRow.waitFor({ timeout: 15_000 })
    await groupRow.click()
    const sessionRow = page.locator('[role="treeitem"]').nth(1)
    await sessionRow.waitFor({ timeout: 10_000 })
    await sessionRow.click()
    await page.locator('[data-composer-input]').first().waitFor({ timeout: 30_000 })
    // The recorded fixture's skill call stays visible in Chat for layout parity.
    const skillRow = page.locator('[data-tool="skill"]')
    await expandOwningTurnProcess(page, skillRow)
  }, 120_000)

  afterAll(async () => {
    await browser?.close()
    await scaffold?.close()
  })

  it('shows the Context tab directly after Trajectory graph', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-context-view'))
    const labels = await page.getByRole('tab').allTextContents()
    const trajectory = labels.findIndex(label => label.includes('Trajectory graph'))
    const context = labels.findIndex(label => label.trim() === 'Context')
    expect(trajectory).toBeGreaterThanOrEqual(0)
    expect(context).toBe(trajectory + 1)
    await page.getByRole('tab', { name: 'Context', exact: true }).click()
    await page.getByRole('heading', { level: 2, name: 'Context stats' }).waitFor({ timeout: 15_000 })
  }, 60_000)

  it('renders the dashboard, steps through requests, expands a group, and plots the timeline', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-context-view'))
    const center = page.locator('[class*="centerCol"]').first()
    await center.getByText('Request 2 / 2', { exact: true }).waitFor({ timeout: 15_000 })
    const system = center.getByRole('button', { name: /System prompt/ })
    await system.click()
    await expect.poll(() => system.getAttribute('aria-expanded')).toBe('true')
    await center.getByRole('button', { name: 'Delta', exact: true }).click()
    await expect.poll(() => center.getByRole('button', { name: 'Delta', exact: true }).getAttribute('aria-pressed')).toBe('true')
    await center.getByRole('button', { name: 'Previous', exact: true }).click()
    await center.getByText('Request 1 / 2', { exact: true }).waitFor({ timeout: 10_000 })
    await center.getByRole('button', { name: 'Current', exact: true }).click()
    await center.getByRole('button', { name: 'Overview', exact: true }).click()
    await expect.poll(() => system.getAttribute('aria-expanded')).toBe('false')
    const snapshot = (await captureStableAria(page, '[class*="centerCol"]', scaffold.workspaceCwd))
      .replace(/\b\d{1,2}\/\d{1,2}(?= \{\{clock\}\})/g, '{{date}}')
      .split(SEED_ID).join('{{seededId}}')
    await compareOrRefreshGolden(UI_EXPECTED, snapshot, MODE)
    expect(tripwire.pageErrors).toEqual([])
    expect(tripwire.warnings).toEqual([])
  }, 60_000)

  it('keeps its snapshot inventory closed', async () => {
    await assertFixtureInventory(SNAPSHOT_DIR, ['ui.expected.md'])
  })
})
