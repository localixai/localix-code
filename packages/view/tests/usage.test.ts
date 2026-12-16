/**
 * Usage in words: tokens, costs, how long until a window resets, how old figures are, a window's
 * level and the ring's tone, the worst window, the warning over the composer, the chip's words
 * and a turn's tokens as rows and as one line.
 */
import { expect, test } from 'bun:test'

import type { HarnessId, PlanUsage, PlanWindow } from '@localix-code/contracts'

import {
  agoText,
  silentText,
  chipText,
  formatCost,
  formatTokens,
  lapsed,
  level,
  resetText,
  ringLevel,
  shortLabel,
  staleText,
  turnMetrics,
  updatedText,
  warningWords,
  warningWindow,
  worstWindow,
} from '../src/usage.ts'

const MIN = 60_000
const NOW = 1_800_000_000_000

const win = (id: string, percent: number, extra: Partial<PlanWindow> = {}): PlanWindow => ({
  id,
  label: id,
  percent,
  resetsAt: null,
  seenAt: null,
  ...extra,
})

const plan = (windows: PlanWindow[], extra: Partial<PlanUsage> = {}): PlanUsage => ({
  harness: 'claude' as HarnessId,
  state: 'ok',
  reason: null,
  windows,
  checkedAt: null,
  ...extra,
})

test('tokens in a few characters', () => {
  expect(formatTokens(980)).toBe('980')
  expect(formatTokens(1200)).toBe('1.2K')
  expect(formatTokens(34_500)).toBe('35K')
  expect(formatTokens(176_000)).toBe('176K')
  expect(formatTokens(1_234_567)).toBe('1.2M')
  expect(formatTokens(12_400_000)).toBe('12M')
  expect(formatTokens(-1)).toBe('0')
})

test('costs with their currency', () => {
  expect(formatCost({ amount: 0.42, currency: 'USD' })).toBe('$0.42')
  expect(formatCost({ amount: 0.004, currency: 'USD' })).toBe('<$0.01')
  expect(formatCost({ amount: 1.2, currency: 'EUR' })).toBe('1.20 EUR')
})

test('when a window resets, and how old figures are', () => {
  expect(resetText(null, NOW)).toBe('')
  expect(resetText(NOW + 47 * MIN, NOW)).toBe('Resets in 47m')
  expect(resetText(NOW + 234 * MIN, NOW)).toBe('Resets in 3h 54m')
  expect(resetText(NOW + 180 * MIN, NOW)).toBe('Resets in 3h')
  expect(resetText(NOW + (6 * 24 + 7) * 60 * MIN, NOW)).toBe('Resets in 6d 7h')
  expect(resetText(NOW + 3 * 24 * 60 * MIN, NOW)).toBe('Resets in 3d')
  expect(resetText(NOW - MIN / 2, NOW)).toBe('Resets now')
  // Past its moment, it reset: never `Resets now` for days.
  expect(resetText(NOW - (4 * 24 + 9) * 60 * MIN, NOW)).toBe('Reset 4d 9h ago')
  expect(agoText(NOW - 10_000, NOW)).toBe('just now')
  expect(agoText(NOW - 12 * MIN, NOW)).toBe('12m ago')
})

test('stale figures say how old they are', () => {
  const stale = plan([win('5-hour', 50, { seenAt: NOW - 12 * MIN })], { state: 'stale' })
  expect(staleText(stale, NOW)).toBe(
    'Last said 12m ago. An agent says its usage as it works: its next reply brings today’s.',
  )
  expect(updatedText(stale, NOW)).toBe('Updated 12m ago')
  const checked = plan([win('w', 1)], { state: 'stale', checkedAt: NOW - 3 * 60 * MIN })
  expect(staleText(checked, NOW)).toContain('Last said 3h ago.')
  expect(staleText(plan([], { state: 'stale' }), NOW)).toContain('Last said earlier.')
  expect(updatedText(plan([]), NOW)).toBe('')
})

test('levels, the ring tone, the worst window and the warning', () => {
  expect([level(79), level(80), level(94.9), level(95)]).toEqual([
    'normal',
    'warning',
    'warning',
    'error',
  ])
  expect([ringLevel(74), ringLevel(75), ringLevel(90)]).toEqual(['normal', 'warning', 'error'])
  const usage = plan([win('5-hour', 42), win('Weekly', 92)])
  expect(worstWindow(usage)?.id).toBe('Weekly')
  expect(warningWindow(usage)?.id).toBe('Weekly')
  expect(warningWindow(plan([win('5-hour', 79)]))).toBeNull()
  expect(warningWindow(plan([win('5-hour', 80)]))?.id).toBe('5-hour')
  expect(warningWindow(plan([win('5-hour', 93)], { state: 'stale' }))?.id).toBe('5-hour')
  expect(worstWindow(plan([win('x', 99)], { state: 'unavailable' }))).toBeNull()
  expect(worstWindow(null)).toBeNull()
  expect(warningWords(win('Weekly', 82))).toEqual({
    title: 'Approaching weekly usage limit',
    resets: '',
  })
  expect(warningWords(win('5-hour', 100)).title).toBe('5-hour usage limit reached')
  expect(warningWords(win('Weekly (Opus)', 90)).title).toBe('Approaching weekly (Opus) usage limit')
  expect(warningWords(win('Weekly', 90, { resetsAt: NOW })).resets).toMatch(
    /^Resets [A-Z][a-z]{2}, [A-Z][a-z]{2} \d{1,2}, \d{1,2}:\d\d [AP]M$/,
  )
})

test('chip words and short labels', () => {
  const usage = plan([win('5h', 42, { label: '5-hour' }), win('week', 17, { label: 'Weekly' })])
  expect(chipText(usage)).toBe('42% 5h · 17% wk')
  expect(shortLabel(win('x', 1, { label: 'Opus weekly' }))).toBe('Opus weekly')
})

test('a turn shows only the token kinds the agent gave', () => {
  const tokens = { total: 1500, input: 1000, output: 400, thought: 100 }
  expect(turnMetrics({ ...tokens, cachedRead: null, cachedWrite: null })).toBe(
    '1K input · 400 output · 100 thinking',
  )
  expect(turnMetrics({ ...tokens, thought: null, cachedRead: 4000, cachedWrite: null })).toBe(
    'Cache hit 80% · 1K input · 400 output · 4K cached',
  )
})

test('harnesses that report nothing fold into one line', () => {
  expect(silentText([])).toBe('')
  expect(silentText(['Codex'])).toBe('Codex doesn’t report plan usage')
  expect(silentText(['Codex', 'Gemini CLI', 'OpenCode'])).toBe(
    'Codex, Gemini CLI and OpenCode don’t report plan usage',
  )
})

test('a window past its own reset says no figure and warns of nothing', () => {
  const old = win('Weekly', 88, {
    resetsAt: NOW - 3 * 24 * 60 * MIN,
    seenAt: NOW - 4 * 24 * 60 * MIN,
  })
  const live = win('5-hour', 20, { resetsAt: NOW + 60 * MIN })
  expect(lapsed(old, NOW)).toBe(true)
  expect(lapsed(live, NOW)).toBe(false)
  expect(lapsed(win('w', 50), NOW)).toBe(false)
  const stale = plan([old, live], { state: 'stale' })
  expect(worstWindow(stale, NOW)?.label).toBe('5-hour')
  expect(warningWindow(stale, NOW)).toBeNull()
  expect(warningWindow(plan([old], { state: 'stale' }), NOW)).toBeNull()
  expect(chipText(stale, NOW)).toBe('— wk · 20% 5h')
})
