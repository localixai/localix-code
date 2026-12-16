/**
 * Usage as every host words it, the chat and the editor's status bar alike: tokens in a few characters, a cost with its currency, how long until
 * a plan window resets, how old stale figures are, a window's level (warning from 80 %, error from
 * 95 %), the worst window of a harness, the one that earns a warning over the composer, and a
 * turn's tokens as rows. Pure: every moment is passed in.
 */
import type { PlanUsage, PlanWindow, TokenUsage, UsageState } from '@localix-code/contracts'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/** A count of tokens in a few characters: `980`, `1.2K`, `35K`, `176K`, `1.2M`, `12M`. */
export function formatTokens(value: number): string {
  if (!Number.isFinite(value) || value < 0) return '0'
  if (value < 1000) return String(Math.round(value))
  const [scaled, unit] = value < 1_000_000 ? [value / 1000, 'K'] : [value / 1_000_000, 'M']
  const shown = scaled < 10 ? scaled.toFixed(1).replace(/\.0$/, '') : String(Math.round(scaled))
  return `${shown}${unit}`
}

/** A cost with its currency: `$0.42`, `<$0.01`, `1.20 EUR`. */
export function formatCost(cost: { readonly amount: number; readonly currency: string }): string {
  const tiny = cost.amount > 0 && cost.amount < 0.01
  const amount = tiny ? '0.01' : cost.amount.toFixed(2)
  const priced = cost.currency === 'USD' ? `$${amount}` : `${amount} ${cost.currency}`
  return tiny ? `<${priced}` : priced
}

/** A span, floored to whole units: `47m`, `3h 54m`, `3h`, `6d 7h`, `6d`; `now` when none left. */
function span(ms: number): string {
  if (ms < MINUTE) return 'now'
  const minutes = Math.floor(ms / MINUTE)
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  if (ms >= DAY) {
    const days = Math.floor(hours / 24)
    return hours % 24 > 0 ? `${days}d ${hours % 24}h` : `${days}d`
  }
  return minutes % 60 > 0 ? `${hours}h ${minutes % 60}m` : `${hours}h`
}

/**
 * Whether a window's figure is from before its own reset: its end has passed and nothing was said
 * since, so what it holds now is not known (a harness says its usage as it works). Such a figure is
 * never drawn as the window's level, and never earns a warning.
 */
export const lapsed = (limit: PlanWindow, now: number): boolean =>
  limit.resetsAt !== null && limit.resetsAt <= now - MINUTE

/** When a window resets, from now: `Resets in 3h 54m`, `Resets now`; once that moment passed,
 *  `Reset 4d 9h ago`; empty when not said. */
export function resetText(resetsAt: number | null, now: number): string {
  if (resetsAt === null) return ''
  if (resetsAt <= now - MINUTE) return `Reset ${span(now - resetsAt)} ago`
  const left = span(resetsAt - now)
  return left === 'now' ? 'Resets now' : `Resets in ${left}`
}

/** How old a moment is: `just now`, `12m ago`, `3h ago`. */
export function agoText(at: number, now: number): string {
  const age = span(now - at)
  return age === 'now' ? 'just now' : `${age} ago`
}

/** When the figures were last said: the latest window's moment, else when localixd checked. */
function saidAt(usage: PlanUsage): number | null {
  const seen = usage.windows.flatMap((limit) => (limit.seenAt === null ? [] : [limit.seenAt]))
  return seen.length > 0 ? Math.max(...seen) : usage.checkedAt
}

/** When the figures were said: `Updated 5m ago`; empty when never. */
export function updatedText(usage: PlanUsage, now: number): string {
  const at = saidAt(usage)
  return at === null ? '' : `Updated ${agoText(at, now)}`
}

/** Why stale figures are dim, and what brings new ones: `Last said 12m ago. An agent says its
 *  usage as it works: its next reply brings today’s.` */
export function staleText(usage: PlanUsage, now: number): string {
  const at = saidAt(usage)
  const age = at === null ? 'Last said earlier' : `Last said ${agoText(at, now)}`
  return `${age}. An agent says its usage as it works: its next reply brings today’s.`
}

export const LEVELS = ['normal', 'warning', 'error'] as const
export type Level = (typeof LEVELS)[number]

/** How a window's share reads: warning from 80 %, error from 95 %. */
export function level(percent: number): Level {
  if (percent >= 95) return 'error'
  return percent >= 80 ? 'warning' : 'normal'
}

/** The states whose windows can be read (stale ones dimmed). */
export const REPORTS: { readonly [S in UsageState]: boolean } = {
  ok: true,
  stale: true,
  unavailable: false,
}

/** The states whose figures are from before a reset, drawn dim. */
export const STALE: { readonly [S in UsageState]: boolean } = {
  ok: false,
  stale: true,
  unavailable: false,
}

/** The ring's tone for the context: warning from 75 %, error from 90 %. */
export function ringLevel(percent: number): Level {
  if (percent >= 90) return 'error'
  return percent >= 75 ? 'warning' : 'normal'
}

