/**
 * Usage, read from the wire: each harness's plan windows (`_ai.localix/usage/list`, `refresh`,
 * `usage/changed`), one entry per harness, its state `unavailable` when the daemon says so,
 * `stale` when a window reset since it was seen, else `ok`; and a session's tokens, the last turn's
 * as the prompt's answer counts them (ACP `Usage`) and their sum over the turns seen here.
 * Harnesses are opaque data: nothing branches on one (S21).
 */
import { askAccounts } from './agent-word.ts'
import type {
  HarnessId,
  PlanUsage,
  PlanWindow,
  SessionId,
  TokenUsage,
  UsageState,
  UsageView,
} from '@localix-code/contracts'
import { harnessId } from '@localix-code/contracts'

import type { CoreState } from './state.ts'
import type { Tx } from './tx.ts'
import { call, emit, meta } from './tx.ts'
import type { Obj } from './wire.ts'
import { bool, child, list, num, obj, str, time } from './wire.ts'

const UNAVAILABLE: Readonly<Record<string, boolean>> = { unavailable: true }

function windowOf(entry: Obj): PlanWindow {
  return {
    id: str(entry, 'id') ?? '',
    label: str(entry, 'label') ?? str(entry, 'id') ?? '',
    percent: Math.min(100, Math.max(0, num(entry, 'usedPercent') ?? 0)),
    resetsAt: time(entry, 'resetsAt'),
    seenAt: time(entry, 'seenAt'),
  }
}

function stateOf(entry: Obj): UsageState {
  if (UNAVAILABLE[str(entry, 'state') ?? '']) return 'unavailable'
  return bool(entry, 'stale') ? 'stale' : 'ok'
}

/** One entry per harness the daemon lists, the last one when it names a harness twice. */
function planUsageOf(entries: readonly Obj[]): PlanUsage[] {
  const plans = new Map<HarnessId, PlanUsage>()
  for (const entry of entries) {
    const harness = harnessId(str(entry, 'harness') ?? '')
    if (!harness) continue
    const state = stateOf(entry)
    plans.set(harness, {
      harness,
      state,
      reason: UNAVAILABLE[state] ? (str(entry, 'reason') ?? null) : null,
      windows: list(entry, 'windows').map(windowOf),
      checkedAt: time(entry, 'checkedAt'),
    })
  }
  return [...plans.values()]
}

/** Usage read whole (`usage/list`), or the harnesses whose usage changed (`usage/changed`). */
export function onUsage(tx: Tx, payload: unknown, whole: boolean): void {
  const fresh = planUsageOf(list(obj(payload), 'usage'))
  const named = new Set(fresh.map((plan) => plan.harness))
  const kept = whole ? [] : tx.state.view.limits.filter((plan) => !named.has(plan.harness))
  emit(tx, { op: 'limits', limits: [...kept, ...fresh] })
}

const NO_USAGE: UsageView = {
  contextUsed: null,
  contextSize: null,
  cost: null,
  lastTurn: null,
  seen: null,
}

/** The session's usage now, or an empty one. */
export function usageOf(tx: Tx, session: SessionId): UsageView {
  return tx.state.view.open[session]?.usage ?? NO_USAGE
}

/** ACP `Usage` as tokens; null when it says no total. */
function tokensOf(usage: Obj | null): TokenUsage | null {
  const total = num(usage, 'totalTokens')
  if (total === null) return null
  return {
    total,
    input: num(usage, 'inputTokens') ?? 0,
    output: num(usage, 'outputTokens') ?? 0,
    thought: num(usage, 'thoughtTokens'),
    cachedRead: num(usage, 'cachedReadTokens'),
    cachedWrite: num(usage, 'cachedWriteTokens'),
  }
}

const plus = (a: number | null, b: number | null) =>
  a === null && b === null ? null : (a ?? 0) + (b ?? 0)

function sum(a: TokenUsage, b: TokenUsage): TokenUsage {
  return {
    total: a.total + b.total,
    input: a.input + b.input,
    output: a.output + b.output,
    thought: plus(a.thought, b.thought),
    cachedRead: plus(a.cachedRead, b.cachedRead),
    cachedWrite: plus(a.cachedWrite, b.cachedWrite),
  }
}

/** A turn ended with the agent's count of its tokens: the last turn's, and added to those seen. */
export function onTurnUsage(tx: Tx, session: SessionId, result: unknown): void {
  const tokens = tokensOf(child(obj(result), 'usage'))
  if (!tokens || !tx.state.view.open[session]) return
  const usage = usageOf(tx, session)
  const seen = usage.seen
    ? { tokens: sum(usage.seen.tokens, tokens), turns: usage.seen.turns + 1 }
    : { tokens, turns: 1 }
  meta(tx, session, { usage: { ...usage, lastTurn: tokens, seen } })
}

/** The harness whose plan the status bar shows: the latest active open session's, else the draft's. */
function shownHarness(state: CoreState): HarnessId | null {
  const latest = Object.values(state.view.open)
    .filter((session) => session.harness !== null)
    .toSorted((a, b) => (b.turn.since ?? 0) - (a.turn.since ?? 0))[0]
  return latest?.harness?.id ?? state.view.draft.harness
}

export interface ShownWindow {
  readonly harness: HarnessId
  readonly state: UsageState
  readonly label: string
  readonly percent: number
  readonly resetsAt: number | null
}

/** The fullest window of the harness the status bar shows; null when it reports none. */
export function worstWindow(state: CoreState): ShownWindow | null {
  const harness = shownHarness(state)
  const plan = state.view.limits.find((entry) => entry.harness === harness)
  const worst = plan?.windows.toSorted((a, b) => b.percent - a.percent)[0]
  if (!plan || !worst || UNAVAILABLE[plan.state]) return null
  const { label, percent, resetsAt } = worst
  return { harness: plan.harness, state: plan.state, label, percent, resetsAt }
}

/**
 * The person asked for usage read again now: the answer is a whole list, as `usage/list`'s, and
 * each harness says again which account and plan it uses.
 */
export function onUsageRefresh(tx: Tx): void {
  askAccounts(tx)
  if (tx.state.view.connection.denied.includes('usage.read')) return
  call(tx, '_ai.localix/usage/refresh', {}, { kind: 'usage' })
}
