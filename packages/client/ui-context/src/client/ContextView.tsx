/** Built-in Context View: read-only dashboard over the loaded Session's Trajectory snapshot. */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { PropsLocale, PropsRuntime } from '@qilin-agent/client-ui-slots'
// Type-only contract imports pull the slot, standard-props, and projection declarations.
import type {} from '@qilin-agent/client-ui-conversation/client'
import type {} from '@qilin-agent/client-ui-session/client'
import type {} from '@qilin-agent/client-ui-trajectory/client'
import type {} from '@qilin-agent/token-meter/client'
import {
  ActivityStrip, BROWSER_TONE, DonutChart, StackedBar, TimelineChart, timingTone, tokenTone,
  type TimelineMarker, type TimelineScope,
} from './ContextCharts.tsx'
import {
  CONTEXT_TOKEN_CATEGORIES, buildContextModel,
  type ContextBrowserGroup, type ContextBrowserGroupKey, type ContextBrowserItem,
  type ContextBrowserRequest, type ContextEventItem, type ContextTokenBucket,
  type ContextTokenCategory,
} from './context-model.ts'
import { CommandExecutionCard, ContextEventsCard, FileActivityCard } from './ContextRecords.tsx'
import {
  cx, formatClock, formatDelta, formatDuration, formatPercent, formatSpeed, formatTokens,
  type ContextTranslate,
} from './format.ts'
import { NS, type ContextKey } from './locales.ts'
import css from './ContextView.module.css'

/** Composed props of the Context Conversation View. */
export type ContextViewProps = PropsRuntime<'conversation.view'> & PropsLocale<typeof NS>

type BrowserMode = 'current' | 'previousStep' | 'previousTurn' | 'all' | 'delta'
type TimelineFit = 'adaptive' | 'overview'
type TimelineRange = 'all' | '5m' | '15m' | '1h'

const BROWSER_MODES: readonly BrowserMode[] = ['current', 'previousStep', 'previousTurn', 'all', 'delta']
const TIMELINE_SCOPES: readonly TimelineScope[] = ['step', 'turn', 'all']
const TIMELINE_FITS: readonly TimelineFit[] = ['adaptive', 'overview']
const TIMELINE_RANGES: readonly TimelineRange[] = ['all', '5m', '15m', '1h']
const TIMELINE_RANGE_MS: Readonly<Record<Exclude<TimelineRange, 'all'>, number>> = {
  '5m': 5 * 60_000,
  '15m': 15 * 60_000,
  '1h': 60 * 60_000,
}

function groupLabelKey(key: ContextBrowserGroupKey): ContextKey {
  switch (key) {
    case 'system': return 'token.system'
    case 'tools': return 'token.tools'
    case 'user': return 'token.user'
    case 'injected': return 'token.injected'
    case 'skill': return 'token.skill'
    case 'assistant': return 'token.assistant'
    case 'toolResult': return 'token.toolResult'
  }
}

function browserModeKey(mode: BrowserMode): ContextKey {
  switch (mode) {
    case 'current': return 'browser.mode.current'
    case 'previousStep': return 'browser.mode.previousStep'
    case 'previousTurn': return 'browser.mode.previousTurn'
    case 'all': return 'browser.mode.all'
    case 'delta': return 'browser.mode.delta'
  }
}

function timelineScopeKey(scope: TimelineScope): ContextKey {
  switch (scope) {
    case 'step': return 'timeline.scope.step'
    case 'turn': return 'timeline.scope.turn'
    case 'all': return 'timeline.scope.all'
  }
}

function timelineFitKey(fit: TimelineFit): ContextKey {
  return fit === 'adaptive' ? 'timeline.fit.adaptive' : 'timeline.fit.overview'
}

function timelineRangeKey(range: TimelineRange): ContextKey {
  switch (range) {
    case 'all': return 'timeline.range.all'
    case '5m': return 'timeline.range.5m'
    case '15m': return 'timeline.range.15m'
    case '1h': return 'timeline.range.1h'
  }
}

function eventKindKey(kind: ContextEventItem['kind']): ContextKey {
  switch (kind) {
    case 'injection': return 'events.kind.injection'
    case 'compaction': return 'events.kind.compaction'
    case 'prune': return 'events.kind.prune'
    case 'modelSwitch': return 'events.kind.modelSwitch'
  }
}

