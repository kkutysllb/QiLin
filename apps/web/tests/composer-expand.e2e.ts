// Web e2e scenario: a long draft reveals the composer resize control, the
// expanded composer keeps Enter as a newline, and collapsing preserves the
// draft and returns focus to the editor. Requires the built Web client.
import { chromium, type Browser } from 'playwright'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { launchWebScaffold, watchConsole, type WebScaffold } from './scaffold.ts'
import { connectFreshWorkspace, newEnglishPage } from './support.ts'

describe('web e2e: composer expansion', () => {
  let scaffold: WebScaffold
  let browser: Browser
  beforeAll(async () => {
    scaffold = await launchWebScaffold({})
    browser = await chromium.launch()
  }, 120_000)
  afterAll(async () => { await browser?.close(); await scaffold?.close() })

  it('reveals the resize control from the third line and keeps Enter as a newline while expanded', async () => {
    const page = await newEnglishPage(browser)
    watchConsole(page)
    await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
    await page.waitForSelector('[class*="frame"]', { timeout: 30_000 })
    await connectFreshWorkspace(page, scaffold.workspaceCwd)
    const input = page.locator('[data-composer-input][contenteditable="true"]').first()
    await input.click()
    await page.keyboard.insertText('first line')
    await page.keyboard.press('Shift+Enter')
    await page.keyboard.insertText('second line')
    const expand = page.getByRole('button', { name: 'Expand composer', exact: true })
    // Two lines keep the control hidden; the third line reveals it.
    await expect.poll(async () => await expand.isVisible()).toBe(false)
    await page.keyboard.press('Shift+Enter')
    await page.keyboard.insertText('third line')
    await expand.waitFor({ state: 'visible', timeout: 5_000 })
    await expand.click()
    const card = page.locator('[data-composer-card]')
    expect(await card.getAttribute('data-composer-expanded')).toBe('')
    expect(await input.getAttribute('enterkeyhint')).toBe('enter')
    expect(await page.evaluate(() => document.activeElement?.getAttribute('data-composer-input') !== null)).toBe(true)
    await page.keyboard.press('Enter')
    await page.keyboard.insertText('fourth line')
    expect(await input.innerText()).toContain('third line\nfourth line')
    // No message escaped: the primary action is still Send, not a running turn.
    expect(await page.locator('[data-chat-flow-kind]').count()).toBe(0)
    const collapse = page.getByRole('button', { name: 'Collapse composer', exact: true })
    await collapse.click()
    expect(await card.getAttribute('data-composer-expanded')).toBeNull()
    expect(await input.getAttribute('enterkeyhint')).toBeNull()
    expect(await input.innerText()).toContain('fourth line')
    expect(await page.evaluate(() => document.activeElement?.getAttribute('data-composer-input') !== null)).toBe(true)
  })
})
