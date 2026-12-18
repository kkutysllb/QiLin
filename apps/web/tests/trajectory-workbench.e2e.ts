// Web e2e scenario: the Trajectory graph as a full-width workbench with a
// right-hand record inspector, a real-time overview rail, and edge handoff
// latencies over a real recorded multi-tool session.
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import type { Browser, Page } from 'playwright'
import { chromium } from 'playwright'
import { afterAll, beforeAll, describe, expect, it, onTestFailed } from 'vitest'
import {
  launchWebScaffold, seedSession, watchConsole, type WebScaffold,
} from './scaffold.ts'
import { newEnglishPage, saveFailureShot } from './support.ts'

const FIXTURE = fileURLToPath(new URL('../../../snapshots/session/advanced-toolchain/session.v8.jsonl', import.meta.url))
const SEED_ID = 'trajectory-workbench-e2e'
const SHOT = process.env.QILIN_TRAJ_SHOT
const SHOT_SELECTED = process.env.QILIN_TRAJ_SHOT_SELECTED

describe('web e2e: Trajectory workbench', () => {
  let scaffold: WebScaffold
  let browser: Browser
  let page: Page
  let tripwire: ReturnType<typeof watchConsole>

  beforeAll(async () => {
    scaffold = await launchWebScaffold({})
    await seedSession(scaffold, await readFile(FIXTURE, 'utf8'), SEED_ID)
    browser = await chromium.launch()
    page = await newEnglishPage(browser)
    tripwire = watchConsole(page)
    await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
    await page.waitForSelector('[class*="frame"]', { timeout: 30_000 })
    const groupRow = page.locator('[role="treeitem"]').first()
    await groupRow.waitFor({ timeout: 15_000 })
    await groupRow.click()
    await page.locator('[role="treeitem"]').nth(1).waitFor({ timeout: 15_000 })
    await page.locator('[role="treeitem"]').nth(1).click()
    await page.locator('[data-composer-input]').first().waitFor({ timeout: 30_000 })
    await page.getByRole('tab', { name: 'Trajectory graph', exact: true }).click()
    await page.getByRole('img', { name: 'Trajectory graph canvas' }).waitFor({ timeout: 15_000 })
  }, 120_000)

  afterAll(async () => {
    await browser?.close()
    await scaffold?.close()
  })

  it('spreads the graph across the pane and docks record details on the right', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-trajectory-workbench'))
    const canvas = page.locator('[class*="canvas"]').first()
    const svg = page.locator('svg[role="img"]').first()
    await expect.poll(async () => {
      const c = await canvas.boundingBox()
      const s = await svg.boundingBox()
      return c !== null && s !== null && Math.abs(c.width - s.width) <= 2 && c.width > 600
    }, { timeout: 5_000 }).toBe(true)
    const canvasBox = await canvas.boundingBox()
    expect(canvasBox).not.toBeNull()
    // Without a selection the canvas owns the full pane width.
    expect(canvasBox!.width).toBeGreaterThan(800)
    // The graph fills the viewport itself: its canvas ends inside the window and
    // scrolls internally, and the selection hint is visible over the canvas.
    const viewport = page.viewportSize()
    expect(viewport).not.toBeNull()
    expect(canvasBox!.y + canvasBox!.height).toBeLessThanOrEqual(viewport!.height + 1)
    await expect.poll(() => page.locator('[class*="hintOverlay"]').isVisible()).toBe(true)
    const rail = page.locator('[data-trajectory-timing]')
    await rail.waitFor({ timeout: 5_000 })
    expect(await rail.locator('[data-flow-marker]').count()).toBeGreaterThan(2)
    if (SHOT !== undefined) await page.screenshot({ path: SHOT })

    // Latency pills are drawn at edge midpoints and can be toggled off.
    const latencies = page.locator('[data-edge-latency]')
    await expect.poll(() => latencies.count()).toBeGreaterThan(0)
    await page.getByRole('button', { name: 'Show flow timing' }).click()
    await expect.poll(() => latencies.count()).toBe(0)
    await page.getByRole('button', { name: 'Show flow timing' }).click()
    await expect.poll(() => latencies.count()).toBeGreaterThan(0)

    // Selecting a record docks details to the right of the canvas, not below it.
    await page.getByRole('button', { name: /^Tool node:/ }).first().click()
    const inspector = page.locator('[data-trajectory-inspector]')
    await expect.poll(async () => (await inspector.boundingBox()) !== null).toBe(true)
    const inspectorBox = await inspector.boundingBox()
    expect(inspectorBox).not.toBeNull()
    // Opening the inspector docks it to the right and narrows the canvas column.
    const selectedCanvasBox = await canvas.boundingBox()
    expect(selectedCanvasBox).not.toBeNull()
    expect(inspectorBox!.x).toBeGreaterThanOrEqual(selectedCanvasBox!.x + selectedCanvasBox!.width - 2)
    expect(inspectorBox!.y).toBeLessThanOrEqual(selectedCanvasBox!.y + 2)
    expect(selectedCanvasBox!.width).toBeLessThan(canvasBox!.width - 200)
    expect(await inspector.getByText('Flow', { exact: true }).count()).toBeGreaterThan(0)
    expect(await inspector.locator('[data-flow-link]').count()).toBeGreaterThan(0)
    if (SHOT_SELECTED !== undefined) await page.screenshot({ path: SHOT_SELECTED })

    // A rail marker jumps the selection and centers that record.
    const marker = rail.locator('[data-flow-marker]').first()
    await marker.click()
    await expect.poll(() => marker.getAttribute('aria-pressed')).toBe('true')

    // A narrow pane stacks the inspector under the canvas instead of squeezing both columns.
    await page.setViewportSize({ width: 1024, height: 800 })
    await expect.poll(async () => {
      const c = await canvas.boundingBox()
      const i = await inspector.boundingBox()
      return c !== null && i !== null && i.y >= c.y + c.height - 2
    }, { timeout: 5_000 }).toBe(true)

    expect(tripwire.pageErrors).toEqual([])
  }, 60_000)
})
