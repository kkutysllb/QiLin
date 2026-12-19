/** Compact Context card in the Session panel's Environment area. */
import { useMemo, useState, type ReactNode } from 'react'
import {
  IconChevronDownOutlineRegular, IconChevronRightOutlineRegular, IconChevronUpOutlineRegular,
} from '@qilin-agent/client-ui-primitives'
import type { InjectFace, PropsLocale, PropsRuntime } from '@qilin-agent/client-ui-slots'
import type {} from '@qilin-agent/client-ui-conversation/client'
import type {} from '@qilin-agent/client-ui-session/client'
import type {} from '@qilin-agent/client-ui-session-panel/client'
import type {} from '@qilin-agent/client-ui-trajectory/client'
import type {} from '@qilin-agent/token-meter/client'
import { tokenTone } from './ContextCharts.tsx'
import {
  buildContextModel, CONTEXT_TOKEN_CATEGORIES,
  type ContextTimelinePoint, type ContextTokenCategory,
} from './context-model.ts'
import { cx, formatDelta, formatPercent, formatTokens } from './format.ts'
import { NS } from './locales.ts'
import css from './ContextPanelCard.module.css'

/** Target-owned Context View focus identities used by the Session panel card. */
export type ContextPanelFocus = 'current' | 'timeline' | 'tokens' | 'browser' | 'tools' | 'commands' | 'skills' | 'subagents'

/** Open the Context View and address one focus identity to it. */
export interface ContextPanelCardInjected {
  /** Switch to the Context View with the requested focus, closing an overlay after navigation. */
  openContext: (focus: ContextPanelFocus) => void
}

/** Complete props of the compact Context panel card. */
export type ContextPanelCardProps = PropsRuntime<'conversation.session.panel.section'>
  & InjectFace<ContextPanelCardInjected> & PropsLocale<typeof NS>

interface DeltaBar {
  readonly point: ContextTimelinePoint
  readonly index: number
  readonly gross: number
  readonly net: number
  readonly slices: readonly { readonly category: ContextTokenCategory; readonly value: number }[]
}

/** Build positive per-category deltas for the last twenty visible requests. */
function deltaBars(points: readonly ContextTimelinePoint[]): DeltaBar[] {
  const visible = points.slice(-20)
  const bars: DeltaBar[] = []
  let previous = new Map<ContextTokenCategory, number>()
  for (const [index, point] of visible.entries()) {
    const lookup = new Map(point.buckets.map(bucket => [bucket.category, bucket.tokens]))
    const slices: { category: ContextTokenCategory; value: number }[] = []
    for (const category of CONTEXT_TOKEN_CATEGORIES) {
      const difference = (lookup.get(category) ?? 0) - (previous.get(category) ?? 0)
      if (difference > 0) slices.push({ category, value: difference })
    }
    bars.push({
      point, index, net: point.delta, slices,
      gross: slices.reduce((sum, slice) => sum + slice.value, 0),
    })
    previous = lookup
  }
  return bars
}

/**
 * Render current context occupancy, composition, the recent delta chart, and
 * activity counts inside the Session panel's Environment area.
 * @param props - Session hooks, panel owner callbacks, Context navigation, and locale.
 * @returns the compact card, or null when the Session has no current context.
 */
