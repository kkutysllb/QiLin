/** Presentation formatters used by the Context dashboard. */
import { describe, expect, it } from 'vitest'
import { makeTranslate } from '@qilin-agent/client-test-runtime'
import { cx, formatClock, formatDelta, formatDuration, formatPercent, formatSpeed, formatTokens } from '../src/client/format.ts'
import { en } from '../src/client/locales.ts'

const t = makeTranslate(en)

describe('context formatters', () => {
  it('formats token counts across units', () => {
    expect(formatTokens(0, t)).toBe('0')
    expect(formatTokens(999, t)).toBe('999')
    expect(formatTokens(1_500, t)).toBe('1.5K')
    expect(formatTokens(1_500_000, t)).toBe('1.5M')
    expect(formatTokens(2_500_000_000, t)).toBe('2.5B')
    expect(formatTokens(150_000, t)).toBe('150K')
    expect(formatTokens(150_000_000, t)).toBe('150M')
    expect(formatTokens(Number.NaN, t)).toBe('0')
  })

  it('formats percentages compactly', () => {
    expect(formatPercent(12.345, t)).toBe('12.3%')
    expect(formatPercent(1.234, t)).toBe('1.23%')
    expect(formatPercent(50, t)).toBe('50%')
    expect(formatPercent(Number.NaN, t)).toBe('0%')
  })

  it('formats durations across scales', () => {
    expect(formatDuration(0, t)).toBe('0ms')
    expect(formatDuration(999, t)).toBe('999ms')
    expect(formatDuration(1_500, t)).toBe('1.5s')
    expect(formatDuration(65_000, t)).toBe('1m 5s')
    expect(formatDuration(119_700, t)).toBe('2m 0s')
    expect(formatDuration(3_725_000, t)).toBe('1h 2m')
    expect(formatDuration(7_199_700, t)).toBe('2h 0m')
    expect(formatDuration(3_599_000, t)).toBe('59m 59s')
    expect(formatDuration(Number.NaN, t)).toBe('0ms')
  })

  it('formats speed and signed deltas', () => {
    expect(formatSpeed(null)).toBe('')
    expect(formatSpeed(0)).toBe('')
    expect(formatSpeed(12.34)).toBe('12.3')
    expect(formatSpeed(123.4)).toBe('123')
    expect(formatDelta(0, t)).toBe('0')
    expect(formatDelta(1500, t)).toBe('+1.5K')
    expect(formatDelta(-1500, t)).toBe('−1.5K')
    expect(formatDelta(Number.NaN, t)).toBe('0')
  })

  it('formats local clocks and tolerates non-finite timestamps', () => {
    expect(formatClock(new Date(2026, 0, 1, 9, 5, 7).getTime())).toBe('09:05:07')
    expect(formatClock(Number.NaN)).toBe('--:--:--')
  })

  it('joins defined class names', () => {
    expect(cx('a', undefined, 'b', false)).toBe('a b')
  })
})
