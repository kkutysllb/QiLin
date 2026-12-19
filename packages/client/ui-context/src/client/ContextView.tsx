/** Built-in Context View: read-only dashboard over the loaded Session's Trajectory snapshot. */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { PropsLocale, PropsRuntime } from '@qilin-agent/client-ui-slots'
// Type-only contract imports pull the slot, standard-props, and projection declarations.
import type {} from '@qilin-agent/client-ui-conversation/client'
import type {} from '@qilin-agent/client-ui-session/client'
import type {} from '@qilin-agent/client-ui-trajectory/client'
import type {} from '@qilin-agent/token-meter/client'
import { BROWSER_TONE, DonutChart, StackedBar, TimelineChart, timingTone, tokenTone } from './ContextCharts.tsx'
import {
  buildContextModel, type ContextBrowserGroupKey,
} from './context-model.ts'
import { cx, formatDuration, formatPercent, formatSpeed, formatTokens } from './format.ts'
import { NS, type ContextKey } from './locales.ts'
import css from './ContextView.module.css'

/** Composed props of the Context Conversation View. */
export type ContextViewProps = PropsRuntime<'conversation.view'> & PropsLocale<typeof NS>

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

/** Render the session's Context dashboard. */
export function ContextView(props: ContextViewProps): ReactNode {
  const { useTrajectory, useProjection, t, sessionId } = props
  const snapshot = useTrajectory(value => value)
  const pressure = useProjection('contextPressure')
  const model = useMemo(() => buildContextModel(snapshot, pressure), [snapshot, pressure])
  const [browserIndex, setBrowserIndex] = useState<number | null>(null)
  const [expandedGroup, setExpandedGroup] = useState<ContextBrowserGroupKey | null>(null)
  const [timelineMode, setTimelineMode] = useState<'absolute' | 'delta'>('absolute')
  const rootRef = useRef<HTMLDivElement>(null)
  const focusRequest = props.viewRequest ?? null
  const completeViewRequest = props.completeViewRequest

  useEffect(() => {
    setBrowserIndex(null)
    setExpandedGroup(null)
    setTimelineMode('absolute')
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
          : focus === 'current' ? 'current' : 'stats'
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
  const missingUsage = browser.filter(request => request.inputTokens === 0).length
  const current = model.current
  const tokenSegments = model.tokens.buckets.map(bucket => ({
    key: bucket.category, value: bucket.tokens, tone: tokenTone(bucket.category),
  }))
  const timingSegments = model.timing.buckets.map(bucket => ({
    key: bucket.category, value: bucket.ms, tone: timingTone(bucket.category),
  }))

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
                          {current.percent !== null && (
                            <span className={css.currentPercent}>
                              {t('current.used', { percent: formatPercent(current.percent, t) })}
                            </span>
                          )}
                        </div>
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

                <section className={css.card} data-context-section="timeline" aria-label={t('timeline.title')}>
                  <div className={css.cardHead}>
                    <div>
                      <h2 className={css.cardTitle}>{t('timeline.title')}</h2>
                      <p className={css.cardSub}>{t('timeline.subtitle')}</p>
                    </div>
                    <div className={css.toggleGroup}>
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
                  {model.timeline.length === 0
                    ? <div className={css.empty}>{t('timeline.empty')}</div>
                    : (
                      <TimelineChart
                        points={model.timeline}
                        mode={timelineMode}
                        t={t}
                        selectedSeq={selectedRequest?.startSeq}
                        onSelect={selectTimelinePoint}
                      />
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
                      </>
                    )}
                </section>

                <section className={css.card} data-context-section="browser" aria-label={t('browser.title')}>
                  <div className={css.cardHead}>
                    <div>
                      <h2 className={css.cardTitle}>{t('browser.title')}</h2>
                      <p className={css.cardSub}>{t('browser.subtitle')}</p>
                    </div>
                  </div>
                  {selectedRequest === undefined
                    ? <div className={css.empty}>{t('browser.empty')}</div>
                    : (
                      <>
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
                            <span>{t('browser.tokensTotal', { value: formatTokens(selectedRequest.composition.total, t) })}</span>
                          </div>
                        </div>
                        <div className={css.groups} role="list" aria-label={t('browser.groupsAria')}>
                          {selectedRequest.composition.groups.map((group) => {
                            const key = group.key
                            const expanded = expandedGroup === key
                            const hasItems = group.items.length > 0
                            return (
                              <div key={key} className={css.group} role="listitem">
                                <button
                                  type="button"
                                  className={css.groupHeader}
                                  disabled={!hasItems}
                                  aria-expanded={hasItems ? expanded : undefined}
                                  onClick={() => { setExpandedGroup(expanded ? null : key) }}
                                >
                                  <span className={cx(css.swatch, BROWSER_TONE[key])} aria-hidden />
                                  <span className={css.groupLabel}>{t(groupLabelKey(key))}</span>
                                  <span className={css.groupCount}>{t('browser.groupCount', { count: String(group.count) })}</span>
                                  <span className={css.groupTokens}>
                                    {t('browser.itemTokens', { value: formatTokens(group.tokens, t) })}
                                  </span>
                                  <span className={css.groupPercent}>
                                    {formatPercent(group.tokens / Math.max(1, selectedRequest.composition.total) * 100, t)}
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
                      </>
                    )}
                </section>
              </div>
            </div>
          )}
        <p className={css.note}>{t('estimateNote')}</p>
      </div>
    </div>
  )
}
