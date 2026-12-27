/**
 * Fleet timeline: active-bucket context additions across the agent family and
 * the live token-usage ledger. Hovering or pinning a bucket switches the ledger
 * from cumulative token usage to that bucket's added context.
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { SessionId } from '@qilin-agent/session/types'
import type { TranslateNS } from '@qilin-agent/client-ui-slots'
import { agentHueOf } from './pulse-model.ts'
import {
  formatSquadClock, formatSquadDuration, formatSquadTokens,
  type CollaborationEvent, type SquadAgent,
} from './squad-model.ts'
import {
  buildFleetTimeline, fleetAxisTicks, fleetBucketIndex, fleetLedgerRows,
  type FleetTimelineModel,
} from './fleet-model.ts'
import type { NS } from './locales.ts'
import css from './FleetTimeline.module.css'

/** Props of the Fleet timeline band. */
export interface FleetTimelineProps {
  readonly agents: readonly SquadAgent[]
  readonly events: readonly CollaborationEvent[]
  readonly selectedAgentId: SessionId | null
  readonly onSelectAgent: (id: SessionId | null) => void
  readonly t: TranslateNS<typeof NS>
}

const VIEW_WIDTH = 1000
const PLOT_TOP = 10
const PLOT_BOTTOM = 154
const PLOT_HEIGHT = PLOT_BOTTOM - PLOT_TOP

function yOf(value: number, max: number): number {
  return PLOT_BOTTOM - Math.min(1, Math.max(0, value / Math.max(1, max))) * PLOT_HEIGHT
}

function edgeX(index: number, count: number): number {
  return index / Math.max(1, count) * VIEW_WIDTH
}

function areaPath(top: readonly number[], base: readonly number[], max: number): string {
  const count = top.length
  if (count === 0) return ''
  let path = 'M 0 ' + yOf(base[0] ?? 0, max).toFixed(2)
  for (let index = 0; index < count; index++) {
    path += ' H ' + edgeX(index + 1, count).toFixed(2)
    if (index < count - 1) path += ' V ' + yOf(top[index + 1] ?? 0, max).toFixed(2)
    else path += ' V ' + yOf(top[index] ?? 0, max).toFixed(2)
  }
  for (let index = count - 1; index >= 0; index--) {
    path += ' H ' + edgeX(index, count).toFixed(2)
    if (index > 0) path += ' V ' + yOf(base[index - 1] ?? 0, max).toFixed(2)
  }
  return path + ' z'
}

function linePath(values: readonly number[], max: number): string {
  const count = values.length
  if (count === 0) return ''
  let path = 'M 0 ' + yOf(values[0] ?? 0, max).toFixed(2)
  for (let index = 0; index < count; index++) {
    path += ' H ' + edgeX(index + 1, count).toFixed(2)
    if (index < count - 1) path += ' V ' + yOf(values[index + 1] ?? 0, max).toFixed(2)
  }
  return path
}

function barsOf(model: FleetTimelineModel): {
  readonly otherLayers: readonly { readonly id: SessionId; readonly hue: string; readonly path: string }[]
  readonly currentArea: string
  readonly currentLine: string
} {
  const currentMax = Math.max(1, model.peak)
  const otherMax = Math.max(1, ...model.buckets.map(bucket => bucket.other))
  const zeros = Array.from({ length: model.bucketCount }, () => 0)
  let base = zeros
  const otherLayers: { id: SessionId; hue: string; path: string }[] = []
  for (const series of model.others) {
    if (series.total <= 0) continue
    const top = base.map((value, index) => value + (series.values[index] ?? 0))
    otherLayers.push({
      id: series.agent.id,
      hue: agentHueOf(series.agent),
      path: areaPath(top, base, otherMax),
    })
    base = top
  }
  return {
    otherLayers,
    currentArea: areaPath(model.currentSeries.values, zeros, currentMax),
    currentLine: linePath(model.currentSeries.values, currentMax),
  }
}

function BarGlyph(): ReactNode {
  return (
    <svg viewBox="0 0 16 16" width="13" height="13" fill="none" aria-hidden="true">
      <path d="M3 13V9M8 13V4M13 13V7" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  )
}