function timelinePointLabel(
  turn: number | null,
  step: number,
  purpose: 'assistant' | 'compaction',
  index: number,
  t: ContextTranslate,
): string {
  if (purpose === 'compaction') return t('timeline.compaction')
  return turn === null
    ? t('timeline.request', { index: String(index + 1) })
    : t('timeline.point', { turn: String(turn), step: String(step) })
}

function markerLabel(event: ContextEventItem, t: ContextTranslate): string {
  const parts = [t(eventKindKey(event.kind)), event.label ?? '', formatClock(event.time)]
    .filter(part => part !== '')
  return parts.join(' · ')
}

interface BrowserDisplayGroup extends ContextBrowserGroup {
  readonly delta: number | null
  readonly countDelta: number | null
}

interface BrowserDisplay {
  readonly groups: readonly BrowserDisplayGroup[]
  readonly total: number
  readonly estimated: number
  readonly actual: number
  readonly buckets: readonly ContextTokenBucket[]
  readonly showDelta: boolean
}

function previousRequest(browser: readonly ContextBrowserRequest[], index: number): ContextBrowserRequest | undefined {
  return index > 0 ? browser[index - 1] : undefined
}

function baselineForMode(
  browser: readonly ContextBrowserRequest[],
  index: number,
  selected: ContextBrowserRequest,
  mode: BrowserMode,
): ContextBrowserRequest | undefined {
  if (mode === 'current' || mode === 'delta') return previousRequest(browser, index)
  if (mode === 'previousStep') {
    if (selected.purpose !== 'assistant' || selected.turn === null) return previousRequest(browser, index)
    for (let cursor = index - 1; cursor >= 0; cursor--) {
      const candidate = browser[cursor]
      if (candidate?.purpose === 'assistant' && candidate.turn === selected.turn) return candidate
    }
    return undefined
  }
  if (selected.turn === null) return previousRequest(browser, index)
  let previousTurn: ContextBrowserRequest | undefined
  for (const candidate of browser) {
    if (candidate.purpose === 'assistant' && candidate.turn !== null && candidate.turn < selected.turn) {
      previousTurn = candidate
    }
  }
  return previousTurn
}

function aggregateBrowserGroups(browser: readonly ContextBrowserRequest[]): ContextBrowserGroup[] {
  const groups = new Map<ContextBrowserGroupKey, { count: number; tokens: number; items: ContextBrowserItem[] }>()
  for (const request of browser) {
    for (const group of request.composition.groups) {
      const current = groups.get(group.key) ?? { count: 0, tokens: 0, items: [] }
      current.count += group.count
      current.tokens += group.tokens
      for (const item of group.items) {
        current.items.push({ ...item, id: `${request.startSeq}:${item.id}` })
      }
      groups.set(group.key, current)
    }
  }
  return [...groups.entries()].map(([key, value]) => ({ key, ...value }))
}

function aggregateBrowserBuckets(browser: readonly ContextBrowserRequest[]): ContextTokenBucket[] {
  const totals = new Map<ContextTokenCategory, number>()
  for (const request of browser) {
    for (const bucket of request.composition.buckets) {
      totals.set(bucket.category, (totals.get(bucket.category) ?? 0) + bucket.tokens)
    }
  }
  return CONTEXT_TOKEN_CATEGORIES
    .map(category => ({ category, tokens: totals.get(category) ?? 0 }))
    .filter(bucket => bucket.tokens > 0)
}

function browserDisplayOf(
  selected: ContextBrowserRequest,
  browser: readonly ContextBrowserRequest[],
  index: number,
  mode: BrowserMode,
): BrowserDisplay {
  if (mode === 'all') {
    const groups = aggregateBrowserGroups(browser)
    return {
      groups: groups.map(group => ({ ...group, delta: null, countDelta: null })),
      total: browser.reduce((sum, request) => sum + request.composition.total, 0),
      estimated: browser.reduce((sum, request) => sum + request.estimatedTokens, 0),
      actual: browser.reduce((sum, request) => sum + request.inputTokens, 0),
      buckets: aggregateBrowserBuckets(browser),
      showDelta: false,
    }
  }
  const baseline = baselineForMode(browser, index, selected, mode)
  const baselineGroups = new Map((baseline?.composition.groups ?? []).map(group => [group.key, group]))
  const groups: BrowserDisplayGroup[] = selected.composition.groups
    .map((group) => {
      const base = baselineGroups.get(group.key)
      return {
        ...group,
        delta: baseline === undefined ? null : group.tokens - (base?.tokens ?? 0),
        countDelta: baseline === undefined ? null : group.count - (base?.count ?? 0),
      }
    })
    .filter(group => mode !== 'delta' || group.delta !== 0 || group.countDelta !== 0)
  return {
    groups,
    total: selected.composition.total,
    estimated: selected.estimatedTokens,
    actual: selected.inputTokens,
    buckets: selected.composition.buckets,
    showDelta: baseline !== undefined,
  }
}

