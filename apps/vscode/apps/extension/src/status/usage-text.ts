/**
 * Plan usage as the status bar draws it, pure: a limit's tone (warning at 80 %, error at 95 %),
 * a ten-cell bar, how long until a window resets and how long ago localixd checked, the item's
 * figure (`~` when it is from before a reset, the harness's short name when several report),
 * and the tooltip's Markdown: one block per harness, then the active chat's context and cost.
 */
import type { HarnessId, PlanUsage, PlanWindow, UsageView } from '@localix-acp/contracts'
import type { StatusView } from '@localix-acp/core'

/** How loud the status item is: its background follows the theme's warning and error colours. */
export const TONES = ['normal', 'warning', 'error'] as const
export type Tone = (typeof TONES)[number]

const CELLS = 10
const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

export type Names = (harness: HarnessId) => string

export function limitTone(percent: number): Tone {
  if (percent >= 95) return 'error'
  return percent >= 80 ? 'warning' : 'normal'
}

export function meter(percent: number): string {
  const full = Math.min(CELLS, Math.max(0, Math.round(percent / 10)))
  return `▕${'█'.repeat(full)}${'░'.repeat(CELLS - full)}▏`
}

/** A span as people say it: "3 d 4 h", "2 h 10 min", "12 min", "under a minute". */
export function spanText(ms: number): string {
  if (ms < MINUTE) return 'under a minute'
  const days = Math.floor(ms / DAY)
  const hours = Math.floor((ms % DAY) / HOUR)
  const minutes = Math.floor((ms % HOUR) / MINUTE)
  if (days > 0) return hours > 0 ? `${days} d ${hours} h` : `${days} d`
  if (hours > 0) return minutes > 0 ? `${hours} h ${minutes} min` : `${hours} h`
  return `${minutes} min`
}

export function resetText(resetsAt: number | null, now: number): string | null {
  if (resetsAt === null) return null
  return resetsAt <= now ? 'reset' : `resets in ${spanText(resetsAt - now)}`
}

export function agoText(at: number, now: number): string {
  return now - at < MINUTE ? 'just now' : `${spanText(now - at)} ago`
}

/** Per state: whether its figures count as reported, the item's mark, and whether they are dim. */
const STATES: Readonly<
  Record<
    PlanUsage['state'],
    { readonly reports: boolean; readonly mark: string; readonly dim: boolean }
  >
> = {
  ok: { reports: true, mark: '', dim: false },
  stale: { reports: true, mark: '~', dim: true },
  unavailable: { reports: false, mark: '', dim: true },
}

const reports = (plan: PlanUsage): boolean => STATES[plan.state].reports && plan.windows.length > 0

/** The item's figure for the limit: `42%`, `~42%` when stale, `Codex 42%` when several report. */
export function limitText(
  limit: NonNullable<StatusView['limit']>,
  plans: readonly PlanUsage[],
  names: Names,
): string {
  const figure = `${STATES[limit.state].mark}${Math.round(limit.percent)}%`
  const several = plans.filter(reports).length > 1
  const short = names(limit.harness).split(' ')[0] ?? ''
  return several && short.length > 0 ? `${short} ${figure}` : figure
}

function windowLine(window: PlanWindow, now: number): string {
  const reset = resetText(window.resetsAt, now)
  const figure = `${Math.round(window.percent)}%${reset === null ? '' : ` · ${reset}`}`
  return `${window.label} ${meter(window.percent)} ${figure}`
}

const PLAN_NOTES: Readonly<Record<PlanUsage['state'], (plan: PlanUsage) => string | null>> = {
  ok: () => null,
  stale: () => '*These figures are from before a reset.*',
  unavailable: () => null,
}

function planBlock(plan: PlanUsage, names: Names, now: number): string {
  const lines = [`**${names(plan.harness)}**`]
  const { dim } = STATES[plan.state]
  for (const window of plan.windows) {
    const line = windowLine(window, now)
    lines.push(dim ? `*${line}*` : line)
  }
  const note = PLAN_NOTES[plan.state](plan)
  if (note !== null) lines.push(note)
  return lines.join('  \n')
}

function tokens(count: number): string {
  return count >= 1000 ? `${Math.round(count / 1000)}k` : String(count)
}

/** The active chat's line: its context window filled and its cost, when known. */
export function chatLine(title: string, usage: UsageView | null): string | null {
  if (usage === null) return null
  const parts: string[] = []
  const { contextUsed, contextSize, cost } = usage
  if (contextUsed !== null && contextSize !== null && contextSize > 0) {
    const percent = Math.round((contextUsed / contextSize) * 100)
    parts.push(`context ${percent}% (${tokens(contextUsed)} of ${tokens(contextSize)})`)
  }
  if (cost !== null) parts.push(`${cost.amount.toFixed(2)} ${cost.currency}`)
  return parts.length === 0
    ? null
    : `**${title.length > 0 ? title : 'This chat'}** · ${parts.join(' · ')}`
}

export interface UsageTooltip {
  /** "Localix ACP Client 0.1.0 · localixd 0.1.0", in the footer. */
  readonly versions: string
  readonly summary: string
  readonly plans: readonly PlanUsage[]
  readonly names: Names
  readonly chat: string | null
  readonly now: number
}

export function usageMarkdown(tip: UsageTooltip): string {
  const shown = tip.plans.filter(reports)
  const silent = tip.plans.filter((plan) => !reports(plan)).map((plan) => tip.names(plan.harness))
  const blocks = [tip.summary, ...shown.map((plan) => planBlock(plan, tip.names, tip.now))]
  if (shown.length > 0 && silent.length > 0) {
    blocks.push(
      `*${silent.join(', ')} ${silent.length === 1 ? "doesn't" : "don't"} report plan usage*`,
    )
  }
  if (tip.chat !== null) blocks.push(tip.chat)
  const checked = shown.flatMap((plan) => (plan.checkedAt === null ? [] : [plan.checkedAt]))
  const footer =
    checked.length === 0 ? '' : `*Checked ${agoText(Math.max(...checked), tip.now)}* · `
  blocks.push(`---\n\n${footer}Click to open the chat  \n*${tip.versions}*`)
  return blocks.join('\n\n')
}
