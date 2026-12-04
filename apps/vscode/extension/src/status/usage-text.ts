/**
 * Plan usage as the status bar draws it, pure: a ten-cell bar, the item's figure (`~` when it is
 * from before a reset, the harness's short name when several report) and the tooltip's Markdown:
 * one block per harness, then the active chat's context and cost. Its words, thresholds and
 * spans are the chat's own (`@localix-code/view`), so the two never say a limit differently.
 */
import type { HarnessId, PlanUsage, PlanWindow, UsageView } from '@localix-code/contracts'
import type { StatusView } from '@localix-code/core'
import type { Level } from '@localix-code/view'
import {
  agoText,
  formatCost,
  formatTokens,
  LEVELS,
  level,
  reports,
  resetText,
  silentText,
  STALE,
  staleText,
} from '@localix-code/view'

/** How loud the status item is: its background follows the theme's warning and error colours. */
export const TONES = LEVELS
export type Tone = Level

const CELLS = 10

export type Names = (harness: HarnessId) => string

/** A limit's tone, as the chat reads a window's share. */
export const limitTone = level

export function meter(percent: number): string {
  const full = Math.min(CELLS, Math.max(0, Math.round(percent / 10)))
  return `▕${'█'.repeat(full)}${'░'.repeat(CELLS - full)}▏`
}

/** The item's figure for the limit: `42%`, `~42%` when stale, `Codex 42%` when several report. */
export function limitText(
  limit: NonNullable<StatusView['limit']>,
  plans: readonly PlanUsage[],
  names: Names,
): string {
  const figure = `${STALE[limit.state] ? '~' : ''}${Math.round(limit.percent)}%`
  const several = plans.filter(reports).length > 1
  const short = names(limit.harness).split(' ')[0] ?? ''
  return several && short.length > 0 ? `${short} ${figure}` : figure
}

function windowLine(window: PlanWindow, now: number): string {
  const reset = resetText(window.resetsAt, now)
  const figure = `${Math.round(window.percent)}%${reset === '' ? '' : ` · ${reset}`}`
  return `${window.label} ${meter(window.percent)} ${figure}`
}

function planBlock(plan: PlanUsage, names: Names, now: number): string {
  const lines = [`**${names(plan.harness)}**`]
  const dim = STALE[plan.state]
  for (const window of plan.windows) {
    const line = windowLine(window, now)
    lines.push(dim ? `*${line}*` : line)
  }
  if (dim) lines.push(`*${staleText(plan, now)}.*`)
  return lines.join('  \n')
}

/** The active chat's line: its context window filled and its cost, when known. */
export function chatLine(title: string, usage: UsageView | null): string | null {
  if (usage === null) return null
  const parts: string[] = []
  const { contextUsed, contextSize, cost } = usage
  if (contextUsed !== null && contextSize !== null && contextSize > 0) {
    const percent = Math.round((contextUsed / contextSize) * 100)
    parts.push(`context ${percent}% (${formatTokens(contextUsed)} of ${formatTokens(contextSize)})`)
  }
  if (cost !== null) parts.push(formatCost(cost))
  return parts.length === 0
    ? null
    : `**${title.length > 0 ? title : 'This chat'}** · ${parts.join(' · ')}`
}

export interface UsageTooltip {
  /** "Localix Code 0.1.0 · localixd 0.1.0", in the footer. */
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
  if (shown.length > 0 && silent.length > 0) blocks.push(`*${silentText(silent)}*`)
  if (tip.chat !== null) blocks.push(tip.chat)
  const checked = shown.flatMap((plan) => (plan.checkedAt === null ? [] : [plan.checkedAt]))
  const footer =
    checked.length === 0 ? '' : `*Checked ${agoText(Math.max(...checked), tip.now)}* · `
  blocks.push(`---\n\n${footer}Click to open the chat  \n*${tip.versions}*`)
  return blocks.join('\n\n')
}