/** Render the Fleet timeline band with its token ledger. */
export function FleetTimeline({ agents, events, selectedAgentId, onSelectAgent, t }: FleetTimelineProps): ReactNode {
  const model = useMemo(() => buildFleetTimeline(agents, events), [agents, events])
  const [hoverIdx, setHoverIdx] = useState<number | null>(null)
  const [pinnedIdx, setPinnedIdx] = useState<number | null>(null)
  const [selectedWaveId, setSelectedWaveId] = useState<string | null>(null)
  const plotRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setPinnedIdx(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => { window.removeEventListener('keydown', onKeyDown) }
  }, [])

  if (model === null) {
    return (
      <div className={css.fleetBand} data-fleet-timeline>
        <section className={css.fleetCard} aria-label={t('fleet.increment.aria')}>
          <div className={css.fleetHead}>
            <h3 className={css.fleetTitle}><span className={css.fleetMark}><BarGlyph /></span>{t('fleet.increment.title')}</h3>
          </div>
          <p className={css.fleetEmpty}>{t('fleet.increment.empty')}</p>
        </section>
      </div>
    )
  }

  const paths = barsOf(model)
  const ticks = fleetAxisTicks(model)
  const activeCandidate = hoverIdx ?? pinnedIdx
  const activeIdx = activeCandidate !== null && activeCandidate >= 0 && activeCandidate < model.bucketCount
    ? activeCandidate
    : null
  const activeBucket = activeIdx === null ? undefined : model.buckets[activeIdx]
  const ledgerRows = fleetLedgerRows(model, activeIdx)
  const selectedWave = model.waves.find(wave => wave.id === selectedWaveId)
  const waveAgents = selectedWave === undefined ? null : new Set(selectedWave.agentIds)
  const activeX = activeIdx === null ? 0 : (activeIdx + 0.5) / model.bucketCount * VIEW_WIDTH
  const flagEvents = events.filter(event => event.kind === 'delegation')
    .map((event) => {
      const index = fleetBucketIndex(model, event.time)
      if (index === null) return null
      return { event, index, hue: agentHueOf(event.target) }
    })
    .filter((flag): flag is { event: Extract<CollaborationEvent, { kind: 'delegation' }>; index: number; hue: string } => flag !== null)

  const indexAt = (clientX: number): number | null => {
    const rect = plotRef.current?.getBoundingClientRect()
    if (rect === undefined || rect.width <= 0) return null
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width))
    return Math.min(model.bucketCount - 1, Math.max(0, Math.floor(ratio * model.bucketCount)))
  }

  return (
    <div className={css.fleetBand} data-fleet-timeline>
      <section className={css.fleetCard + ' ' + css.fleetMain} aria-label={t('fleet.increment.aria')}>
        <div className={css.fleetHead}>
          <h3 className={css.fleetTitle}><span className={css.fleetMark}><BarGlyph /></span>{t('fleet.increment.title')}</h3>
          <div className={css.fleetHeadSide}>
            <span className={css.fleetHint}>{t('fleet.increment.hint')}</span>
            <span className={css.fleetWindow}>{t('fleet.increment.activeWindow', {
              n: formatSquadDuration(model.activeDurationMs, t),
            })}</span>
          </div>
        </div>
        <div className={css.fleetBody}>
          <div className={css.fleetStats}>
            <div className={css.fleetStat}>
              <span className={css.fleetStatLabel}>{t('fleet.increment.currentAdded')}</span>
              <strong className={css.fleetStatValue}>{'+' + formatSquadTokens(model.currentTotal, t)}</strong>
              <span className={css.fleetStatMeta}>{t('fleet.increment.stepsPeak', {
                steps: String(model.currentSteps), peak: formatSquadTokens(model.peak, t),
              })}</span>
            </div>
            {model.others.length > 0 && (
              <div className={css.fleetStat}>
                <span className={css.fleetStatLabel}>{t('fleet.increment.others')}</span>
                <strong className={css.fleetStatValue}>{'+' + formatSquadTokens(model.otherTotal, t)}</strong>
                <span className={css.fleetStatMeta}>{t('fleet.increment.agentSteps', {
                  agents: String(model.others.length), steps: String(model.otherSteps),
                })}</span>
              </div>
            )}
          </div>
          <div className={css.fleetChartCol}>
            {model.waves.length > 0 && (
              <div className={css.fleetWaves}>
                {model.waves.map(wave => (
                  <button
                    key={wave.id}
                    type="button"
                    className={css.fleetWave}
                    style={{
                      left: Math.min(96, wave.startIdx / model.bucketCount * 100) + '%',
                      '--wave-hue': wave.hue,
                    } as CSSProperties}
                    aria-pressed={selectedWaveId === wave.id}
                    aria-label={t('fleet.increment.wave', { n: String(wave.index).padStart(2, '0') })}
                    title={t('fleet.increment.wave', { n: String(wave.index).padStart(2, '0') })}
                    onClick={() => { setSelectedWaveId(current => current === wave.id ? null : wave.id) }}
                  >
                    {String(wave.index).padStart(2, '0')}
                  </button>
                ))}
              </div>
            )}
            <div
              ref={plotRef}
              className={css.fleetPlot}
              role="group"
              aria-label={t('fleet.increment.chartAria')}
              onPointerMove={(event) => { setHoverIdx(indexAt(event.clientX)) }}
              onPointerLeave={() => { setHoverIdx(null) }}
              onClick={(event) => {
                const index = indexAt(event.clientX)
                if (index === null) return
                setPinnedIdx(current => current === index ? null : index)
              }}
            >
              <svg className={css.fleetSvg} viewBox={'0 0 ' + VIEW_WIDTH + ' ' + (PLOT_BOTTOM + 6)} preserveAspectRatio="none" aria-hidden>
                {[0, 0.25, 0.5, 0.75, 1].map(fraction => (
                  <line
                    key={fraction}
                    className={css.fleetGrid}
                    x1="0"
                    x2={VIEW_WIDTH}
                    y1={PLOT_BOTTOM - fraction * PLOT_HEIGHT}
                    y2={PLOT_BOTTOM - fraction * PLOT_HEIGHT}
                  />
                ))}
                {paths.otherLayers.map(layer => (
                  <path
                    key={layer.id}
                    className={css.fleetOtherLayer}
                    d={layer.path}
                    style={{ '--layer-hue': layer.hue } as CSSProperties}
                  />
                ))}
                <path className={css.fleetCurrentArea} d={paths.currentArea} />
                <path className={css.fleetCurrentLine} d={paths.currentLine} />
                {activeIdx !== null && (
                  <line
                    className={css.fleetCursor}
                    x1={activeX}
                    x2={activeX}
                    y1={PLOT_TOP - 4}
                    y2={PLOT_BOTTOM}
                  />
                )}
              </svg>
            </div>
            <div className={css.fleetAxis} aria-hidden>
              {ticks.map(tick => (
                <span
                  key={tick.fraction + ':' + tick.label}
                  className={tick.fraction >= 1 ? css.fleetAxisTick + ' ' + css.fleetAxisTickLast : css.fleetAxisTick}
                  style={{ left: tick.fraction * 100 + '%' }}
                >
                  {tick.label}
                </span>
              ))}
            </div>
            {flagEvents.length > 0 && (
              <div className={css.fleetFlags} aria-label={t('fleet.increment.flagsAria')}>
                {flagEvents.map(({ event, index, hue }) => (
                  <span
                    key={event.id}
                    className={css.fleetFlag}
                    data-fleet-flag={event.id}
                    style={{
                      left: (index + 0.5) / model.bucketCount * 100 + '%',
                      '--flag-hue': hue,
                    } as CSSProperties}
                    title={formatSquadClock(event.time) + ' · ' + t('squad.timeline.row', {
                      parent: event.senderLabel, child: event.target.label,
                    })}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      </section>
      <aside className={css.fleetCard + ' ' + css.fleetSide} aria-label={t('fleet.increment.ledgerAria')}>
        <div className={css.fleetSideHead}>
          <h3 className={css.fleetSideTitle}>
            {activeIdx === null ? t('fleet.increment.ledgerFull') : t('fleet.increment.ledgerMinute')}
          </h3>
          <span className={css.fleetTag}>
            {activeIdx === null
              ? t('fleet.increment.tagTotal')
              : pinnedIdx !== null ? t('fleet.increment.pinned') : t('fleet.increment.tagMinute')}
          </span>
        </div>
        <div className={css.fleetTotal}>
          {formatSquadTokens(activeIdx === null ? model.totalTokens : activeBucket?.total ?? 0, t)}
        </div>
        <div className={css.fleetTotalMeta}>{t('fleet.increment.agentSteps', {
          agents: String(agents.length), steps: String(model.totalSteps),
        })}</div>
        <div className={css.fleetCaption}>
          {activeIdx === null ? t('fleet.increment.captionFull') : t('fleet.increment.captionMinute')}
        </div>
        <div className={css.fleetRows} data-fleet-ledger-rows>
          {ledgerRows.map((row) => {
            const selected = selectedAgentId === row.agent.id
            const inWave = waveAgents !== null && waveAgents.has(row.agent.id)
            const dimmed = waveAgents !== null && !inWave
            return (
              <button
                key={row.agent.id}
                type="button"
                className={css.fleetRow}
                data-fleet-ledger-row={row.agent.id}
                data-fleet-row-current={row.isCurrent ? '' : undefined}
                data-fleet-row-wave={inWave ? '' : undefined}
                aria-pressed={selected}
                aria-label={row.isCurrent
                  ? t('fleet.increment.currentAgent')
                  : t('fleet.increment.rowAria', { name: row.agent.label })}
                style={{ '--row-hue': row.hue } as CSSProperties}
                onClick={() => { onSelectAgent(selected ? null : row.agent.id) }}
              >
                <span className={[css.fleetDot, selected ? css.fleetDotSelected : '', dimmed ? css.fleetDotDim : ''].filter(Boolean).join(' ')} aria-hidden />
                <span className={css.fleetRowName} title={row.agent.label}>
                  {row.isCurrent ? t('fleet.increment.currentAgent') : row.agent.label}
                </span>
                <span className={css.fleetRowTrack} aria-hidden>
                  <span className={css.fleetRowFill} style={{ width: Math.max(0, Math.min(100, row.share * 100)) + '%' }} />
                </span>
                <span className={css.fleetRowValue}>{formatSquadTokens(row.value, t)}</span>
              </button>
            )
          })}
        </div>
      </aside>
    </div>
  )
}
