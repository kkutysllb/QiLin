/** Catalog badges reach every selector placement through the Host catalog without changing catalog identity. */
import { fileURLToPath } from 'node:url'
import { APP_IDENTITY, LlmAdapter, type LlmModelBadge, type StreamChunk } from '@qilin-agent/llm'
import { parseModelListing } from '@qilin-agent/llm-deepseek'
import { chromium, type Browser, type Page } from 'playwright'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  captureStableAria, compareOrRefreshGolden, launchWebScaffold, watchConsole, webSnapshotMode, type WebScaffold,
} from './scaffold.ts'
import { connectFreshWorkspaceZh, ZH_BROWSER_LOCALE } from './support.ts'

const NAME = 'DeepSeek-V4.1-Flash'
const RELEASE = '1214'
const LOCALIZED = '新'
const LONG_NAME = 'DeepSeek model with a very long release and capability description that exceeds the selector width'
const FIXTURE = fileURLToPath(new URL('./fixtures/model-badge/session.v4.jsonl', import.meta.url))
const EXPECTED = fileURLToPath(new URL('./expected/model-badge/models.expected.md', import.meta.url))
const MODE = webSnapshotMode()

/** DeepSeek fixture declarations pass through the production wire decoder before replay. */
function listedModel(id: string, name: string, badge: unknown) {
  const entry = parseModelListing({ data: [{ id, name, client_metadata: { [APP_IDENTITY.product]: { badge } } }] }).entries[0]!
  return { id, name, ...(entry.badge?.kind === 'badge' ? { badge: entry.badge.badge } : {}) }
}

