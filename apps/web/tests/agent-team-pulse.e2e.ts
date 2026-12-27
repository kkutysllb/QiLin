// Web e2e scenario: the Agent Team page laid out as the Mission Pulse page
// (summary band, Agent Network, Cross-Agent Collaboration lanes, Teamwork
// Tasks, Event Inspection, roster) over a generated, keyless seeded family.
import type { Browser, Page } from 'playwright'
import { chromium } from 'playwright'
import { createSystemMessage } from '@qilin-agent/llm'
import { SESSION_FORMAT_VERSION } from '@qilin-agent/session'
import { afterAll, beforeAll, describe, expect, it, onTestFailed } from 'vitest'
import {
  launchWebScaffold, seedSession, watchConsole, type WebScaffold,
} from './scaffold.ts'
import { newEnglishPage, saveFailureShot } from './support.ts'

const SCREENSHOT = process.env.QILIN_TEAM_SHOT
const LEAD = 'team-pulse-lead'
const ALPHA = 'team-pulse-alpha'
const BETA = 'team-pulse-beta'
const TEAM = LEAD
const START = 1784974100000

interface SeedBuilder {
  lines: string[]
  seq: number
  time: number
}

function builder(at = START, header: Record<string, unknown> = {}): SeedBuilder {
  return {
    lines: [JSON.stringify({
      type: 'session', version: SESSION_FORMAT_VERSION, id: '{{sessionId}}',
      createdAt: at, cwd: '{{cwd}}', isSeeded: false, delegationDepth: 0, ...header,
    })],
    seq: 0,
    time: at,
  }
}

function at(b: SeedBuilder, event: Record<string, unknown>): void {
  b.lines.push(JSON.stringify({ ...event, seq: b.seq++, time: b.time++ }))
}

function addTurn(b: SeedBuilder, turn: number, prompt: string, reply: string, messageId: string): void {
  at(b, { type: 'turn/start', data: { turn } })
  at(b, { type: 'step/start', data: { turn, step: 1 } })
  if (turn === 1) {
    at(b, { type: 'system/message', data: { turn, step: 1, message: createSystemMessage('') }, surfaceOp: 'append' })
  }
  at(b, {
    type: 'user/message',
    data: {
      id: messageId, role: 'user', content: [{ type: 'text', text: prompt }], source: { kind: 'user' },
    },
    surfaceOp: 'append',
  })
  at(b, {
    type: 'assistant/message',
    data: {
      stream: [], turn, step: 1,
      message: {
        id: messageId.replace('9000', '8000'), role: 'assistant', content: [{ type: 'text', text: reply }],
        source: { kind: 'model', provider: 'snapshot', model: 'snapshot-replier' },
      },
    },
    surfaceOp: 'append',
  })
  at(b, { type: 'step/end', data: { turn, step: 1 } })
  at(b, { type: 'turn/end', data: { turn, reason: { kind: 'completed' } } })
}

function teamMember(id: string, name: string, description: string, phase: 'provisioning' | 'active'): Record<string, unknown> {
  return {
    type: 'team/member',
    data: { version: 2, teamId: TEAM, member: { id, name, description, provider: 'spawn', context: 'fresh', phase } },
  }
}

function teamTask(task: Record<string, unknown>): Record<string, unknown> {
  return { type: 'team/task', data: { version: 2, teamId: TEAM, task } }
}

function buildLead(): string {
  const b = builder()
  at(b, { type: 'team/mode', data: { mode: 'on', source: 'composition' } })
  at(b, teamMember(ALPHA, 'researcher', '调研 dsh-context 编队与上下文页', 'provisioning'))
  at(b, teamMember(ALPHA, 'researcher', '调研 dsh-context 编队与上下文页', 'active'))
  at(b, teamMember(BETA, 'builder', '实现泳道、任务分组与事件检查', 'provisioning'))
  at(b, teamMember(BETA, 'builder', '实现泳道、任务分组与事件检查', 'active'))
  at(b, teamTask({
    id: 'task-1', revision: 1, subject: '调研 dsh-context 编队', description: '对照 missionPulse 与 fleet-overview',
    status: 'pending', blockedBy: [], writeScopes: ['plans/'],
  }))
  at(b, teamTask({
    id: 'task-2', revision: 1, subject: '实现泳道时间线', description: '跨 Agent 协作泳道、任务标记与事件检查',
    status: 'pending', blockedBy: [], writeScopes: ['packages/client/ui-agent-team/'],
  }))
  at(b, teamTask({
    id: 'task-3', revision: 1, subject: '补充浏览器验收', description: '覆盖任务筛选、事件详情与打开会话',
    status: 'pending', blockedBy: ['task-2'], writeScopes: ['apps/web/tests/'],
  }))
  at(b, teamTask({
    id: 'task-1', revision: 2, subject: '调研 dsh-context 编队', description: '对照 missionPulse 与 fleet-overview',
    status: 'in_progress', ownerId: ALPHA, blockedBy: [], writeScopes: ['plans/'],
  }))
  at(b, teamTask({
    id: 'task-2', revision: 2, subject: '实现泳道时间线', description: '跨 Agent 协作泳道、任务标记与事件检查',
    status: 'completed', ownerId: BETA, blockedBy: [], writeScopes: ['packages/client/ui-agent-team/'],
  }))
  at(b, { type: 'subagent/catalog', data: { version: 0, childId: ALPHA, childCreatedAt: START + 1_000, mode: 'continuable', label: 'researcher' } })
  at(b, { type: 'subagent/catalog', data: { version: 0, childId: BETA, childCreatedAt: START + 2_000, mode: 'one-shot', label: 'builder' } })
  addTurn(b, 1, '把智能体团队页对齐 dsh-context 的编队页面。', '已拆分为调研、实现与验收三个任务并分派给两位成员。', '00000000-0000-4000-9000-000000000101')
  addTurn(b, 2, '汇报当前进度。', '编队页面已落地，等待浏览器验收。', '00000000-0000-4000-9000-000000000102')
  return `${b.lines.join('\n')}\n`
}

