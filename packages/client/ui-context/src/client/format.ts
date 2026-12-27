/** Presentation formatters for the Context dashboard. */
import type { TranslateNS } from '@qilin-agent/client-ui-slots'
import type { NS } from './locales.ts'

/** Bound translator for the Context namespace. */
export type ContextTranslate = TranslateNS<typeof NS>

/**
 * Join the defined class names.
 * @param parts - class names; empty or absent entries are skipped.
 * @returns space-joined class names.
 */
export function cx(...parts: readonly (string | undefined | false)[]): string {
  return parts.filter((part): part is string => typeof part === 'string' && part !== '').join(' ')
}

/**
 * Compact token count using the active locale's unit templates.
 * @param value - token count; negative or non-finite values count as zero.
 * @param t - bound Context translator.
 * @returns formatted count with the locale unit.
 */
export function formatTokens(value: number, t: ContextTranslate): string {
  const count = Number.isFinite(value) ? Math.max(0, value) : 0
  if (count < 1_000) return String(Math.round(count))
  const scaled = (candidate: number): string => candidate >= 100
    ? String(Math.round(candidate))
    : String(Math.round(candidate * 10) / 10)
  if (count < 1_000_000) return t('unit.thousand', { value: scaled(count / 1_000) })
  if (count < 1_000_000_000) return t('unit.million', { value: scaled(count / 1_000_000) })
  return t('unit.billion', { value: scaled(count / 1_000_000_000) })
}

/**
 * One-decimal percentage label; values over 100 keep no decimal.
 * @param ratio - percentage value; negative or non-finite values count as zero.
 * @param t - bound Context translator.
 * @returns formatted percent label.
 */
export function formatPercent(ratio: number, t: ContextTranslate): string {
  const value = Number.isFinite(ratio) ? Math.max(0, ratio) : 0
  const fixed = value >= 10 ? value.toFixed(1) : value.toFixed(2)
  return t('browser.percent', { value: fixed.replace(/\.0+$/u, '').replace(/(\.\d*?)0+$/u, '$1') })
}

/**
 * Duration label in the unit that reads best at its scale.
 * @param ms - duration in milliseconds; negative or non-finite values count as zero.
 * @param t - bound Context translator.
 * @returns formatted duration label.
 */
export function formatDuration(ms: number, t: ContextTranslate): string {
  const value = Number.isFinite(ms) ? Math.max(0, ms) : 0
  if (value < 1_000) return t('duration.ms', { value: String(Math.round(value)) })
  if (value < 60_000) return t('duration.seconds', { value: (value / 1_000).toFixed(1) })
  if (value < 3_600_000) {
    const minutes = Math.floor(value / 60_000)
    const seconds = Math.round((value % 60_000) / 1_000)
    return seconds >= 60
      ? t('duration.minutes', { minutes: String(minutes + 1), seconds: '0' })
      : t('duration.minutes', { minutes: String(minutes), seconds: String(seconds) })
  }
  const hours = Math.floor(value / 3_600_000)
  const minutes = Math.round((value % 3_600_000) / 60_000)
  return minutes >= 60
    ? t('duration.hours', { hours: String(hours + 1), minutes: '0' })
    : t('duration.hours', { hours: String(hours), minutes: String(minutes) })
}

/**
 * Output speed with one decimal.
 * @param tokensPerSecond - output speed, or null when unknown.
 * @returns formatted speed, or an empty string when unavailable.
 */
export function formatSpeed(tokensPerSecond: number | null): string {
  if (tokensPerSecond === null || !Number.isFinite(tokensPerSecond) || tokensPerSecond <= 0) return ''
  return tokensPerSecond >= 100 ? String(Math.round(tokensPerSecond)) : tokensPerSecond.toFixed(1)
}

/**
 * Signed delta label for one timeline change.
 * @param delta - signed change amount; non-finite values count as zero.
 * @param t - bound Context translator.
 * @returns localized sign and amount label.
 */
export function formatDelta(delta: number, t: ContextTranslate): string {
  const value = Number.isFinite(delta) ? delta : 0
  const rounded = Math.round(value)
  if (rounded === 0) return t('timeline.deltaZero')
  return rounded > 0
    ? t('timeline.deltaPositive', { value: formatTokens(rounded, t) })
    : t('timeline.deltaNegative', { value: formatTokens(-rounded, t) })
}

/**
 * Local wall-clock label for an event or request timestamp.
 * @param time - Unix epoch milliseconds; non-finite values render a placeholder.
 * @returns HH:MM:SS in the browser's local time zone.
 */
export function formatClock(time: number): string {
  if (!Number.isFinite(time)) return '--:--:--'
  const date = new Date(time)
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}