/** Short names of common windows, for a chip: `5h`, `wk`, `mo`, `1d`. */
const SHORT: Readonly<Record<string, string>> = {
  '5-hour': '5h',
  '5h': '5h',
  weekly: 'wk',
  week: 'wk',
  monthly: 'mo',
  month: 'mo',
  daily: '1d',
  day: '1d',
}

/** A window's short name for a chip; its own label when not a common one. */
export function shortLabel(limit: PlanWindow): string {
  return SHORT[limit.label.toLowerCase()] ?? SHORT[limit.id.toLowerCase()] ?? limit.label
}

/** A window's card title: `5-hour limit`. */
export const windowTitle = (limit: PlanWindow): string => `${limit.label} limit`

/** The chip's words: `42% 5h · 17% wk`; a window past its reset says no figure (`— wk`). */
export function chipText(usage: PlanUsage, now?: number): string {
  const figure = (w: PlanWindow) =>
    now !== undefined && lapsed(w, now) ? '—' : `${Math.round(w.percent)}%`
  return usage.windows.map((w) => `${figure(w)} ${shortLabel(w)}`).join(' · ')
}

/** What a turn's tokens say in one line: `Cache hit 86% · 2.3K input · 1.4K output · 14K cached`. */
export function turnMetrics(tokens: TokenUsage): string {
  const read = tokens.cachedRead ?? 0
  const parts = [`${formatTokens(tokens.input)} input`, `${formatTokens(tokens.output)} output`]
  if (tokens.cachedRead !== null) parts.push(`${formatTokens(read)} cached`)
  if (tokens.thought !== null) parts.push(`${formatTokens(tokens.thought)} thinking`)
  const base = tokens.input + read
  const hit =
    tokens.cachedRead !== null && base > 0 ? [`Cache hit ${Math.round((read / base) * 100)}%`] : []
  return [...hit, ...parts].join(' · ')
}

/** Whether a harness's plan says anything: windows, ok or stale. */
export const reports = (usage: PlanUsage): boolean =>
  REPORTS[usage.state] && usage.windows.length > 0

/** Names in one phrase: `Codex`, `Codex and Gemini CLI`, `Codex, Gemini CLI and OpenCode`. */
function listed(names: readonly string[]): string {
  const last = names.at(-1) ?? ''
  return names.length === 1 ? last : `${names.slice(0, -1).join(', ')} and ${last}`
}

/** Whether a harness's plan is read but it has said no window yet (localixd fresh, no reply since). */
export const unsaid = (usage: PlanUsage): boolean =>
  REPORTS[usage.state] && usage.windows.length === 0

/** Those not heard from yet, in one line: `Claude Code shows its plan usage after its next reply`. */
export function unsaidText(names: readonly string[]): string {
  if (names.length === 0) return ''
  const one = names.length === 1
  return `${listed(names)} ${one ? 'shows its' : 'show their'} plan usage after ${one ? 'its' : 'their'} next reply`
}

/** Those that report none, in one line: `Codex, Gemini CLI and OpenCode don’t report plan usage`. */
export function silentText(names: readonly string[]): string {
  if (names.length === 0) return ''
  return `${listed(names)} ${names.length === 1 ? 'doesn’t' : 'don’t'} report plan usage`
}

/** The fullest window of a harness whose figure still holds at `now` (one past its own reset
 *  says nothing of now); null when it reports none. */
export function worstWindow(usage: PlanUsage | null, now?: number): PlanWindow | null {
  if (!usage || !REPORTS[usage.state]) return null
  let worst: PlanWindow | null = null
  for (const limit of usage.windows) {
    if (now !== undefined && lapsed(limit, now)) continue
    if (!worst || limit.percent > worst.percent) worst = limit
  }
  return worst
}

/** From this share a window earns the line over the composer. */
const WARN_FROM = 80

/** The window that earns a warning over the composer, ok or stale but not past its own reset;
 *  null when none does. */
export function warningWindow(usage: PlanUsage | null, now?: number): PlanWindow | null {
  const worst = worstWindow(usage, now)
  return worst && worst.percent >= WARN_FROM ? worst : null
}

const RESET_DAY = new Intl.DateTimeFormat('en-US', {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
})
const RESET_TIME = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' })

/**
 * The warning's words: `Approaching weekly usage limit` (or `5-hour usage limit reached` once
 * full) and, dim beside it, `Resets Mon, Dec 7, 9:00 PM`; empty when the reset is not said.
 */
export function warningWords(limit: PlanWindow): { title: string; resets: string } {
  const label = limit.label
  const title =
    limit.percent >= 100
      ? `${label} usage limit reached`
      : `Approaching ${label.charAt(0).toLowerCase()}${label.slice(1)} usage limit`
  const at = limit.resetsAt
  return {
    title,
    resets: at === null ? '' : `Resets ${RESET_DAY.format(at)}, ${RESET_TIME.format(at)}`,
  }
}