export function ContextPanelCard(props: ContextPanelCardProps): ReactNode {
  const { sessionId, t, openContext, dismissOverlay } = props
  const snapshot = props.useTrajectory(value => value)
  const pressure = props.useProjection('contextPressure')
  const model = useMemo(() => buildContextModel(snapshot, pressure), [snapshot, pressure])
  const subagentCount = props.useSessions(state =>
    Object.values(state.byId).filter(row => row.parentId === sessionId).length)
  const [folded, setFolded] = useState(false)
  const current = model.current
  if (current === null || (current.tokens <= 0 && model.timeline.length === 0)) return null
  const open = (focus: ContextPanelFocus): void => {
    openContext(focus)
    dismissOverlay()
  }
  const window = current.window
  const basis = window !== null && window > 0 ? window : Math.max(1, current.tokens)
  const segments = current.composition.buckets.filter(bucket => bucket.tokens > 0)
  const usedPercent = Math.min(100, current.tokens / basis * 100)
  const bars = deltaBars(model.timeline)
  const maxGross = Math.max(1, ...bars.map(bar => bar.gross))
  const figures = window !== null && window > 0
    ? t('current.figures', { used: formatTokens(current.tokens, t), window: formatTokens(window, t) })
    : t('current.figuresNoWindow', { used: formatTokens(current.tokens, t) })
  const count = (label: string, value: number, focus: ContextPanelFocus, aria: string): ReactNode => (
    <button type="button" className={css.count} aria-label={aria} onClick={() => { open(focus) }}>
      <b>{value}</b>
      <span>{label}</span>
    </button>
  )
  return (
    <div className={css.root}>
      <button type="button" className={css.current} aria-label={t('panel.openCurrent')} onClick={() => { open('current') }}>
        <span className={css.figure}>{figures}</span>
        {current.percent !== null && (
          <span className={css.percent}>{formatPercent(current.percent, t)}</span>
        )}
        <IconChevronRightOutlineRegular className={css.arrow} aria-hidden />
      </button>
      {!folded && (
        <>
          <div className={css.track} role="img" aria-label={t('current.aria')}>
            {segments.map(bucket => (
              <span
                key={bucket.category}
                className={cx(css.segment, tokenTone(bucket.category))}
                style={{ width: `${bucket.tokens / basis * 100}%` }}
                data-category={bucket.category}
              />
            ))}
            {usedPercent < 100 && <span className={css.free} />}
          </div>
          <button type="button" className={css.timelineButton} aria-label={t('panel.openTimeline')} onClick={() => { open('timeline') }}>
            <span className={css.timelineLabel}>{t('timeline.delta')}</span>
            <span className={css.viewLink}>
              {t('panel.timeline')}
              <IconChevronRightOutlineRegular className={css.arrow} aria-hidden />
            </span>
          </button>
          {bars.length === 0
            ? <div className={css.emptyChart}>{t('timeline.empty')}</div>
            : (
              <div className={css.chart}>
                {bars.map(bar => (
                  <button
                    key={bar.point.startSeq}
                    type="button"
                    className={css.barColumn}
                    data-context-bar
                    style={{ gridColumn: bar.index + 1, gridRow: 1 }}
                    aria-label={bar.point.turn === null
                      ? t('timeline.request', { index: String(bar.index + 1) })
                      : t('timeline.point', { turn: String(bar.point.turn), step: String(bar.point.step) })}
                    title={formatDelta(bar.net, t)}
                    onClick={() => { open('timeline') }}
                  >
                    {bar.gross > 0 && (
                      <span className={css.stack} style={{ height: `${Math.max(4, bar.gross / maxGross * 100)}%` }}>
                        {bar.slices.map(slice => (
                          <span
                            key={slice.category}
                            className={cx(css.barSegment, tokenTone(slice.category))}
                            style={{ flexGrow: slice.value }}
                          />
                        ))}
                      </span>
                    )}
                    {bar.gross === 0 && bar.net < 0 && <span className={css.down} aria-hidden />}
                  </button>
                ))}
              </div>
            )}
        </>
      )}
      <div className={css.footer}>
        {!folded && (
          <div className={css.counts}>
            {count(t('panel.tools'), model.counts.toolCalls, 'tools', t('panel.openTools'))}
            <span className={css.dot} aria-hidden>·</span>
            {count(t('panel.commands'), model.counts.commandCalls, 'commands', t('panel.openCommands'))}
            <span className={css.dot} aria-hidden>·</span>
            {count(t('panel.skills'), model.counts.skillLoads, 'skills', t('panel.openSkills'))}
            <span className={css.dot} aria-hidden>·</span>
            {count(t('panel.subagents'), subagentCount, 'subagents', t('panel.openSubagents'))}
          </div>
        )}
        <button
          type="button"
          className={css.fold}
          aria-expanded={!folded}
          aria-label={folded ? t('panel.expand') : t('panel.collapse')}
          title={folded ? t('panel.expand') : t('panel.collapse')}
          onClick={() => { setFolded(value => !value) }}
        >
          {folded ? <IconChevronDownOutlineRegular aria-hidden /> : <IconChevronUpOutlineRegular aria-hidden />}
        </button>
      </div>
    </div>
  )
}
