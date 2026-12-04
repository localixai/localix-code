/**
 * Plan usage in the status bar: the tone's thresholds and words are the chat's (their own tests
 * are `packages/view`'s), the ten-cell bar, the item's figure (stale, several harnesses), and the tooltip's blocks: windows
 * with their bars, stale and unavailable plans dimmed, the active chat's context and cost, and
 * the footer saying when localixd checked.
 */
import { describe, expect, test } from 'bun:test'

import type { HarnessId, PlanUsage } from '@localix-code/contracts'

import { level } from '@localix-code/view'

import { chatLine, limitText, limitTone, meter, usageMarkdown } from '../src/status/usage-text.ts'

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
  test('a limit is as loud as the chat says it', () => {
    expect([79.9, 80, 94.9, 95].map(limitTone)).toEqual([79.9, 80, 94.9, 95].map(level))
  })

  test('draws ten cells', () => {
    expect(meter(42)).toBe('▕████░░░░░░▏')
    expect(meter(0)).toBe('▕░░░░░░░░░░▏')
    expect(meter(130)).toBe('▕██████████▏')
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
    expect(chatLine('Fix login', usage)).toBe('**Fix login** · context 45% (90K of 200K) · $1.23')
    expect(chatLine('x', { ...usage, contextUsed: null, cost: null })).toBeNull()
    expect(chatLine('x', null)).toBeNull()
  })

  test('the tooltip: a block per harness with windows, stale ones dim, the rest named once', () => {
    const markdown = usageMarkdown({
      versions: 'Localix Code 0.1.0 · localixd 0.1.0',
      summary: '**localixd is running**',
      plans: [plan(claude, 'ok'), plan(codex, 'stale', 90), plan(other, 'unavailable')],
      names,
      chat: null,
      now: MIN,
    })
    expect(markdown).toContain('**Claude Code**  \n5-hour ▕████░░░░░░▏ 42% · Resets in 2h 9m')
    expect(markdown).toContain('*5-hour ▕█████████░▏ 90% · Resets in 2h 9m*')
    expect(markdown).toContain('*As of 1m ago, a window has reset since.*')
    expect(markdown).toContain("*Gemini doesn't report plan usage*")
    expect(markdown).not.toContain('**Gemini**')
    expect(markdown).toContain('*Checked 1m ago* · Click to open the chat')
    expect(markdown).toContain('*Localix Code 0.1.0 · localixd 0.1.0*')
  })

  test('no harness with windows: no plan section at all', () => {
    const markdown = usageMarkdown({
      versions: 'Localix Code 0.1.0',
      summary: '**localixd is running**',
      plans: [plan(claude, 'unavailable'), plan(codex, 'unavailable')],
      names,
      chat: '**Fix login** · context 45% (90K of 200K)',
      now: MIN,
    })
    expect(markdown).toBe(
      '**localixd is running**\n\n**Fix login** · context 45% (90K of 200K)\n\n---\n\nClick to open the chat  \n*Localix Code 0.1.0*',
    )
  })
})
