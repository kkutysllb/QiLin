/** Chart primitives and the per-request context timeline. */
import { useState, type ReactNode } from 'react'
import {
  CONTEXT_TOKEN_CATEGORIES,
  type ContextBrowserGroupKey, type ContextTimelinePoint, type ContextTimingCategory,
  type ContextTokenCategory,
} from './context-model.ts'
import { cx, formatDelta, formatTokens, type ContextTranslate } from './format.ts'
import css from './ContextView.module.css'

const TOKEN_TONE: Readonly<Record<ContextTokenCategory, string | undefined>> = {
  system: css.toneSystem,
  tools: css.toneTools,
  user: css.toneUser,
  injected: css.toneInjected,
  skill: css.toneSkill,
  toolCalls: css.toneToolCalls,
  assistant: css.toneAssistant,
  reasoning: css.toneReasoning,
  reply: css.toneReply,
}

const TIMING_TONE: Readonly<Record<ContextTimingCategory, string | undefined>> = {
  modelWait: css.toneModelWait,
  modelThinking: css.toneModelThinking,
  modelReply: css.toneModelReply,
  toolArgs: css.toneToolArgs,
  toolExecution: css.toneToolExecution,
  overhead: css.toneOverhead,
}

/** Swatch tone for each browser group. */
export const BROWSER_TONE: Readonly<Record<ContextBrowserGroupKey, string | undefined>> = {
  system: css.toneSystem,
  tools: css.toneTools,
  user: css.toneUser,
  injected: css.toneInjected,
  skill: css.toneSkill,
  assistant: css.toneAssistant,
  toolResult: css.toneToolResult,
}

/** Category tone for token buckets. */
export function tokenTone(category: ContextTokenCategory): string | undefined {
  return TOKEN_TONE[category]
}

/** Category tone for timing buckets. */
export function timingTone(category: ContextTimingCategory): string | undefined {
  return TIMING_TONE[category]
}

/** One ring segment: a positive value and a CSS tone class. */
export interface RingSegment {
  readonly key: string
  readonly value: number
  readonly tone: string | undefined
}

/** Donut chart with a centered value and caption. */
export function DonutChart({ segments, total, centerValue, centerLabel, ariaLabel }: {
  segments: readonly RingSegment[]
  total: number
  centerValue: string
  centerLabel: string
  ariaLabel: string
}): ReactNode {
  const radius = 42
  const circumference = 2 * Math.PI * radius
  let offset = 0
  const visible = segments.filter(segment => segment.value > 0)
  return (
    <svg className={css.donut} viewBox="0 0 112 112" role="img" aria-label={ariaLabel}>
      <circle className={css.ringTrack} cx="56" cy="56" r={radius} />
      {visible.map((segment) => {
        const length = circumference * segment.value / Math.max(total, 1)
        const dash = Math.max(length - 0.8, 0.1)
        const element = (
          <circle
            key={segment.key}
            className={cx(css.ringSegment, css.stroke, segment.tone)}
            cx="56"
            cy="56"
            r={radius}
            strokeDasharray={`${dash} ${Math.max(circumference - dash, 0)}`}
            strokeDashoffset={-offset}
            transform="rotate(-90 56 56)"
          />
        )
        offset += length
        return element
      })}
      <text x="56" y="51" textAnchor="middle" className={css.donutTotal}>{centerValue}</text>
      <text x="56" y="65" textAnchor="middle" className={css.donutLabel}>{centerLabel}</text>
    </svg>
  )
}

/** Horizontal stacked composition bar; zero-total renders the empty track. */
export function StackedBar({ segments, ariaLabel }: {
  segments: readonly RingSegment[]
  ariaLabel: string
}): ReactNode {
  const total = segments.reduce((sum, segment) => sum + Math.max(0, segment.value), 0)
  return (
    <div className={css.barTrack} role="img" aria-label={ariaLabel}>
      {total > 0 && segments.filter(segment => segment.value > 0).map(segment => (
        <div
          key={segment.key}
          className={cx(css.barSegment, segment.tone)}
          style={{ width: `${segment.value / total * 100}%` }}
          data-category={segment.key}
        />
      ))}
    </div>
  )
}

const BAR_WIDTH = 14
const BAR_GAP = 2

/** One category's positive or negative change for a delta bar. */
interface DeltaSlice {
  readonly category: ContextTokenCategory
  readonly value: number
}

interface TimelineBar {
  readonly point: ContextTimelinePoint
  readonly total: number
  readonly lookup: ReadonlyMap<ContextTokenCategory, number>
  readonly positive: readonly DeltaSlice[]
  readonly negative: readonly DeltaSlice[]
}

function bucketLookup(point: ContextTimelinePoint): Map<ContextTokenCategory, number> {
  return new Map(point.buckets.map(bucket => [bucket.category, bucket.tokens]))
}

function totalOf(point: ContextTimelinePoint): number {
  return point.buckets.reduce((sum, bucket) => sum + Math.max(0, bucket.tokens), 0)
}