describe.skipIf(MODE === 'record')('web e2e: catalog model badges', () => {
  let scaffold: WebScaffold
  let browser: Browser
  let page: Page
  let tripwire: ReturnType<typeof watchConsole>

  beforeAll(async () => {
    scaffold = await launchWebScaffold({
      extraOverlayPath: fileURLToPath(new URL('./fixtures/model-badge/account.overlay.yml', import.meta.url)),
      replayFixture: FIXTURE,
      replayProvidersOnly: true,
      replayProviders: [
        { id: 'deepseek-account', name: 'DeepSeek Account', models: [
          listedModel('deepseek-flash', NAME, { text: { en: ' New ', zh: ` ${LOCALIZED} ` }, tone: 'success' }),
        ] },
        { id: 'deepseek-official', name: 'DeepSeek', models: [
          listedModel('deepseek-flash', NAME, { text: ` ${RELEASE} `, tone: 'info' }),
          { id: 'deepseek-v4-pro', name: 'DeepSeek-V4-Pro' },
          listedModel('long', LONG_NAME, { text: 'Preview', tone: 'future-tone' }),
          listedModel('invalid-badge', 'Invalid badge model', { text: { en: 'New', zh: '\u200b' } }),
        ] },
        { id: 'external', name: 'External', models: [{ id: 'deepseek-flash', name: NAME }] },
      ],
    })
    browser = await chromium.launch()
    page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: ZH_BROWSER_LOCALE })
    tripwire = watchConsole(page)
    await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
    await connectFreshWorkspaceZh(page, scaffold.workspaceCwd)
  })

  afterAll(async () => {
    try { await browser?.close() }
    finally { await scaffold?.close() }
  })

  /** The composer's selection for the page's single live Session (the Client's model-selection projection). */
  const selected = (): unknown => {
    const [session] = scaffold.ctx.sessions.list()
    if (session === undefined) throw new Error('no live Session')
    return scaffold.ctx.sessionProjections.snapshot(session).values.modelSelection?.next
  }

  /** Open the root menu's model pane and return it. */
  const openModelPane = async (): Promise<ReturnType<Page['getByRole']>> => {
    await page.getByRole('button', { name: /^选择模型/ }).click()
    await page.getByRole('menuitem', { name: /^模型/ }).click()
    return page.getByRole('menu', { name: '模型', exact: true })
  }

  it('shows each catalog badge in all placements while preserving the chosen provider and model id', async () => {
    const trigger = page.getByRole('button', { name: /^选择模型/ })
    await trigger.getByText(RELEASE, { exact: true }).waitFor()
    expect(await trigger.textContent()).toContain(`${RELEASE} ${NAME}`)
    expect(await trigger.getAttribute('aria-label')).toBe(`选择模型，当前 ${NAME}`)
    expect(await trigger.getByText(RELEASE, { exact: true }).getAttribute('data-tone')).toBe('info')
    try {
      const menu = await openModelPane()
      await compareOrRefreshGolden(EXPECTED, await captureStableAria(page, '[role="menu"][aria-label="模型"]', scaffold.workspaceCwd), MODE)
      expect(await menu.getByRole('group', { name: 'External', exact: true }).locator('[data-tone]').count()).toBe(0)
      expect(await menu.getByRole('menuitemradio', { name: 'Invalid badge model', exact: true }).locator('[data-tone]').count()).toBe(0)
      expect(await menu.getByRole('menuitemradio', { name: `${LONG_NAME} Preview`, exact: true }).locator('[data-tone]').getAttribute('data-tone')).toBe('neutral')
      const account = menu.getByRole('group', { name: 'DeepSeek 账号', exact: true })
      expect(await account.getByText(LOCALIZED, { exact: true }).getAttribute('data-tone')).toBe('success')
      // Switching away drops the badge; picking the Flash entry back restores the listed release,
      // and the catalog and the trigger's accessibility text keep the plain name.
      await menu.getByRole('menuitemradio', { name: 'DeepSeek-V4-Pro', exact: true }).click()
      await expect.poll(selected).toEqual({ provider: 'deepseek-official', model: 'deepseek-v4-pro' })
      await expect.poll(() => trigger.textContent()).not.toContain(RELEASE)
      const reopened = await openModelPane()
      await reopened.getByRole('group', { name: 'DeepSeek', exact: true })
        .getByRole('menuitemradio', { name: `${NAME} ${RELEASE}`, exact: true }).click()
      await expect.poll(selected).toEqual({ provider: 'deepseek-official', model: 'deepseek-flash' })
      await expect.poll(() => trigger.textContent()).toContain(`${RELEASE} ${NAME}`)
      expect(await trigger.getAttribute('aria-label')).toBe(`选择模型，当前 ${NAME}`)
      const catalog = await scaffold.ctx.llm.listModels('deepseek-official')
      expect(catalog.find(model => model.id === 'deepseek-flash')).toMatchObject({
        id: 'deepseek-flash', name: NAME, badge: { text: RELEASE, tone: 'info' },
      })
    } finally {
      await page.keyboard.press('Escape')
      await page.keyboard.press('Escape')
    }
  })

  it('updates and clears badges in an already-open page and model menu', async () => {
    const provider = 'live-badge'
    class CatalogAdapter extends LlmAdapter {
      badge: LlmModelBadge | undefined = { text: 'New', tone: 'info' }
      override async listModels(route: string) {
        return [{ provider: route, id: 'live', name: 'Live model', ...(this.badge === undefined ? {} : { badge: this.badge }) }]
      }
      override async *stream(): AsyncIterable<StreamChunk> { throw new Error('catalog-only scenario') }
    }
    const adapter = new CatalogAdapter()
    const unregister = scaffold.ctx.llm.registerAdapter([provider], adapter)
    const trigger = page.getByRole('button', { name: /^选择模型/ })
    try {
      await openModelPane()
      await page.getByRole('menuitemradio', { name: 'Live model New', exact: true }).click()
      await expect.poll(() => trigger.textContent()).toContain('New Live model')
      await openModelPane()
      adapter.badge = { text: 'Updated', tone: 'success' }
      scaffold.ctx.emit('llm/models-updated', provider)
      await expect.poll(() => trigger.textContent()).toContain('Updated Live model')
      const updated = page.getByRole('menuitemradio', { name: 'Live model Updated', exact: true })
      await updated.waitFor()
      expect(await updated.locator('[data-tone]').getAttribute('data-tone')).toBe('success')
      adapter.badge = undefined
      scaffold.ctx.emit('llm/models-updated', provider)
      await expect.poll(() => trigger.textContent()).toBe('Live model')
      const cleared = page.getByRole('menuitemradio', { name: 'Live model', exact: true })
      await cleared.waitFor()
      expect(await cleared.locator('[data-tone]').count()).toBe(0)
    } finally {
      await page.keyboard.press('Escape')
      await page.keyboard.press('Escape')
      const menu = await openModelPane()
      await menu.getByRole('group', { name: 'DeepSeek', exact: true })
        .getByRole('menuitemradio', { name: `${NAME} ${RELEASE}`, exact: true }).click()
      unregister()
    }
  })

  it('ellipsizes long names while keeping badges visible in every placement and both theme palettes', async () => {
    const trigger = page.getByRole('button', { name: /^选择模型/ })
    try {
      const menu = await openModelPane()
      await menu.getByRole('menuitemradio', { name: `${LONG_NAME} Preview`, exact: true }).click()
      await expect.poll(() => trigger.textContent()).toBe(`Preview ${LONG_NAME}`)
      const triggerBadge = trigger.getByText('Preview', { exact: true })
      const triggerBox = (await trigger.boundingBox())!
      const triggerBadgeBox = (await triggerBadge.boundingBox())!
      expect(triggerBadgeBox.x).toBeGreaterThanOrEqual(triggerBox.x)
      expect(triggerBadgeBox.x + triggerBadgeBox.width).toBeLessThanOrEqual(triggerBox.x + triggerBox.width)
      const triggerName = trigger.getByText(LONG_NAME, { exact: true })
      expect(await triggerName.evaluate(node => node.scrollWidth > node.clientWidth && getComputedStyle(node).textOverflow === 'ellipsis')).toBe(true)

      await page.setViewportSize({ width: 390, height: 844 })
      await trigger.click()
      const current = page.getByRole('menuitem', { name: /^模型/ })
      const rootBadgeBox = (await current.getByText('Preview', { exact: true }).boundingBox())!
      const rootBox = (await current.boundingBox())!
      expect(rootBadgeBox.x).toBeGreaterThanOrEqual(rootBox.x)
      expect(rootBadgeBox.x + rootBadgeBox.width).toBeLessThanOrEqual(rootBox.x + rootBox.width)
      expect(await current.getByText(LONG_NAME, { exact: true }).evaluate(node => node.scrollWidth > node.clientWidth)).toBe(true)
      await current.click()
      const menuPane = page.getByRole('menu', { name: '模型', exact: true })
      const option = menuPane.getByRole('menuitemradio', { name: `${LONG_NAME} Preview`, exact: true })
      const badge = option.getByText('Preview', { exact: true })
      const box = await badge.boundingBox()
      expect(box).not.toBeNull()
      expect(box!.x).toBeGreaterThanOrEqual(12)
      expect(box!.x + box!.width).toBeLessThanOrEqual(378)
      expect(await option.getByText(LONG_NAME, { exact: true }).evaluate(node => node.scrollWidth > node.clientWidth)).toBe(true)
      const colors = await badge.evaluate((node) => {
        const body = node.ownerDocument.body
        const previous = body.getAttribute('data-ds-dark-theme')
        try {
          return [false, true].map((dark) => {
            body.toggleAttribute('data-ds-dark-theme', dark)
            const style = getComputedStyle(node)
            return { color: style.color, background: style.backgroundColor }
          })
        } finally {
          if (previous === null) body.removeAttribute('data-ds-dark-theme')
          else body.setAttribute('data-ds-dark-theme', previous)
        }
      })
      expect(colors[0]).not.toEqual(colors[1])
      for (const color of colors) expect(color.color).not.toBe(color.background)
    } finally {
      await page.keyboard.press('Escape')
      await page.keyboard.press('Escape')
      await page.setViewportSize({ width: 1440, height: 900 })
    }
    expect(tripwire.pageErrors).toEqual([])
  })
})