function buildChild(id: string, senderId: string, senderName: string, text: string, sourceKind: 'team-message' | 'agent-message', shortId: string): string {
  const b = builder(START + 5_000, { id: shortId, parentSession: LEAD, origin: 'subagent', isSeeded: false })
  at(b, { type: 'turn/start', data: { turn: 1 } })
  at(b, { type: 'step/start', data: { turn: 1, step: 1 } })
  at(b, { type: 'system/message', data: { turn: 1, step: 1, message: createSystemMessage('') }, surfaceOp: 'append' })
  at(b, {
    type: 'user/message',
    data: {
      id: id === ALPHA ? '00000000-0000-4000-9000-000000000201' : '00000000-0000-4000-9000-000000000202',
      role: 'user',
      content: [{ type: 'text', text }],
      source: sourceKind === 'team-message'
        ? { kind: 'team-message', teamId: TEAM, messageId: 'team-message-1', senderId, senderName }
        : { kind: 'agent-message', form: 'relay', senderSessionId: senderId },
    },
    surfaceOp: 'append',
  })
  at(b, {
    type: 'assistant/message',
    data: {
      stream: [], turn: 1, step: 1,
      message: {
        id: id === ALPHA ? '00000000-0000-4000-8000-000000000201' : '00000000-0000-4000-8000-000000000202',
        role: 'assistant', content: [{ type: 'text', text: '收到，正在处理。' }],
        source: { kind: 'model', provider: 'snapshot', model: 'snapshot-replier' },
      },
    },
    surfaceOp: 'append',
  })
  at(b, { type: 'step/end', data: { turn: 1, step: 1 } })
  at(b, { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } })
  return `${b.lines.join('\n')}\n`
}