interface TurnRun {
  readonly key: string
  readonly turn: number | null
  readonly count: number
  readonly from: number
  readonly to: number
}

function turnRunsOf(points: readonly ContextTimelinePoint[]): TurnRun[] {
  const runs: TurnRun[] = []
  for (const [index, point] of points.entries()) {
    const last = runs.at(-1)
    if (last !== undefined && point.turn !== null && last.turn === point.turn) {
      runs[runs.length - 1] = { ...last, count: last.count + 1, to: index }
    } else {
      runs.push({ key: `${point.startSeq}:${index}`, turn: point.turn, count: 1, from: index, to: index })
    }
  }
  return runs
}

function barsOf(points: readonly ContextTimelinePoint[]): TimelineBar[] {
  const bars: TimelineBar[] = []
  let previous: ReadonlyMap<ContextTokenCategory, number> = new Map()
  for (const point of points) {
    const lookup = bucketLookup(point)
    const positive: DeltaSlice[] = []
    const negative: DeltaSlice[] = []
    for (const category of CONTEXT_TOKEN_CATEGORIES) {
      const difference = (lookup.get(category) ?? 0) - (previous.get(category) ?? 0)
      if (difference > 0) positive.push({ category, value: difference })
      else if (difference < 0) negative.push({ category, value: -difference })
    }
    bars.push({ point, total: Math.max(1, totalOf(point), point.inputTokens), lookup, positive, negative })
    previous = lookup
  }
  return bars
}

function hasDeltaSlice(row: TimelineBar, category: ContextTokenCategory): boolean {
  return row.positive.some(slice => slice.category === category)
    || row.negative.some(slice => slice.category === category)
}

