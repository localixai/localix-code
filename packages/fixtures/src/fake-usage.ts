/**
 * The dev page's usage: plan usage as localixd would report it (Claude Code's five hours at 42 %
 * and its week at 17 %, Codex and OpenCode reporting none, Antigravity stale from before a reset),
 * every harness reporting none (`silentLimits`), a 92 % window for the warning, and a session's usage with its last turn and the turns seen here.
 */
import type { PlanUsage, UsageView } from '@localix-code/contracts'
import { harnessId } from '@localix-code/contracts'

const MIN = 60_000

function id(raw: string) {
  const made = harnessId(raw)
  if (!made) throw new Error('a fixture id was empty')
  return made
}

/** A harness localixd reads no plan for, as 0.1.0 reports every built-in one. */
function silent(raw: string, now: number): PlanUsage {
  return {
    harness: id(raw),
    state: 'unavailable',
    reason: 'not-supported',
    windows: [],
    checkedAt: now,
  }
}

/** Every harness without plan figures: what localixd 0.1.0 answers today. */
export function silentLimits(now: number): PlanUsage[] {
  return ['claude', 'codex', 'opencode', 'antigravity-acp'].map((raw) => silent(raw, now))
}

export function planLimits(now: number, fiveHour = 42): PlanUsage[] {
  return [
    {
      harness: id('claude'),
      state: 'ok',
      reason: null,
      windows: [
        { id: '5h', label: '5-hour', percent: fiveHour, resetsAt: now + 130 * MIN, seenAt: now },
        { id: 'week', label: 'Weekly', percent: 17, resetsAt: now + 4 * 1440 * MIN, seenAt: now },
      ],
      checkedAt: now,
    },
    {
      harness: id('codex'),
      state: 'unavailable',
      reason: 'not-supported',
      windows: [],
      checkedAt: now,
    },
    silent('opencode', now),
    {
      harness: id('antigravity-acp'),
      state: 'stale',
      reason: null,
      windows: [
        { id: 'day', label: 'Daily', percent: 64, resetsAt: now - 5 * MIN, seenAt: now - 12 * MIN },
      ],
      checkedAt: now - 12 * MIN,
    },
  ]
}

export const SESSION_USAGE: UsageView = {
  contextUsed: 138_000,
  contextSize: 200_000,
  cost: { amount: 0.42, currency: 'USD' },
  lastTurn: {
    total: 18_640,
    input: 2_310,
    output: 1_420,
    thought: 880,
    cachedRead: 14_030,
    cachedWrite: null,
  },
  seen: {
    tokens: {
      total: 120_400,
      input: 21_000,
      output: 9_800,
      thought: 4_100,
      cachedRead: 85_500,
      cachedWrite: null,
    },
    turns: 6,
  },
}
