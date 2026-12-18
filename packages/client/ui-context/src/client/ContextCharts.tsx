/** SVG legends, rings, bars, and the per-request context timeline. */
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

const CHART_WIDTH = 720
const CHART_HEIGHT = 220
const PAD_LEFT = 10
const PAD_RIGHT = 10
const PAD_TOP = 16
const PAD_BOTTOM = 16

function bucketValue(point: ContextTimelinePoint, category: ContextTokenCategory): number {
  return point.buckets.find(bucket => bucket.category === category)?.tokens ?? 0
}

/** Per-request context timeline with an absolute stacked overview and a delta view. */
export function TimelineChart({ points, mode, t, selectedSeq, onSelect }: {
  points: readonly ContextTimelinePoint[]
  mode: 'absolute' | 'delta'
  t: ContextTranslate
  selectedSeq?: number | null | undefined
  onSelect?: (startSeq: number) => void
}): ReactNode {
  const [hoverIndex, setHoverIndex] = useState<number | null>(null)
  const count = points.length
  const plotWidth = CHART_WIDTH - PAD_LEFT - PAD_RIGHT
  const plotHeight = CHART_HEIGHT - PAD_TOP - PAD_BOTTOM
  const columnWidth = plotWidth / count
  const xOf = (index: number): number => PAD_LEFT + (index + 0.5) * columnWidth
  const categories = CONTEXT_TOKEN_CATEGORIES.filter(category =>
    points.some(point => bucketValue(point, category) > 0))
  const maxInput = Math.max(1, ...points.map(point => point.inputTokens))
  const maxAbsDelta = Math.max(1, ...points.map(point => Math.abs(point.delta)))
  const yOfInput = (value: number): number => PAD_TOP + plotHeight - Math.max(0, value) / maxInput * plotHeight
  const middleY = PAD_TOP + plotHeight / 2
  const yOfDelta = (value: number): number => middleY - value / maxAbsDelta * (plotHeight / 2)
  const selectedIndex = selectedSeq === undefined || selectedSeq === null
    ? null
    : points.findIndex(point => point.startSeq === selectedSeq)
  const infoIndex = hoverIndex ?? (selectedIndex !== null && selectedIndex >= 0 ? selectedIndex : count - 1)
  const info = points[infoIndex]
  /* v8 ignore next -- the parent renders the chart only for a non-empty timeline */
  if (info === undefined) return null
  const infoLabel = info.purpose === 'compaction'
    ? t('timeline.compaction')
    : info.turn === null
      ? t('timeline.request', { index: infoIndex + 1 })
      : t('timeline.point', { turn: info.turn, step: info.step })

  return (
    <>
      <div className={css.timelineInfo}>
        <span className={css.timelineInfoStrong}>{infoLabel}</span>
        <span>{t('timeline.tokens', { value: formatTokens(info.inputTokens, t) })}</span>
        <span>{t('timeline.change', { value: formatDelta(info.delta, t) })}</span>
        <span>{t('timeline.hint')}</span>
      </div>
      <svg
        className={css.timelineSvg}
        viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
        role="img"
        aria-label={t('timeline.aria')}
      >
        {mode === 'absolute' && (
          <>
            <line
              className={css.axisLine}
              x1={PAD_LEFT}
              x2={CHART_WIDTH - PAD_RIGHT}
              y1={PAD_TOP + plotHeight}
              y2={PAD_TOP + plotHeight}
            />
            <text className={css.axisLabel} x={PAD_LEFT} y={PAD_TOP - 5}>
              {t('timeline.axisMax', { value: formatTokens(maxInput, t) })}
            </text>
            {count === 1 ? (
              (() => {
                let cumulative = 0
                const firstPoint = points[0]
                /* v8 ignore next -- the single-point branch is gated on count === 1 */
                if (firstPoint === undefined) return null
                return categories.map((category) => {
                  const value = bucketValue(firstPoint, category)
                  const height = value / maxInput * plotHeight
                  const y = PAD_TOP + plotHeight - cumulative - height
                  cumulative += height
                  return (
                    <rect
                      key={category}
                      x={CHART_WIDTH / 2 - 24}
                      y={y}
                      width={48}
                      height={Math.max(0, height)}
                      className={cx(css.fill, TOKEN_TONE[category])}
                      data-category={category}
                    />
                  )
                })
              })()
            ) : categories.map((category) => {
              const upper: string[] = []
              const lower: string[] = []
              let running = 0
              for (const [index, point] of points.entries()) {
                running += bucketValue(point, category)
                upper.push(`${index === 0 ? 'M' : 'L'} ${xOf(index).toFixed(2)} ${yOfInput(running).toFixed(2)}`)
              }
              let lowerRunning = 0
              for (const [offset, point] of [...points].reverse().entries()) {
                const index = count - 1 - offset
                lower.push(`L ${xOf(index).toFixed(2)} ${yOfInput(lowerRunning).toFixed(2)}`)
                lowerRunning += bucketValue(point, category)
              }
              return (
                <path
                  key={category}
                  d={`${upper.join(' ')} ${lower.join(' ')} Z`}
                  className={cx(css.area, TOKEN_TONE[category])}
                  data-category={category}
                />
              )
            })}
          </>
        )}
        {mode === 'delta' && (
          <>
            <line
              className={css.zeroLine}
              x1={PAD_LEFT}
              x2={CHART_WIDTH - PAD_RIGHT}
              y1={middleY}
              y2={middleY}
            />
            <text className={css.axisLabel} x={PAD_LEFT} y={PAD_TOP - 5}>
              {formatDelta(maxAbsDelta, t)}
            </text>
            <text className={css.axisLabel} x={PAD_LEFT} y={CHART_HEIGHT - 3}>
              {formatDelta(-maxAbsDelta, t)}
            </text>
            {points.map((point, index) => {
              if (point.delta === 0) return null
              const barWidth = count === 1 ? 48 : Math.max(4, Math.min(26, columnWidth * 0.6))
              const y = yOfDelta(point.delta)
              const top = Math.min(middleY, y)
              const height = Math.abs(y - middleY)
              return (
                <rect
                  key={point.startSeq}
                  x={xOf(index) - barWidth / 2}
                  y={top}
                  width={barWidth}
                  height={Math.max(1, height)}
                  className={point.delta >= 0 ? css.deltaBarPositive : css.deltaBarNegative}
                />
              )
            })}
          </>
        )}
        {points.map((point, index) => {
          const label = point.purpose === 'compaction'
            ? t('timeline.compaction')
            : point.turn === null
              ? t('timeline.request', { index: index + 1 })
              : t('timeline.point', { turn: point.turn, step: point.step })
          const tokensLabel = t('timeline.tokens', { value: formatTokens(point.inputTokens, t) })
          const title = `${label} · ${tokensLabel} · ${formatDelta(point.delta, t)}`
          return (
            <rect
              key={point.startSeq}
              className={cx(css.columnHit, hoverIndex === index && css.columnHover)}
              x={PAD_LEFT + index * columnWidth}
              y={PAD_TOP}
              width={columnWidth}
              height={plotHeight}
              data-start-seq={point.startSeq}
              onMouseEnter={() => { setHoverIndex(index) }}
              onMouseLeave={() => { setHoverIndex(null) }}
              onClick={() => { onSelect?.(point.startSeq) }}
            >
              <title>{title}</title>
            </rect>
          )
        })}
      </svg>
      {mode === 'absolute' && categories.length > 0 && (
        <ul className={css.timelineLegend}>
          {categories.map(category => (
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
