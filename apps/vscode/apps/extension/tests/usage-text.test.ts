/**
 * Plan usage in the status bar: the tone's thresholds, the ten-cell bar, spans until a reset and
 * since a check, the item's figure (stale, several harnesses), and the tooltip's blocks: windows
 * with their bars, stale and unavailable plans dimmed, the active chat's context and cost, and
 * the footer saying when localixd checked.
 */
import { describe, expect, test } from 'bun:test'

import type { HarnessId, PlanUsage } from '@localix-acp/contracts'

import {
  agoText,
  chatLine,
  limitText,
  limitTone,
  meter,
  resetText,
  spanText,
  usageMarkdown,
} from '../src/status/usage-text.ts'

const MIN = 60_000
const claude = 'claude' as HarnessId
const codex = 'codex' as HarnessId
const other = 'gemini' as HarnessId
const NAMES: Readonly<Record<string, string>> = {
  claude: 'Claude Code',
  codex: 'Codex',
  gemini: 'Gemini',
}
const names = (harness: HarnessId): string => NAMES[harness] ?? harness

const plan = (harness: HarnessId, state: PlanUsage['state'], percent = 42): PlanUsage => ({
  harness,
  state,
  reason: state === 'unavailable' ? 'not-supported' : null,
  windows:
    state === 'unavailable'
      ? []
      : [{ id: '5h', label: '5-hour', percent, resetsAt: 130 * MIN, seenAt: 0 }],
  checkedAt: 0,
})

describe('usage text', () => {
  test('warns at 80 % and alarms at 95 %', () => {
    expect([79.9, 80, 94.9, 95].map(limitTone)).toEqual(['normal', 'warning', 'warning', 'error'])
  })

  test('draws ten cells', () => {
    expect(meter(42)).toBe('▕████░░░░░░▏')
    expect(meter(0)).toBe('▕░░░░░░░░░░▏')
    expect(meter(130)).toBe('▕██████████▏')
  })

  test('says spans as people do', () => {
    expect(spanText(130 * MIN)).toBe('2 h 10 min')
    expect(spanText(12 * MIN)).toBe('12 min')
    expect(spanText((24 * 60 + 4 * 60) * MIN)).toBe('1 d 4 h')
    expect(resetText(null, 0)).toBeNull()
    expect(resetText(130 * MIN, 0)).toBe('resets in 2 h 10 min')
    expect(resetText(0, MIN)).toBe('reset')
    expect(agoText(0, 30_000)).toBe('just now')
    expect(agoText(0, MIN)).toBe('1 min ago')
  })

  test('marks stale figures and names the harness only among several', () => {
    const limit = {
      harness: codex,
      state: 'stale',
      label: '5h',
      percent: 41.6,
      resetsAt: null,
    } as const
    expect(limitText(limit, [plan(codex, 'stale')], names)).toBe('~42%')
    expect(limitText(limit, [plan(codex, 'ok'), plan(claude, 'ok')], names)).toBe('Codex ~42%')
    expect(limitText(limit, [plan(codex, 'ok'), plan(claude, 'unavailable')], names)).toBe('~42%')
  })

  test('the chat line has context and cost when known', () => {
    const usage = {
      contextUsed: 90_000,
      contextSize: 200_000,
      cost: { amount: 1.234, currency: 'USD' },
      lastTurn: null,
      seen: null,
    }
    expect(chatLine('Fix login', usage)).toBe(
      '**Fix login** · context 45% (90k of 200k) · 1.23 USD',
    )
    expect(chatLine('x', { ...usage, contextUsed: null, cost: null })).toBeNull()
    expect(chatLine('x', null)).toBeNull()
  })

  test('the tooltip: a block per harness with windows, stale ones dim, the rest named once', () => {
    const markdown = usageMarkdown({
      versions: 'Localix ACP Client 0.1.0 · localixd 0.1.0',
      summary: '**localixd is running**',
      plans: [plan(claude, 'ok'), plan(codex, 'stale', 90), plan(other, 'unavailable')],
      names,
      chat: null,
      now: MIN,
    })
    expect(markdown).toContain('**Claude Code**  \n5-hour ▕████░░░░░░▏ 42% · resets in 2 h 9 min')
    expect(markdown).toContain('*5-hour ▕█████████░▏ 90% · resets in 2 h 9 min*')
    expect(markdown).toContain('*These figures are from before a reset.*')
    expect(markdown).toContain("*Gemini doesn't report plan usage*")
    expect(markdown).not.toContain('**Gemini**')
    expect(markdown).toContain('*Checked 1 min ago* · Click to open the chat')
    expect(markdown).toContain('*Localix ACP Client 0.1.0 · localixd 0.1.0*')
  })

  test('no harness with windows: no plan section at all', () => {
    const markdown = usageMarkdown({
      versions: 'Localix ACP Client 0.1.0',
      summary: '**localixd is running**',
      plans: [plan(claude, 'unavailable'), plan(codex, 'unavailable')],
      names,
      chat: '**Fix login** · context 45% (90k of 200k)',
      now: MIN,
    })
    expect(markdown).toBe(
      '**localixd is running**\n\n**Fix login** · context 45% (90k of 200k)\n\n---\n\nClick to open the chat  \n*Localix ACP Client 0.1.0*',
    )
  })
})
