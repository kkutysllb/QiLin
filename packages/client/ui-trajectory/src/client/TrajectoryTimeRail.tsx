/**
 * Record timing overview above the trajectory canvas. Markers sit at their
 * recorded time on a linear axis; timed records extend into a lane-coloured
 * bar for their wall-time duration. Selecting a marker selects and centers the
 * record in the canvas.
 */
import { useMemo, type ReactNode } from 'react'
import type { TrajectoryTranslate } from './locales.ts'
import { clockLabel, durationLabel } from './trajectory-format.ts'
import {
  flowSpanOf, nodeOffsetPercent, recordedDurationOf,
} from './trajectory-flow.ts'
import type { TrajectoryGraphNode } from './trajectory-graph.ts'
import css from './TrajectoryTimeRail.module.css'

/** Props of the record timing overview. */
export interface TrajectoryTimeRailProps {
  /** Windowed records in ledger order. */
  readonly nodes: readonly TrajectoryGraphNode[]
  readonly selectedId: string | null
  readonly onSelect: (id: string) => void
  readonly t: TrajectoryTranslate
}

/** Vertical grid ticks across the axis. */
const TICKS: readonly number[] = [0, 25, 50, 75, 100]

/**
 * Render the timing overview, or nothing without a positive recorded span.
 * @param props - nodes, selection, selection callback, and copy.
 * @returns the timing rail.
 */
export function TrajectoryTimeRail({ nodes, selectedId, onSelect, t }: TrajectoryTimeRailProps): ReactNode {
  const span = useMemo(() => flowSpanOf(nodes), [nodes])
  if (span === null || span.span <= 0) return null
  const timed = nodes.filter(node => node.time > 0)
  return (
    <div className={css.root} data-trajectory-timing role="group" aria-label={t('graph.timing.rail')}>
      <div className={css.head}>
        <span className={css.title}>{t('graph.timing.title')}</span>
        <span className={css.range}>{t('graph.timing.range', { start: clockLabel(span.start), end: clockLabel(span.end) })}</span>
        <span className={css.total}>{t('graph.timing.total', { duration: durationLabel(span.span, t) })}</span>
        <span className={css.hint}>{t('graph.timing.hint')}</span>
      </div>
      <div className={css.track}>
        {TICKS.map(tick => (
          <span key={tick} className={css.gridTick} style={{ left: `${tick}%` }} aria-hidden />
        ))}
        {timed.map((node) => {
          const left = nodeOffsetPercent(node.time, span)
          const duration = recordedDurationOf(node)
          const width = duration === undefined
            ? undefined
            : Math.min(100 - left, Math.max(0.4, (duration / span.span) * 100))
          const selected = node.id === selectedId
          const time = clockLabel(node.time)
          const label = duration === undefined
            ? t('graph.rail.jump', { label: node.label, time })
            : t('graph.rail.jumpDuration', { label: node.label, time, duration: durationLabel(duration, t) })
          return (
            <button
              key={node.id}
              type="button"
              className={duration === undefined ? css.marker : css.bar}
              data-flow-marker={node.id}
              data-lane={node.lane}
              style={{ left: `${left}%`, ...(width === undefined ? {} : { width: `${width}%` }) }}
              aria-label={label}
              aria-pressed={selected}
              title={label}
              onClick={() => { onSelect(node.id) }}
            />
          )
        })}
      </div>
    </div>
  )
}
