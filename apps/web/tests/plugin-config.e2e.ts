// Web e2e scenario: the configuration pages on the Plugins page — the official
// pages a deployment's exposed host-plane namespaces produce, one field edited
// through the real wire down to `$QILIN_HOME/settings.yaml`, the override badge
// and reset that layering produces, and a community bundle's row configuration
// registered by its own browser half. Zero model calls: everything is client
// state plus the settings document and the profile on a blank frame, so there
// is no fixture and a stray stream would fail loud on the open llm seam.
import { fileURLToPath } from 'node:url'
import type { Browser, Locator, Page } from 'playwright'
import { chromium } from 'playwright'
import { afterAll, beforeAll, describe, expect, it, onTestFailed } from 'vitest'
import { join } from 'node:path'
import {
  assertFixtureInventory, captureStableAria, compareOrRefreshGolden,
  launchWebScaffold, watchConsole, webSnapshotMode, type WebScaffold,
} from './scaffold.ts'
import { ZH_BROWSER_LOCALE, saveFailureShot } from './support.ts'

const SNAPSHOT_DIR = fileURLToPath(new URL('./expected/plugin-config', import.meta.url))
const OFFICIAL_EXPECTED = join(SNAPSHOT_DIR, 'official.expected.md')
const ROW_EXPECTED = join(SNAPSHOT_DIR, 'row.expected.md')
const FIXTURE_PLUGINS = fileURLToPath(new URL('./fixtures/plugins', import.meta.url))
const MODE = webSnapshotMode()