describe('web e2e: Agent Team Mission Pulse page', () => {
  let scaffold: WebScaffold
  let browser: Browser
  let page: Page
  let tripwire: ReturnType<typeof watchConsole>

  beforeAll(async () => {
    scaffold = await launchWebScaffold({ profile: { packages: [], bundles: ['@qilin-agent/agent-team-profile'] } })
    const leadId = await seedSession(scaffold, buildLead(), LEAD)
    await seedSession(scaffold, buildChild(ALPHA, leadId, 'lead', '请优先完成编队时间线任务。', 'team-message', 'team-pulse-alpha'), 'team-pulse-alpha', undefined, { parentSession: leadId, createdAt: START + 1_000 })
    await seedSession(scaffold, buildChild(BETA, leadId, 'lead', '请汇报任务二的验收结果。', 'agent-message', 'team-pulse-beta'), 'team-pulse-beta', undefined, { parentSession: leadId, createdAt: START + 2_000 })
    browser = await chromium.launch()
    page = await newEnglishPage(browser)
    tripwire = watchConsole(page)
    await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
    await page.waitForSelector('[class*="frame"]', { timeout: 30_000 })
    const groupRow = page.locator('[role="treeitem"]').first()
    await groupRow.waitFor({ timeout: 15_000 })
    await groupRow.click()
    await page.locator('[role="treeitem"]').nth(1).waitFor({ timeout: 15_000 })
  }, 120_000)

  afterAll(async () => {
    await browser?.close()
    await scaffold?.close()
  })

  it('opens the Mission Pulse page from the Agent Team tab', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-agent-team-pulse'))
    await page.locator('[role="treeitem"]').nth(1).click()
    await page.locator('[data-composer-input]').first().waitFor({ timeout: 30_000 })
    // Chat keeps its composer; the three analysis views show no composer seat.
    const seat = page.locator('[data-composer-seat]').first()
    expect(await seat.isVisible()).toBe(true)
    for (const tab of ['Context', 'Trajectory graph', 'Agent Team']) {
      await page.getByRole('tab', { name: tab, exact: true }).click()
      await expect.poll(() => seat.isVisible(), { timeout: 5_000 }).toBe(false)
    }
    await page.getByRole('tab', { name: 'Chat', exact: true }).click()
    await expect.poll(() => seat.isVisible(), { timeout: 5_000 }).toBe(true)
    await page.getByRole('tab', { name: 'Agent Team', exact: true }).click()
    await page.getByRole('heading', { level: 2, name: 'Multi-Agent Fleet' }).waitFor({ timeout: 15_000 })
    const center = page.locator('[class*="centerCol"]').first()
    await center.getByText('Multi-Agent Fleet').waitFor()
    expect(await center.getByText('Agent Network', { exact: true }).count()).toBeGreaterThan(0)
    expect(await center.getByText('Cross-Agent Collaboration', { exact: true }).count()).toBeGreaterThan(0)
    expect(await center.getByText('Event Inspection', { exact: true }).count()).toBeGreaterThan(0)
    expect(await center.getByText('Teamwork Tasks', { exact: true }).count()).toBeGreaterThan(0)
    if (SCREENSHOT !== undefined) {
      await page.screenshot({ path: SCREENSHOT, fullPage: false })
    }
    // Summary counters: 3 agents, 3 work items (one per owned task), 2 messages.
    const pageRoot = center.locator('[data-team-page]')
    expect(await pageRoot.locator('dd').allTextContents()).toEqual(['3', '0', '3', '2'])

    // Event Inspection kind tabs and the selected-event detail.
    const events = pageRoot.locator('[data-pulse-events]')
    await events.getByRole('button', { name: 'Delegations 2' }).click()
    await page.waitForFunction(() => document.querySelectorAll('[data-pulse-event]').length === 2)
    await events.getByRole('button', { name: 'All 4' }).click()
    await page.waitForFunction(() => document.querySelectorAll('[data-pulse-event]').length === 4)
    await pageRoot.locator('[data-pulse-event]').filter({ hasText: 'Team message' }).first().click()
    const detail = pageRoot.locator('[data-pulse-event-detail]')
    await detail.waitFor({ timeout: 5_000 })
    expect(await detail.textContent()).toContain('Filter to researcher')
    if (process.env.QILIN_TEAM_SHOT_BOTTOM !== undefined) {
      await pageRoot.locator('[data-pulse-event-detail]').scrollIntoViewIfNeeded()
      await pageRoot.locator('[data-event-inspection]').scrollIntoViewIfNeeded()
      await page.screenshot({ path: process.env.QILIN_TEAM_SHOT_BOTTOM, fullPage: false })
    }
    await events.getByRole('button', { name: 'Close event details' }).click()
    expect(await pageRoot.locator('[data-pulse-event-detail]').count()).toBe(0)

    // A lane node clears the hiding kind tab, scrolls to its event row, and opens the detail.
    await events.getByRole('button', { name: 'Messages 1', exact: true }).click()
    await page.waitForFunction(() => document.querySelectorAll('[data-pulse-event]').length === 1)
    await pageRoot.locator('[data-squad-target="team-pulse-alpha"][data-record="delegation"]').click()
    const jumped = pageRoot.locator('[data-pulse-event="delegation:team-pulse-alpha"]')
    await jumped.waitFor({ timeout: 5_000 })
    expect(await jumped.getAttribute('aria-pressed')).toBe('true')
    await expect.poll(() => events.getByRole('button', { name: 'All 4' }).getAttribute('aria-pressed'), { timeout: 5_000 }).toBe('true')
    await detail.waitFor({ timeout: 5_000 })
    await expect.poll(async () => jumped.evaluate((node) => {
      const rect = node.getBoundingClientRect()
      return rect.top >= 0 && rect.bottom <= window.innerHeight
    }), { timeout: 5_000 }).toBe(true)
    await events.getByRole('button', { name: 'Close event details' }).click()

    // Teamwork Tasks status tab and lane-to-board agent filter.
    const tasks = pageRoot.locator('[data-collaboration-tasks]')
    await tasks.getByRole('button', { name: 'Done 1' }).click()
    await page.waitForFunction(() => document.querySelectorAll('[data-team-task]').length === 1)
    await tasks.getByRole('button', { name: 'All 3' }).click()
    await page.waitForFunction(() => document.querySelectorAll('[data-team-task]').length === 3)
    await pageRoot.locator('[data-squad-lane="team-pulse-alpha"]').click()
    await page.waitForFunction(() => document.querySelectorAll('[data-team-task]').length === 1)
    expect(await pageRoot.locator('[data-task-group]').first().getAttribute('data-task-group')).toBe('researcher')
    await pageRoot.locator('[data-squad-lane="team-pulse-alpha"]').click()
    await page.waitForFunction(() => document.querySelectorAll('[data-team-task]').length === 3)

    // Refresh reads the viewed conversation again.
    await pageRoot.getByRole('button', { name: 'Refresh' }).click()
    expect(tripwire.pageErrors).toEqual([])
  }, 60_000)
})