/** Per-request stacked bars with a horizontally scrolling step timeline, turn labels, and a delta mode. */
export function TimelineChart({ points, mode, t, selectedSeq, onSelect }: {
  points: readonly ContextTimelinePoint[]
  mode: 'absolute' | 'delta'
  t: ContextTranslate
  selectedSeq?: number | null | undefined
  onSelect?: (startSeq: number) => void
}): ReactNode {
  const [hoverSeq, setHoverSeq] = useState<number | null>(null)
  const bars = barsOf(points)
  const maxTotal = Math.max(1, ...bars.map(bar => bar.total))
  const maxUp = Math.max(1, ...bars.map(bar => bar.positive.reduce((sum, slice) => sum + slice.value, 0)))
  const maxDown = Math.max(1, ...bars.map(bar => bar.negative.reduce((sum, slice) => sum + slice.value, 0)))
  const selectedIndex = selectedSeq === undefined || selectedSeq === null
    ? -1
    : points.findIndex(point => point.startSeq === selectedSeq)
  const hoveredIndex = hoverSeq === null ? -1 : points.findIndex(point => point.startSeq === hoverSeq)
  const infoIndex = hoveredIndex >= 0 ? hoveredIndex : selectedIndex >= 0 ? selectedIndex : points.length - 1
  const info = points[infoIndex]
  /* v8 ignore next -- the parent renders the chart only for a non-empty timeline */
  if (info === undefined) return null
  const infoLabel = info.purpose === 'compaction'
    ? t('timeline.compaction')
    : info.turn === null
      ? t('timeline.request', { index: infoIndex + 1 })
      : t('timeline.point', { turn: info.turn, step: info.step })
  const runs = turnRunsOf(points)
  const legendCategories = CONTEXT_TOKEN_CATEGORIES.filter(category =>
    bars.some(bar => (bar.lookup.get(category) ?? 0) > 0) || (mode === 'delta' && bars.some(bar => hasDeltaSlice(bar, category))))
  const axisLabels = mode === 'absolute'
    ? [
      formatTokens(maxTotal, t),
      formatTokens(Math.round(maxTotal * 3 / 4), t),
      formatTokens(Math.round(maxTotal / 2), t),
      formatTokens(Math.round(maxTotal / 4), t),
      '0',
    ]
    : [
      formatDelta(maxUp, t),
      formatDelta(Math.round(maxUp / 2), t),
      '0',
      formatDelta(-Math.round(maxDown / 2), t),
      formatDelta(-maxDown, t),
    ]
  const activeSeq = hoverSeq ?? selectedSeq ?? null

  return (
    <>
      <div className={css.timelineInfo}>
        <span className={css.timelineInfoStrong}>{infoLabel}</span>
        <span>{t('timeline.tokens', { value: formatTokens(info.inputTokens, t) })}</span>
        <span>{t('timeline.change', { value: formatDelta(info.delta, t) })}</span>
        <span>{t('timeline.hint')}</span>
      </div>
      <div className={css.timelineBody}>
        <div className={css.axisTicks} aria-hidden>
          {axisLabels.map((label, index) => (
            <span key={index} className={css.axisTick}>{label}</span>
          ))}
        </div>
        <div className={css.chartScroll}>
          <div className={css.chartCanvas}>
            <div className={css.chartsPlot}>
              {[0, 25, 50, 75, 100].map(percent => (
                <div
                  key={percent}
                  className={cx(css.gridLine, percent === 100 && css.gridLineBase, mode === 'delta' && percent === 50 && css.gridLineZero)}
                  style={{ top: `${percent}%` }}
                  aria-hidden
                />
              ))}
              <div className={css.barsRow} role="group" aria-label={t('timeline.aria')}>
                {bars.map((bar, index) => {
                  const { point, total, positive, negative } = bar
                  const selected = point.startSeq === selectedSeq
                  const hovered = point.startSeq === hoverSeq
                  const up = positive.reduce((sum, slice) => sum + slice.value, 0)
                  const down = negative.reduce((sum, slice) => sum + slice.value, 0)
                  const label = point.purpose === 'compaction'
                    ? t('timeline.compaction')
                    : point.turn === null
                      ? t('timeline.request', { index: index + 1 })
                      : t('timeline.point', { turn: point.turn, step: point.step })
                  const tokensLabel = t('timeline.tokens', { value: formatTokens(point.inputTokens, t) })
                  const aria = `${label} · ${tokensLabel} · ${formatDelta(point.delta, t)}`
                  return (
                    <button
                      key={point.startSeq}
                      type="button"
                      className={cx(css.barButton, selected && css.barButtonSelected, hovered && css.barButtonHovered)}
                      style={{ width: `${BAR_WIDTH}px` }}
                      data-start-seq={point.startSeq}
                      aria-label={aria}
                      aria-pressed={selected}
                      title={aria}
                      onMouseEnter={() => { setHoverSeq(point.startSeq) }}
                      onMouseLeave={() => { setHoverSeq(null) }}
                      onFocus={() => { setHoverSeq(point.startSeq) }}
                      onBlur={() => { setHoverSeq(null) }}
                      onClick={() => { onSelect?.(point.startSeq) }}
                    >
                      {mode === 'absolute'
                        ? (
                          <span
                            className={css.barStack}
                            style={{ height: `${Math.min(100, total / maxTotal * 100)}%` }}
                          >
                            {point.buckets.filter(bucket => bucket.tokens > 0).map(bucket => (
                              <span
                                key={bucket.category}
                                className={cx(css.columnSegment, TOKEN_TONE[bucket.category])}
                                style={{ height: `${bucket.tokens / total * 100}%` }}
                                data-category={bucket.category}
                              />
                            ))}
                          </span>
                        )
                        : (
                          <>
                            <span
                              className={css.barStackUp}
                              style={{ height: `${Math.min(50, up / maxUp * 50)}%` }}
                            >
                              {positive.map(slice => (
                                <span
                                  key={slice.category}
                                  className={cx(css.columnSegment, TOKEN_TONE[slice.category])}
                                  style={{ height: `${slice.value / Math.max(1, up) * 100}%` }}
                                  data-category={slice.category}
                                />
                              ))}
                            </span>
                            <span
                              className={css.barStackDown}
                              style={{ height: `${Math.min(50, down / maxDown * 50)}%` }}
                            >
                              {negative.map(slice => (
                                <span
                                  key={slice.category}
                                  className={cx(css.columnSegment, css.columnSegmentDown, TOKEN_TONE[slice.category])}
                                  style={{ height: `${slice.value / Math.max(1, down) * 100}%` }}
                                  data-category={slice.category}
                                />
                              ))}
                            </span>
                          </>
                        )}
                    </button>
                  )
                })}
              </div>
            </div>
            <div className={css.turnsRow}>
              {runs.map((run) => {
                const width = run.count * BAR_WIDTH + (run.count - 1) * BAR_GAP
                const fullLabel = run.turn === null
                  ? t('timeline.compaction')
                  : run.count > 1
                    ? t('timeline.turnSteps', { turn: String(run.turn), count: String(run.count) })
                    : t('timeline.turn', { turn: String(run.turn) })
                const label = run.turn === null
                  ? t('timeline.compaction')
                  : width < 30
                    ? t('timeline.turnShort', { turn: String(run.turn) })
                    : t('timeline.turn', { turn: String(run.turn) })
                const active = runs.some(entry => entry.key === run.key
                  && points.slice(entry.from, entry.to + 1).some(point => point.startSeq === activeSeq))
                return (
                  <span
                    key={run.key}
                    className={cx(css.turnLabel, active && css.turnLabelActive)}
                    style={{ width: `${width}px` }}
                    title={fullLabel}
                  >
                    {label}
                  </span>
                )
              })}
            </div>
          </div>
        </div>
      </div>
      {legendCategories.length > 0 && (
        <ul className={css.timelineLegend}>
          {legendCategories.map(category => (
            <li key={category} className={css.legendRow}>
              <span className={cx(css.swatch, TOKEN_TONE[category])} aria-hidden />
              <span className={css.legendName}>{t(`token.${category}`)}</span>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
