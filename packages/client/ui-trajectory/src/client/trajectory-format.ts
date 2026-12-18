/** Clock, duration, and offset labels for the trajectory graph and its time rail. */
import type { TrajectoryTranslate } from './locales.ts'

/**
 * Clock label of one instant, in the reader's local time.
 * @param ms - epoch milliseconds.
 * @returns HH:MM:SS in the local zone.
 */
export function clockLabel(ms: number): string {
  const date = new Date(ms)
  const pad = (value: number): string => String(value).padStart(2, '0')
  return pad(date.getHours()) + ':' + pad(date.getMinutes()) + ':' + pad(date.getSeconds())
}

/**
 * Duration label in the unit the value reads best in.
 * @param ms - duration in milliseconds.
 * @param t - namespace-bound translate.
 * @returns a localized millisecond or second label.
 */
export function durationLabel(ms: number, t: TrajectoryTranslate): string {
  return ms < 1000
    ? t('unit.milliseconds', { value: Math.round(ms) })
    : t('unit.seconds', { value: (ms / 1000).toFixed(1) })
}

/**
 * Delay label on an edge: the recorded handoff before the next record started.
 * @param ms - non-negative handoff delay.
 * @param t - namespace-bound translate.
 * @returns the duration label prefixed with a plus sign.
 */
export function offsetLabel(ms: number, t: TrajectoryTranslate): string {
  return '+' + durationLabel(Math.max(0, ms), t)
}