/** Render the session's Context dashboard. */
export function ContextView(props: ContextViewProps): ReactNode {
  const { useTrajectory, useProjection, t, sessionId } = props
  const snapshot = useTrajectory(value => value)
  const pressure = useProjection('contextPressure')
  const model = useMemo(() => buildContextModel(snapshot, pressure), [snapshot, pressure])
  const [browserIndex, setBrowserIndex] = useState<number | null>(null)
  const [browserMode, setBrowserMode] = useState<BrowserMode>('current')
  const [expandedGroup, setExpandedGroup] = useState<ContextBrowserGroupKey | null>(null)
  const [dnaMode, setDnaMode] = useState(false)
  const [timelineMode, setTimelineMode] = useState<'absolute' | 'delta'>('absolute')
  const [timelineScope, setTimelineScope] = useState<TimelineScope>('all')
  const [timelineFit, setTimelineFit] = useState<TimelineFit>('adaptive')
  const [timelineRange, setTimelineRange] = useState<TimelineRange>('all')
  const rootRef = useRef<HTMLDivElement>(null)
  const focusRequest = props.viewRequest ?? null
  const completeViewRequest = props.completeViewRequest

  useEffect(() => {
    setBrowserIndex(null)
    setBrowserMode('current')
    setExpandedGroup(null)
    setDnaMode(false)
    setTimelineMode('absolute')
    setTimelineScope('all')
    setTimelineFit('adaptive')
    setTimelineRange('all')
  }, [sessionId])

  // Cross-view links from the Session panel open this View with one opaque
  // focus identity: switch the timeline to its delta presentation and bring
  // the addressed card into view, then acknowledge the one-shot request.
  useEffect(() => {
    if (focusRequest === null || focusRequest.view !== 'context') return
    const focus = focusRequest.focus
    if (focus === 'timeline') setTimelineMode('delta')
    const section = focus === 'timeline' ? 'timeline'
      : focus === 'tokens' ? 'tokens'
        : focus === 'browser' ? 'browser'
          : focus === 'current' ? 'current'
            : focus === 'events' ? 'events'
              : focus === 'files' ? 'files'
                : focus === 'commands' ? 'commands'
                  : focus === 'timing' ? 'timing' : 'stats'
    const frame = requestAnimationFrame(() => {
      const target = rootRef.current?.querySelector<HTMLElement>(`[data-context-section="${section}"]`)
      target?.scrollIntoView?.({ block: 'start' })
      completeViewRequest?.()
    })
    return () => { cancelAnimationFrame(frame) }
  }, [completeViewRequest, focusRequest, sessionId])

  const browser = model.browser
  const selectedIndex = browserIndex !== null && browserIndex >= 0 && browserIndex < browser.length
    ? browserIndex
    : browser.length - 1
  const selectedRequest = selectedIndex >= 0 ? browser[selectedIndex] : undefined
  const browserDisplay = useMemo(
    () => selectedRequest === undefined
      ? null
      : browserDisplayOf(selectedRequest, browser, selectedIndex, browserMode),
    [browser, browserMode, selectedIndex, selectedRequest],
  )
  const missingUsage = browser.filter(request => request.inputTokens === 0).length
  const current = model.current
  const tokenSegments = model.tokens.buckets.map(bucket => ({
    key: bucket.category, value: bucket.tokens, tone: tokenTone(bucket.category),
  }))
  const timingSegments = model.timing.buckets.map(bucket => ({
    key: bucket.category, value: bucket.ms, tone: timingTone(bucket.category),
  }))
  const tokenActivityPoints = model.tokens.activity.map((point, index) => ({
    startSeq: point.startSeq,
    label: `${timelinePointLabel(point.turn, point.step, point.purpose, index, t)} · ${t('timeline.tokens', { value: formatTokens(point.total, t) })}`,
    total: point.total,
    segments: point.buckets.map(bucket => ({
      key: bucket.category, value: bucket.tokens, tone: tokenTone(bucket.category),
    })),
  }))
  const timingActivityPoints = model.timing.activity.map((point, index) => ({
    startSeq: point.startSeq,
    label: `${timelinePointLabel(point.turn, point.step, point.purpose, index, t)} · ${formatDuration(point.totalMs, t)}`,
    total: point.totalMs,
    segments: point.buckets.map(bucket => ({
      key: bucket.category, value: bucket.ms, tone: timingTone(bucket.category),
    })),
  }))
  const timelinePoints = useMemo(() => {
    if (timelineRange === 'all') return model.timeline
    const latest = model.timeline.reduce(
      (maximum, point) => Math.max(maximum, point.startedAt), Number.NEGATIVE_INFINITY,
    )
    if (!Number.isFinite(latest)) return model.timeline
    const cutoff = latest - TIMELINE_RANGE_MS[timelineRange]
    const filtered = model.timeline.filter(point => point.startedAt >= cutoff)
    return filtered.length > 0 ? filtered : model.timeline
  }, [model.timeline, timelineRange])
  const timelineMarkers = useMemo<TimelineMarker[]>(() => {
    if (timelinePoints.length === 0) return []
    const first = timelinePoints[0]?.startSeq ?? Number.NEGATIVE_INFINITY
    const last = timelinePoints.at(-1)?.startSeq ?? Number.POSITIVE_INFINITY
    return model.events
      .filter(event => event.seq >= first && event.seq <= last)
      .map(event => ({ seq: event.seq, kind: event.kind, label: markerLabel(event, t) }))
  }, [model.events, t, timelinePoints])
  const currentPercent = current?.percent ?? null

  const selectTimelinePoint = (startSeq: number): void => {
    setBrowserIndex(browser.findIndex(request => request.startSeq === startSeq))
    setExpandedGroup(null)
  }

  return (
    <div ref={rootRef} className={css.root}>
      <div className={css.page}>
        <header className={css.header}>
          <h1 className={css.title}>{t('view.context')}</h1>
          <p className={css.subtitle}>{t('subtitle')}</p>
        </header>

        {!model.hasData
          ? <div className={css.empty}>{t('stats.empty')}</div>
          : (
            <div className={css.grid}>
              <div className={css.col}>
                <section className={css.card} data-context-section="stats" aria-label={t('stats.title')}>
                  <div className={css.cardHead}>
                    <div>
                      <h2 className={css.cardTitle}>{t('stats.title')}</h2>
                      <p className={css.cardSub}>{t('stats.subtitle')}</p>
                    </div>
                  </div>
                  <div className={css.kpiGrid}>
                    <div className={css.kpi}>
                      <span className={css.kpiValue}>{model.counts.turns}</span>
                      <span className={css.kpiLabel}>{t('stats.turns')}</span>
                    </div>
                    <div className={css.kpi}>
                      <span className={css.kpiValue}>{model.counts.steps}</span>
                      <span className={css.kpiLabel}>{t('stats.steps')}</span>
                    </div>
                    <div className={css.kpi}>
                      <span className={css.kpiValue}>{model.counts.skillLoads}</span>
                      <span className={css.kpiLabel}>{t('stats.skillLoads')}</span>
                    </div>
                    <div className={css.kpi}>
                      <span className={css.kpiValue}>{model.counts.modelReplies}</span>
                      <span className={css.kpiLabel}>{t('stats.modelReplies')}</span>
                    </div>
                  </div>
                  <div className={css.eventRow}>
                    <span className={css.eventLabel}>{t('stats.contextEvents')}</span>
                    <span>
                      {t('stats.injections')}
                      {' '}
                      <strong className={css.eventValue}>{model.counts.injections}</strong>
                    </span>
                    <span>
                      {t('stats.compactions')}
                      {' '}
                      <strong className={css.eventValue}>{model.counts.compactions}</strong>
                    </span>
                  </div>
                  <div className={css.ioGrid}>
                    <div className={css.ioBlock}>
                      <div className={css.ioHead}><span>{t('stats.io')}</span></div>
                      <div className={css.chips}>
                        <span className={css.chip}>
                          {t('stats.userMessages')}
                          {' '}
                          <span className={css.chipCount}>{model.counts.userMessages}</span>
                        </span>
                        <span className={css.chip}>
                          {t('stats.reads')}
                          {' '}
                          <span className={css.chipCount}>{model.counts.reads}</span>
                        </span>
                        <span className={css.chip}>
                          {t('stats.writes')}
                          {' '}
                          <span className={css.chipCount}>{model.counts.writes}</span>
                        </span>
                      </div>
                    </div>
                    <div className={css.ioBlock}>
                      <div className={css.ioHead}>
                        <span>{t('stats.toolCalls')}</span>
                        <span className={css.ioCount}>{model.counts.toolCalls}</span>
                      </div>
                      <div className={css.chips}>
                        {model.counts.toolCounts.map(entry => (
                          <span key={entry.name} className={css.chip}>
                            {entry.name === 'other' ? t('stats.other') : entry.name}
                            {' '}
                            <span className={css.chipCount}>{entry.count}</span>
                          </span>
                        ))}
                      </div>
                    </div>
                    <div className={css.ioBlock}>
                      <div className={css.ioHead}>
                        <span>{t('stats.commands')}</span>
                        <span className={css.ioCount}>{model.counts.commandCalls}</span>
                      </div>
                      <div className={css.chips}>
                        {model.counts.commandCounts.map(entry => (
                          <span key={entry.name} className={css.chip}>
                            {entry.name === 'other' ? t('stats.other') : entry.name}
                            {' '}
                            <span className={css.chipCount}>{entry.count}</span>
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                </section>

                <section className={css.card} data-context-section="tokens" aria-label={t('tokens.title')}>
                  <div className={css.cardHead}>
                    <div>
                      <h2 className={css.cardTitle}>{t('tokens.title')}</h2>
                      <p className={css.cardSub}>{t('tokens.subtitle')}</p>
                    </div>
                    {model.tokens.cacheHitRate !== null && (
                      <span className={css.pill}>
                        {t('tokens.cacheHit', { value: formatPercent(model.tokens.cacheHitRate * 100, t) })}
                      </span>
                    )}
                  </div>
                  {model.tokens.total === 0
                    ? <div className={css.empty}>{t('tokens.empty')}</div>
                    : (
                      <>
                        <div className={css.chartWrap}>
                          <DonutChart
                            segments={tokenSegments}
                            total={model.tokens.total}
                            centerValue={formatTokens(model.tokens.total, t)}
                            centerLabel={t('tokens.total')}
                            ariaLabel={t('tokens.aria')}
                          />
                          <ul className={css.legend} aria-label={t('tokens.aria')}>
                            {model.tokens.buckets.map(bucket => (
                              <li key={bucket.category} className={css.legendRow}>
                                <span className={cx(css.swatch, tokenTone(bucket.category))} aria-hidden />
                                <span className={css.legendName}>{t(`token.${bucket.category}`)}</span>
                                <span className={css.legendValue}>{formatTokens(bucket.tokens, t)}</span>
                                <span className={css.legendPercent}>{formatPercent(bucket.tokens / model.tokens.total * 100, t)}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                        {tokenActivityPoints.length > 0 && (
                          <ActivityStrip
                            points={tokenActivityPoints}
                            ariaLabel={t('tokens.activityAria')}
                            selectedSeq={selectedRequest?.startSeq}
                            onSelect={selectTimelinePoint}
                          />
                        )}
                        {missingUsage > 0 && (
                          <p className={css.cardSub}>{t('tokens.missingUsage', { count: String(missingUsage) })}</p>
                        )}
                      </>
                    )}
                </section>

                <section className={css.card} data-context-section="current" aria-label={t('current.title')}>
                  <div className={css.cardHead}>
                    <div>
                      <h2 className={css.cardTitle}>{t('current.title')}</h2>
                      <p className={css.cardSub}>{t('current.subtitle')}</p>
                    </div>
                    {current?.model && (
                      <span className={css.currentModel}>{current.model}</span>
                    )}
                  </div>
                  {current === null
                    ? <div className={css.empty}>{t('current.empty')}</div>
                    : (
                      <>
                        <div className={css.currentHead}>
                          <span className={css.currentFigures}>
                            {current.window !== null
                              ? t('current.figures', {
                                used: formatTokens(current.tokens, t),
                                window: formatTokens(current.window, t),
                              })
                              : t('current.figuresNoWindow', { used: formatTokens(current.tokens, t) })}
                          </span>
                          {currentPercent !== null && (
                            <span className={css.currentPercent}>
                              {t('current.used', { percent: formatPercent(currentPercent, t) })}
                            </span>
                          )}
                        </div>
                        {currentPercent !== null && (
                          <div
                            className={css.meterTrack}
                            role="img"
                            aria-label={t('current.usageAria', { percent: formatPercent(currentPercent, t) })}
                          >
                            <div
                              className={css.meterFill}
                              style={{ width: `${Math.max(0, Math.min(100, currentPercent))}%` }}
                            />
                          </div>
                        )}
                        <StackedBar
                          segments={current.composition.buckets.map(bucket => ({
                            key: bucket.category, value: bucket.tokens, tone: tokenTone(bucket.category),
                          }))}
                          ariaLabel={t('current.aria')}
                        />
                        <ul className={css.legendRows}>
                          {current.composition.buckets.filter(bucket => bucket.tokens > 0).map(bucket => (
                            <li key={bucket.category} className={css.legendRow}>
                              <span className={cx(css.swatch, tokenTone(bucket.category))} aria-hidden />
                              <span className={css.legendName}>{t(`token.${bucket.category}`)}</span>
                              <span className={css.legendValue}>{formatTokens(bucket.tokens, t)}</span>
                              <span className={css.legendPercent}>
                                {formatPercent(bucket.tokens / Math.max(1, current.composition.total) * 100, t)}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </>
                    )}
                </section>
              </div>

              <div className={css.col}>
                <section className={css.card} data-context-section="timing" aria-label={t('timing.title')}>
                  <div className={css.cardHead}>
                    <div>
                      <h2 className={css.cardTitle}>{t('timing.title')}</h2>
                      <p className={css.cardSub}>{t('timing.subtitle')}</p>
                    </div>
                    {model.timing.outputSpeed !== null && formatSpeed(model.timing.outputSpeed) !== '' && (
                      <span className={css.pill}>
                        {t('timing.outputSpeed', { value: formatSpeed(model.timing.outputSpeed) })}
                      </span>
                    )}
                  </div>
                  {model.timing.totalMs === 0
                    ? <div className={css.empty}>{t('timing.empty')}</div>
                    : (
                      <>
                        <div className={css.chartWrap}>
                          <DonutChart
                            segments={timingSegments}
                            total={model.timing.totalMs}
                            centerValue={formatDuration(model.timing.totalMs, t)}
                            centerLabel={t('timing.total')}
                            ariaLabel={t('timing.aria')}
                          />
                          <ul className={css.legend}>
                            {model.timing.buckets.map(bucket => (
                              <li key={bucket.category} className={css.legendRow}>
                                <span className={cx(css.swatch, timingTone(bucket.category))} aria-hidden />
                                <span className={css.legendName}>{t(`timing.${bucket.category}`)}</span>
                                <span className={css.legendValue}>{formatDuration(bucket.ms, t)}</span>
                                <span className={css.legendPercent}>
                                  {formatPercent(bucket.ms / model.timing.totalMs * 100, t)}
                                </span>
                              </li>
                            ))}
                          </ul>
                        </div>
                        <StackedBar
                          segments={timingSegments}
                          ariaLabel={t('timing.aria')}
                        />
                        {timingActivityPoints.length > 0 && (
                          <ActivityStrip
                            points={timingActivityPoints}
                            ariaLabel={t('timing.activityAria')}
                            selectedSeq={selectedRequest?.startSeq}
                            onSelect={selectTimelinePoint}
                          />
                        )}
                      </>
                    )}
                </section>

                <ContextEventsCard key={sessionId} events={model.events} t={t} />
              </div>

              <section className={cx(css.card, css.span)} data-context-section="browser" aria-label={t('browser.title')}>
                <div className={css.cardHead}>
                  <div>
                    <h2 className={css.cardTitle}>{t('browser.title')}</h2>
                    <p className={css.cardSub}>{t('browser.subtitle')}</p>
                  </div>
                  <div className={css.headActions}>
                    <button
                      type="button"
                      className={css.dnaToggle}
                      aria-pressed={dnaMode}
                      title={t('dna.hint')}
                      onClick={() => { setDnaMode(value => !value) }}
                    >
                      {t('dna.mode')}
                    </button>
                  </div>
                </div>
                {selectedRequest === undefined || browserDisplay === null
                  ? <div className={css.empty}>{t('browser.empty')}</div>
                  : (
                    <>
                      <div className={css.panelToolbar}>
                        <div className={css.toggleGroup} role="group" aria-label={t('browser.modesAria')}>
                          {BROWSER_MODES.map(mode => (
                            <button
                              key={mode}
                              type="button"
                              className={css.toggle}
                              aria-pressed={browserMode === mode}
                              onClick={() => {
                                setBrowserMode(mode)
                                setExpandedGroup(null)
                              }}
                            >
                              {t(browserModeKey(mode))}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className={css.browserControls}>
                        <div className={css.buttonGroup} role="group" aria-label={t('browser.controls')}>
                          <button
                            type="button"
                            className={css.button}
                            disabled={selectedIndex <= 0}
                            onClick={() => { setBrowserIndex(Math.max(0, selectedIndex - 1)); setExpandedGroup(null) }}
                          >
                            {t('browser.previous')}
                          </button>
                          <button
                            type="button"
                            className={cx(css.button, selectedIndex === browser.length - 1 && css.buttonActive)}
                            onClick={() => { setBrowserIndex(browser.length - 1); setExpandedGroup(null) }}
                          >
                            {t('browser.current')}
                          </button>
                          <button
                            type="button"
                            className={css.button}
                            disabled={selectedIndex >= browser.length - 1}
                            onClick={() => { setBrowserIndex(Math.min(browser.length - 1, selectedIndex + 1)); setExpandedGroup(null) }}
                          >
                            {t('browser.next')}
                          </button>
                        </div>
                        <div className={css.browserSummary}>
                          <span>{t('browser.request', { index: String(selectedIndex + 1), total: String(browser.length) })}</span>
                          {selectedRequest.purpose === 'compaction' && (
                            <span className={css.compactionBadge}>{t('browser.compactionBadge')}</span>
                          )}
                          <span>{t('browser.tokensTotal', { value: formatTokens(browserDisplay.total, t) })}</span>
                          <span>{t('browser.estimatedActual', {
                            estimated: formatTokens(browserDisplay.estimated, t),
                            actual: browserDisplay.actual > 0
                              ? formatTokens(browserDisplay.actual, t)
                              : t('browser.actualUnknown'),
                          })}</span>
                        </div>
                      </div>
                      {browserDisplay.buckets.length > 0 && (
                        <StackedBar
                          segments={browserDisplay.buckets.map(bucket => ({
                            key: bucket.category, value: bucket.tokens, tone: tokenTone(bucket.category),
                          }))}
                          ariaLabel={t('browser.stackAria')}
                        />
                      )}
                      {browserDisplay.groups.length === 0
                        ? <div className={css.empty}>{t('browser.noDelta')}</div>
                        : (
                          <div className={css.groups} role="list" aria-label={t('browser.groupsAria')}>
                            {browserDisplay.groups.map((group) => {
                              const key = group.key
                              const expanded = dnaMode || expandedGroup === key
                              const hasItems = group.items.length > 0
                              return (
                                <div key={key} className={css.group} role="listitem">
                                  <button
                                    type="button"
                                    className={css.groupHeader}
                                    disabled={!hasItems}
                                    aria-expanded={hasItems ? expanded : undefined}
                                    onClick={() => { setExpandedGroup(expanded && !dnaMode ? null : key) }}
                                  >
                                    <span className={cx(css.swatch, BROWSER_TONE[key])} aria-hidden />
                                    <span className={css.groupLabel}>{t(groupLabelKey(key))}</span>
                                    <span className={css.groupCount}>{t('browser.groupCount', { count: String(group.count) })}</span>
                                    <span className={css.groupTokens}>
                                      {t('browser.itemTokens', { value: formatTokens(group.tokens, t) })}
                                    </span>
                                    {browserDisplay.showDelta && group.delta !== null && (
                                      <span className={cx(
                                        css.groupDelta,
                                        group.delta > 0 ? css.deltaPositive
                                          : group.delta < 0 ? css.deltaNegative : css.deltaNeutral,
                                      )}>
                                        {formatDelta(group.delta, t)}
                                      </span>
                                    )}
                                    <span className={css.groupPercent}>
                                      {formatPercent(group.tokens / Math.max(1, browserDisplay.total) * 100, t)}
                                    </span>
                                    {hasItems && <span className={cx(css.chevron, expanded && css.chevronOpen)} aria-hidden />}
                                  </button>
                                  {expanded && (
                                    <ul className={css.items}>
                                      {group.items.map(item => (
                                        <li key={item.id} className={css.item}>
                                          <span className={css.itemLabel}>
                                            {key === 'system'
                                              ? t('browser.systemItem')
                                              : key === 'tools'
                                                ? t('browser.toolsItem')
                                                : item.label ?? t(groupLabelKey(key))}
                                          </span>
                                          <span className={css.itemPreview}>{item.preview}</span>
                                          <span className={css.itemTokens}>
                                            {t('browser.itemTokens', { value: formatTokens(item.tokens, t) })}
                                          </span>
                                        </li>
                                      ))}
                                    </ul>
                                  )}
                                </div>
                              )
                            })}
                          </div>
                        )}
                    </>
                  )}
              </section>

              <section className={cx(css.card, css.span)} data-context-section="timeline" aria-label={t('timeline.title')}>
                <div className={css.cardHead}>
                  <div>
                    <h2 className={css.cardTitle}>{t('timeline.title')}</h2>
                    <p className={css.cardSub}>{t('timeline.subtitle')}</p>
                  </div>
                  <div className={css.headActions}>
                    <button
                      type="button"
                      className={css.dnaToggle}
                      aria-pressed={dnaMode}
                      title={t('dna.hint')}
                      onClick={() => { setDnaMode(value => !value) }}
                    >
                      {t('dna.mode')}
                    </button>
                    <div className={css.toggleGroup} role="group" aria-label={t('timeline.modeAria')}>
                      <button
                        type="button"
                        className={css.toggle}
                        aria-pressed={timelineMode === 'absolute'}
                        onClick={() => { setTimelineMode('absolute') }}
                      >
                        {t('timeline.absolute')}
                      </button>
                      <button
                        type="button"
                        className={css.toggle}
                        aria-pressed={timelineMode === 'delta'}
                        onClick={() => { setTimelineMode('delta') }}
                      >
                        {t('timeline.delta')}
                      </button>
                    </div>
                  </div>
                </div>
                <div className={css.panelToolbar}>
                  <div className={css.toggleGroup} role="group" aria-label={t('timeline.scopeAria')}>
                    {TIMELINE_SCOPES.map(scope => (
                      <button
                        key={scope}
                        type="button"
                        className={css.toggle}
                        aria-pressed={timelineScope === scope}
                        onClick={() => { setTimelineScope(scope) }}
                      >
                        {t(timelineScopeKey(scope))}
                      </button>
                    ))}
                  </div>
                  <div className={css.toggleGroup} role="group" aria-label={t('timeline.fitAria')}>
                    {TIMELINE_FITS.map(fit => (
                      <button
                        key={fit}
                        type="button"
                        className={css.toggle}
                        aria-pressed={timelineFit === fit}
                        onClick={() => { setTimelineFit(fit) }}
                      >
                        {t(timelineFitKey(fit))}
                      </button>
                    ))}
                  </div>
                  <select
                    className={css.select}
                    value={timelineRange}
                    aria-label={t('timeline.rangeAria')}
                    onChange={(event) => { setTimelineRange(event.target.value as TimelineRange) }}
                  >
                    {TIMELINE_RANGES.map(range => (
                      <option key={range} value={range}>{t(timelineRangeKey(range))}</option>
                    ))}
                  </select>
                </div>
                {model.timeline.length === 0
                  ? <div className={css.empty}>{t('timeline.empty')}</div>
                  : (
                    <TimelineChart
                      points={timelinePoints}
                      mode={timelineMode}
                      t={t}
                      selectedSeq={selectedRequest?.startSeq}
                      onSelect={selectTimelinePoint}
                      scope={timelineScope}
                      fit={timelineFit}
                      dna={dnaMode}
                      markers={timelineMarkers}
                    />
                  )}
              </section>

              <FileActivityCard key={`files:${sessionId}`} activity={model.files} t={t} />
              <CommandExecutionCard key={`commands:${sessionId}`} stats={model.commands} t={t} />
            </div>
          )}
        <p className={css.note}>{t('estimateNote')}</p>
      </div>
    </div>
  )
}