describe('web e2e: plugin configuration pages', () => {
  let scaffold: WebScaffold
  let browser: Browser
  let page: Page
  let tripwire: ReturnType<typeof watchConsole>

  beforeAll(async () => {
    // The live-client fixture is a bundle with a browser half; switched on
    // below, that half registers its row's configuration into the page.
    scaffold = await launchWebScaffold({
      extraOverlayPath: fileURLToPath(new URL('./pin-browse-picker.overlay.yml', import.meta.url)),
      // An unused credential reference keeps the shipped search row from
      // resolving an ambient key, so the page's key state is deterministic.
      deepSeekSearch: { apiKeyEnv: 'QILIN_PLUGIN_CONFIG_E2E_UNUSED_KEY' },
      profile: { packages: [{ dir: join(FIXTURE_PLUGINS, 'fixture-live-client') }] },
    })
    browser = await chromium.launch()
    // Chinese browser: the pages assert the localized copy the client derives
    // from it, as the rest of the settings surface does.
    page = await browser.newPage({ viewport: { width: 1680, height: 1000 }, locale: ZH_BROWSER_LOCALE })
    tripwire = watchConsole(page)
    await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
    await page.waitForSelector('[class*="frame"]', { timeout: 30_000 })
  }, 120_000)

  afterAll(async () => {
    await browser?.close()
    await scaffold?.close()
  })

  /**
   * Show the standalone Plugins main panel and its cards. The scenarios share
   * one page so the settings document accumulates across them, so this selects
   * the sidebar row and returns to the list page from any open detail view.
   */
  async function openPlugins(): Promise<Locator> {
    if (await page.getByRole('dialog', { name: '设置' }).count() > 0) {
      await page.keyboard.press('Escape')
      await expect.poll(() => page.getByRole('dialog', { name: '设置' }).count(), { timeout: 5_000 }).toBe(0)
    }
    await page.getByRole('navigation', { name: '全局面板' })
      .getByRole('button', { name: '插件管理', exact: true }).click()
    const panel = page.locator('[data-plugin-panel]')
    await panel.waitFor({ timeout: 10_000 })
    while (await panel.getByRole('button', { name: /^返回/ }).count() > 0) {
      await panel.getByRole('button', { name: /^返回/ }).first().click()
    }
    await panel.getByRole('heading', { name: '插件', exact: true }).waitFor({ timeout: 20_000 })
    await panel.locator('[data-plugin-group]').first().waitFor({ timeout: 20_000 })
    return panel
  }

  /** Open one official plugin's page from its card and wait for its form. */
  async function openPage(panel: Locator, title: string): Promise<void> {
    await panel.getByRole('button', { name: `查看 ${title}`, exact: true }).click()
    await panel.locator('[data-plugin-config]').waitFor({ timeout: 10_000 })
  }

  /** The settings document as the Host has written it so far. */
  /** Flattened override values of every profile entry: the settings document now lives
   * in the profile patch, so the config editor's written overrides are the stable
   * equivalent of the old file's namespaces (only written fields appear). */
  async function settingsDocument(): Promise<string> {
    const editor = scaffold.ctx.get('configEditor') as {
      configuration(): Array<{ entry: { options: { id?: string } }; override: Record<string, unknown> }>
    }
    const flatten = (value: unknown, prefix: string, lines: string[]): void => {
      if (Array.isArray(value)) { value.forEach((item, index) => { flatten(item, `${prefix}[${index}]`, lines) }); return }
      if (typeof value === 'object' && value !== null) {
        for (const [key, inner] of Object.entries(value)) flatten(inner, `${prefix}.${key}`, lines)
        return
      }
      lines.push(`${prefix}: ${String(value)}`)
    }
    const lines: string[] = []
    for (const { entry, override } of editor.configuration()) {
      for (const [key, value] of Object.entries(override)) flatten(value, `${entry.options.id ?? ''}.${key}`, lines)
    }
    return lines.join('\n')
  }

  it('lists one official page per exposed host-plane namespace after the official bundles', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-plugin-config-cards'))
    const panel = await openPlugins()

    // Every page the shipped web composition exposes: the shell executor, the
    // Git service, the agent loop, subagent selection, and the DeepSeek search
    // provider, after the two official bundles the installation ships switched off.
    await panel.getByRole('button', { name: '查看 网页搜索与获取', exact: true }).waitFor({ timeout: 20_000 })
    // Bundled entries the catalogue still marks Experimental: voice input, Auto
    // review, and the change-request worktree live on their own category tab.
    await panel.getByRole('tab', { name: '实验插件', exact: true }).click()
    const extensions = panel.locator('[data-plugin-group="extensions"]')
    expect(await extensions.locator('[data-plugin-package]').count()).toBe(4)
    // The built-in tab holds the configuration pages alone: Agent Teams is switched
    // per conversation from the model menu, and the automation tasks layer is always
    // on with no card of its own.
    await panel.getByRole('tab', { name: '内置插件', exact: true }).click()
    const items = panel.locator('[data-plugin-group="basic"]')
    expect(await items.locator('[data-plugin-item]').count()).toBe(5)
    for (const title of ['子智能体', '网页搜索与获取', 'Agent 循环', '终端']) {
      expect(await items.getByRole('button', { name: `查看 ${title}`, exact: true }).count()).toBe(1)
    }
    // A card carries the one-liner; the fields wait for the page.
    expect(await items.getByText('限制 agent 运行的每一条命令。', { exact: true }).count()).toBe(1)
    expect(await panel.getByLabel('命令超时（毫秒）').count()).toBe(0)

    const snapshot = await captureStableAria(page, '[data-plugin-panel]', scaffold.workspaceCwd)
    await compareOrRefreshGolden(OFFICIAL_EXPECTED, snapshot, MODE)
    expect(tripwire.pageErrors).toEqual([])
  }, 60_000)

  it('selects the search and fetch providers and preserves each provider’s settings', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-search-api-settings'))
    const panel = await openPlugins()
    await openPage(panel, '网页搜索与获取')
    const searchMenu = panel.locator('#plugin-config-web-search-provider')
    const fetchMenu = panel.locator('#plugin-config-web-fetch-provider')
    const endpoint = panel.locator('#plugin-config-web-search-endpoint')
    const maxUses = panel.getByLabel('单次请求最多搜索次数', { exact: true })
    const save = panel.getByRole('button', { name: '保存', exact: true })
    async function choose(menu: Locator, label: string): Promise<void> {
      await menu.click()
      await page.getByRole('menuitem', { name: label, exact: true }).click()
    }
    // The shipped composition selects no search provider and direct fetch, so
    // Search follows the conversation model and writes nothing on mount.
    expect(await searchMenu.textContent()).toBe('自动选择')
    expect(await fetchMenu.textContent()).toBe('本机直接获取')
    expect(await panel.getByRole('link', { name: '网页搜索与获取指南', exact: true }).getAttribute('href'))
      .toBe('https://api-docs.deepseek.com/zh-cn/guides/search')
    expect(await panel.getByLabel('Base URL', { exact: true }).count()).toBe(0)
    expect(await save.isDisabled()).toBe(true)
    const snapshot = await captureStableAria(page, '[data-plugin-panel]', scaffold.workspaceCwd)
    await compareOrRefreshGolden(join(SNAPSHOT_DIR, 'web-search.expected.md'), snapshot, MODE)
    // Choosing the Search API stores an explicit selection and shows its panel.
    await choose(searchMenu, 'DeepSeek Search API')
    await save.click()
    await expect.poll(() => save.isDisabled()).toBe(true)
    await expect.poll(settingsDocument).toContain('searchProvider: deepseek-search-api')
    expect(await panel.getByLabel('每次搜索结果数', { exact: true }).count()).toBe(1)
    // The legacy server-side search shows its key, endpoint, and request limit;
    // saving writes them before the selection that uses them.
    await choose(searchMenu, 'DeepSeek 服务端搜索')
    expect(await panel.getByLabel('Base URL', { exact: true }).count()).toBe(1)
    expect(await maxUses.inputValue()).toBe('5')
    await endpoint.fill('https://messages.test/anthropic/v1')
    await maxUses.fill('8')
    await save.click()
    await expect.poll(() => save.isDisabled()).toBe(true)
    await expect.poll(settingsDocument).toContain('baseURL: https://messages.test/anthropic/v1')
    await expect.poll(settingsDocument).toContain('maxUses: 8')
    await expect.poll(settingsDocument).toContain('searchProvider: deepseek-official')
    // Choosing automatic selection clears the explicit search provider override.
    await choose(searchMenu, '自动选择')
    await save.click()
    await expect.poll(() => save.isDisabled()).toBe(true)
    await expect.poll(settingsDocument).not.toContain('searchProvider:')
    // The Fetch menu keeps its own selection: direct fetch stays the shipped default.
    await choose(fetchMenu, 'DeepSeek Fetch API')
    await save.click()
    await expect.poll(() => save.isDisabled()).toBe(true)
    await expect.poll(settingsDocument).toContain('fetchProvider: deepseek-fetch-api')
    await choose(fetchMenu, '本机直接获取')
    await save.click()
    await expect.poll(() => save.isDisabled()).toBe(true)
    await expect.poll(settingsDocument).not.toContain('fetchProvider: deepseek-fetch-api')
    expect(tripwire.pageErrors).toEqual([])
  })

  it('saves subagent limits and resets them to the deployment defaults', async () => {
    const panel = await openPlugins()
    await openPage(panel, '子智能体')
    const depth = panel.getByLabel('最大递归深度', { exact: true })
    const capacity = panel.getByLabel('子智能体并行数量上限', { exact: true })
    expect(await depth.inputValue()).toBe('1')
    expect(await capacity.inputValue()).toBe('8')
    await depth.fill('2')
    await capacity.fill('12')
    await panel.getByRole('button', { name: '保存', exact: true }).click()
    await expect.poll(() => panel.getByRole('button', { name: '保存', exact: true }).isDisabled()).toBe(true)
    await expect.poll(settingsDocument).toContain('maxActiveSubagents: 12')
    await expect.poll(settingsDocument).toContain('maxDepth: 2')
    await openPlugins()
    await openPage(panel, '子智能体')
    const snapshot = await captureStableAria(page, '[data-plugin-panel]', scaffold.workspaceCwd)
    await compareOrRefreshGolden(join(SNAPSHOT_DIR, 'subagent.expected.md'), snapshot, MODE)
    const controlHeight = await depth.evaluate(element => element.getBoundingClientRect().height)
    await depth.fill('1.5')
    expect(await depth.evaluate(element => element.getBoundingClientRect().height)).toBe(controlHeight)
    expect(await panel.getByRole('button', { name: '保存', exact: true }).isDisabled()).toBe(true)
    await depth.fill('2')
    await panel.getByRole('button', { name: '恢复默认', exact: true }).first().click()
    await panel.getByRole('button', { name: '恢复默认', exact: true }).first().click()
    await panel.getByRole('button', { name: '保存', exact: true }).click()
    await expect.poll(() => panel.getByRole('button', { name: '保存', exact: true }).isDisabled()).toBe(true)
    await openPlugins()
    await openPage(panel, '子智能体')
    expect(await depth.inputValue()).toBe('1')
    expect(await capacity.inputValue()).toBe('8')
    await panel.getByRole('button', { name: '返回插件', exact: true }).click()
  })

  it('opens field explanations with the keyboard and retains unsaved edits', async () => {
    const panel = await openPlugins()
    await openPage(panel, '子智能体')
    const depth = panel.getByLabel('最大递归深度', { exact: true })
    await depth.fill('2')
    const depthHelp = panel.getByRole('button', { name: '最大递归深度说明', exact: true })
    expect(await panel.getByRole('region', { name: '最大递归深度说明', exact: true }).count()).toBe(0)
    await depthHelp.press('Enter')
    const depthRules = panel.getByRole('region', { name: '最大递归深度说明', exact: true })
    await depthRules.waitFor()
    expect(await depthRules.getByText('限制 Agent 创建子智能体的递归层级。', { exact: true }).count()).toBe(1)
    const depthTable = depthRules.getByRole('table', { name: '最大递归深度说明', exact: true })
    expect(await depthTable.getByRole('row', { name: '0 禁用子智能体', exact: true }).count()).toBe(1)
    expect(await depthTable.getByRole('row', { name: '1 仅允许主 Agent 创建子智能体', exact: true }).count()).toBe(1)
    expect(await depthRules.getByText('如果某个工具单独设置了最大递归深度，以该工具的设置为准。', { exact: true }).count()).toBe(1)
    await depthHelp.press('Enter')
    expect(await depthRules.count()).toBe(0)
    expect(await depth.inputValue()).toBe('2')
    await panel.getByRole('button', { name: '子智能体并行数量上限说明', exact: true }).click()
    const capacityRules = panel.getByRole('region', { name: '子智能体并行数量上限说明', exact: true })
    expect(await capacityRules.getByText('同一主 Agent 下，所有递归层级同时存活的 Subagent 总数，主 Agent 不计入。达到上限时，新的启动请求会被拒绝。', { exact: true }).count()).toBe(1)
    await panel.getByRole('button', { name: '返回插件', exact: true }).click()
    await openPage(panel, '子智能体')
    expect(await depth.inputValue()).toBe('1')
  })

  it('saves limits and the model allowlist together from the shared card', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-plugin-config-subagent-model-selection'))
    const panel = await openPlugins()
    await openPage(panel, '子智能体')
    const toggle = panel.getByRole('switch', { name: '允许 Agent 为子智能体选择模型' })

    await panel.getByLabel('最大递归深度', { exact: true }).fill('2')
    await toggle.click()
    const models = panel.getByRole('group', { name: 'Agent 可选择的模型' })
    await models.waitFor({ timeout: 10_000 })
    const parent = models.getByRole('checkbox', { name: '与父 Agent 相同', exact: true })
    expect(await parent.isChecked()).toBe(true)
    expect(await parent.isDisabled()).toBe(true)
    await panel.getByRole('button', { name: '子智能体默认模型 与父 Agent 相同' }).click()
    await page.getByRole('menuitem', { name: 'DeepSeek-V4-Flash · DeepSeek', exact: true }).click()
    const provider = models.getByRole('group', { name: 'DeepSeek', exact: true })
    const heading = provider.getByRole('button', { name: 'DeepSeek', exact: true })
    const checkboxes = provider.getByRole('checkbox')
    const save = panel.getByRole('button', { name: '保存', exact: true })
    const fixed = panel.getByRole('button', { name: /^子智能体默认模型 DeepSeek-V4-Flash · / })
    await fixed.waitFor()
    expect(await parent.isChecked()).toBe(false)
    await parent.check()
    expect(await checkboxes.first().isChecked()).toBe(true)
    expect(await checkboxes.first().isDisabled()).toBe(true)
    await heading.press('Enter')
    expect(await heading.getAttribute('aria-expanded')).toBe('false')
    expect(await checkboxes.count()).toBe(0)
    await provider.getByRole('button', { name: '全选', exact: true }).click()
    expect(await heading.getAttribute('aria-expanded')).toBe('false')
    await heading.press('Space')
    expect(await heading.getAttribute('aria-expanded')).toBe('true')
    expect(await checkboxes.count()).toBeGreaterThan(1)
    expect(await provider.getByRole('checkbox', { checked: false }).count()).toBe(0)
    await provider.getByRole('button', { name: '全不选', exact: true }).click()
    expect(await provider.getByRole('checkbox', { checked: true }).count()).toBe(1)
    expect(await checkboxes.first().isChecked()).toBe(true)
    expect(await parent.isChecked()).toBe(true)
    await save.click()
    // One Save writes both namespaces; wait for the whole shared save to settle.
    await expect.poll(async () => {
      const document = await settingsDocument()
      return document.includes('subagent.maxDepth: 2')
        && document.includes('subagent-model-selection-settings.enabled: true')
    }, { timeout: 15_000 }).toBe(true)
    expect(await settingsDocument()).toContain('maxDepth: 2')
    expect(await settingsDocument()).toContain('enabled: true')
    expect(await settingsDocument()).toContain('allowParentModel: true')
    expect(await settingsDocument()).toContain('defaultModel:')
    expect(await settingsDocument()).toContain('allowedModels[0].provider:')
    expect(await settingsDocument()).toContain('provider:')
    expect(await settingsDocument()).toContain('model:')
    // The page stays open once the save landed; a settled form offers no save to repeat.
    await expect.poll(() => toggle.getAttribute('aria-checked'), { timeout: 5_000 }).toBe('true')
    await expect.poll(() => save.isDisabled(), { timeout: 5_000 }).toBe(true)

    await openPlugins()
    await openPage(panel, '子智能体')
    await fixed.waitFor()
    expect(await parent.isChecked()).toBe(true)
    await parent.uncheck()
    await fixed.click()
    await page.getByRole('menuitem', { name: '与父 Agent 相同', exact: true }).click()
    expect(await parent.isDisabled()).toBe(true)
    expect(await parent.isChecked()).toBe(true)
    expect(await checkboxes.first().isDisabled()).toBe(false)
    expect(await provider.getByRole('checkbox', { checked: true }).count()).toBe(0)
    await save.click()
    await expect.poll(() => save.isDisabled()).toBe(true)
    await expect.poll(settingsDocument).toContain('allowParentModel: false')
    await toggle.click()
    await save.click()
    await expect.poll(async () => (await settingsDocument()).includes('enabled: false'), { timeout: 10_000 })
      .toBe(true)
    await expect.poll(() => toggle.getAttribute('aria-checked'), { timeout: 5_000 }).toBe('false')
    await openPlugins()
    await openPage(panel, '子智能体')
    await panel.getByRole('button', { name: '子智能体默认模型 与父 Agent 相同' }).waitFor()
    expect(tripwire.pageErrors).toEqual([])
  }, 60_000)

  it('stages an edit and writes it only when saved', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-plugin-config-write'))
    const panel = await openPlugins()
    await openPage(panel, '终端')

    const timeout = panel.getByLabel('命令超时（毫秒）')
    await timeout.waitFor({ timeout: 10_000 })
    // The composed default this deployment ships, before any user layer.
    expect(await timeout.inputValue()).toBe('60000')
    await timeout.fill('12000')
    await timeout.blur()

    // Nothing crosses the wire until the user saves: leaving the control is
    // not a decision to store the value.
    expect(await settingsDocument()).not.toContain('timeoutMs')
    const save = panel.getByRole('button', { name: '保存', exact: true })
    await expect.poll(() => save.isEnabled(), { timeout: 5_000 }).toBe(true)
    await save.click()

    await expect.poll(async () => (await settingsDocument()).includes('timeoutMs: 12000'), { timeout: 10_000 })
      .toBe(true)
    // Presence in the user layer is what the badge reports, and the reset is
    // offered only for a field that has one.
    await expect.poll(() => panel.getByText('已覆盖').count(), { timeout: 5_000 }).toBe(1)
    expect(await panel.getByRole('button', { name: '恢复默认' }).count()).toBe(1)
    // A settled form offers no save to repeat.
    await expect.poll(() => save.isDisabled(), { timeout: 5_000 }).toBe(true)
    expect(tripwire.pageErrors).toEqual([])
  }, 60_000)

  it('drops a staged edit when the page is left, without touching the document', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-plugin-config-leave'))
    const panel = await openPlugins()
    await openPage(panel, '终端')
    const timeout = panel.getByLabel('命令超时（毫秒）')
    await timeout.waitFor({ timeout: 10_000 })

    await timeout.fill('7000')
    await panel.getByRole('button', { name: '返回插件' }).click()
    await panel.getByRole('heading', { name: '插件', exact: true }).waitFor({ timeout: 10_000 })
    await openPage(panel, '终端')

    await expect.poll(() => panel.getByLabel('命令超时（毫秒）').inputValue(), { timeout: 5_000 }).toBe('12000')
    expect(await settingsDocument()).toContain('timeoutMs: 12000')
    expect(tripwire.pageErrors).toEqual([])
  }, 60_000)

  it('refuses to save a draft that is not a number', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-plugin-config-invalid'))
    const panel = await openPlugins()
    await openPage(panel, '终端')
    const timeout = panel.getByLabel('命令超时（毫秒）')
    await timeout.waitFor({ timeout: 10_000 })

    await timeout.fill('soon')

    const save = panel.getByRole('button', { name: '保存', exact: true })
    await expect.poll(() => save.isDisabled(), { timeout: 5_000 }).toBe(true)
    expect(await panel.getByText('请填数字；留空表示使用默认值。').count()).toBe(1)
    expect(tripwire.pageErrors).toEqual([])
  }, 60_000)

  it('clears the field back to the composed default on reset', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-plugin-config-reset'))
    const panel = await openPlugins()
    await openPage(panel, '终端')
    const timeout = panel.getByLabel('命令超时（毫秒）')
    await timeout.waitFor({ timeout: 10_000 })
    expect(await timeout.inputValue()).toBe('12000')

    // The reset stages the composed default; the document still carries the
    // override until the save lands.
    await panel.getByRole('button', { name: '恢复默认' }).click()
    await expect.poll(() => timeout.inputValue(), { timeout: 5_000 }).toBe('60000')
    expect(await settingsDocument()).toContain('timeoutMs: 12000')

    await panel.getByRole('button', { name: '保存', exact: true }).click()

    await expect.poll(async () => (await settingsDocument()).includes('timeoutMs'), { timeout: 10_000 })
      .toBe(false)
    expect(await timeout.inputValue()).toBe('60000')
    expect(await panel.getByText('已覆盖').count()).toBe(0)
    expect(tripwire.pageErrors).toEqual([])
  }, 60_000)

  it('renders a community bundle\'s row configuration, registered by its browser half, on the row\'s page', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-plugin-config-row'))
    const panel = await openPlugins()

    // Off, the bundle's browser half is not loaded and the row has no configuration to open.
    await panel.getByRole('button', { name: '查看 @fixture/live-client', exact: true }).click()
    const row = panel.locator('[data-plugin-row]', { hasText: 'fixture-live-client' })
    await row.waitFor({ timeout: 10_000 })
    expect(await panel.getByRole('button', { name: '配置 @fixture/live-client' }).count()).toBe(0)

    // Switched on, the Host recomposes and the browser half mounts without a
    // reload; its registration puts the configure control on the row.
    await panel.getByRole('switch', { name: '启用 @fixture/live-client' }).click()
    const configure = panel.getByRole('button', { name: '配置 @fixture/live-client' })
    await configure.waitFor({ timeout: 30_000 })
    await configure.click()

    const rowPage = panel.locator('[data-plugin-row-detail="@fixture/live-client#fixture-live-client"]')
    await rowPage.waitFor({ timeout: 10_000 })
    expect(await rowPage.getByRole('heading', { level: 3 }).textContent()).toBe('@fixture/live-client')
    expect(await rowPage.getByText('示例配置项', { exact: true }).count()).toBe(1)
    const form = rowPage.getByRole('form', { name: '动态插件配置' })
    await form.getByLabel('问候语').fill('你好')
    await form.getByRole('button', { name: '保存' }).click()
    await expect.poll(() => page.evaluate(() => document.documentElement.dataset.liveSaves), { timeout: 5_000 }).toBe('1')

    const snapshot = await captureStableAria(page, '[data-plugin-panel]', scaffold.workspaceCwd)
    await compareOrRefreshGolden(ROW_EXPECTED, snapshot, MODE)
    await rowPage.getByRole('button', { name: '返回 @fixture/live-client' }).click()
    await panel.locator('[data-plugin-detail="@fixture/live-client"]').waitFor({ timeout: 10_000 })
    expect(tripwire.pageErrors).toEqual([])
  }, 90_000)

  it.skipIf(MODE === 'record')('keeps the fixture inventory closed', async () => {
    expect(tripwire.warnings).toEqual([])
    await assertFixtureInventory(SNAPSHOT_DIR, ['official.expected.md', 'row.expected.md', 'subagent.expected.md', 'web-search.expected.md'])
  })
})
