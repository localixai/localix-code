/**
 * The subagents the composer's strip lists, and how it words them. A subagent stays listed from
 * its launch until the person's next message, finished or not, so its report can still be opened
 * from the strip; one still at work stays after that too. They stand as a tree, each under the
 * one that launched it, siblings in launch order. Pure: every moment is passed in.
 */
import type { Item, SubagentView } from '@localix-code/contracts'

import { PHASES } from './subagents.ts'

export interface AgentNode {
  readonly subagent: SubagentView
  readonly depth: number
}

/** The subagents of the turn since the person last wrote, and any still at work. */
export function listedSubagents(
  all: readonly SubagentView[],
  items: readonly Item[],
): SubagentView[] {
  if (all.length === 0) return []
  const lastUser = items.findLastIndex((item) => 'parts' in item && 'echo' in item)
  const launchedAt = new Map(items.map((item, index) => [item.id as string, index]))
  return all.filter((one) => {
    if (PHASES[one.phase].live) return true
    return (launchedAt.get(one.id) ?? -1) > lastUser
  })
}

/** The listed subagents as a tree in reading order: a parent, then its children, deeper. */
export function agentTree(listed: readonly SubagentView[]): AgentNode[] {
  const ids = new Set(listed.map((one) => one.id))
  const children = new Map<string | null, SubagentView[]>()
  for (const one of listed) {
    const parent = one.parent !== null && ids.has(one.parent) ? one.parent : null
    children.set(parent, [...(children.get(parent) ?? []), one])
  }
  const out: AgentNode[] = []
  const walk = (parent: string | null, depth: number) => {
    for (const one of children.get(parent) ?? []) {
      out.push({ subagent: one, depth })
      walk(one.id, depth + 1)
    }
  }
  walk(null, 0)
  return out
}

/** How many tool calls a subagent made. */
export function stepCount(items: readonly Item[], subagent: string): number {
  return items.filter((item) => item.subagent === subagent && 'tool' in item).length
}

/** A report's first line, for a finished subagent's row. */
export function reportLine(report: string | null): string | null {
  const line = report
    ?.split('\n')
    .map((part) => part.replace(/[#>*`_]/g, '').trim())
    .find((part) => part.length > 0)
  return line ?? null
}

/** The one the folded strip speaks of: one waiting on the person, else the first launched. */
export function headOf(listed: readonly SubagentView[]): SubagentView | null {
  return (
    listed.find((one) => PHASES[one.phase].waits) ??
    listed.find((one) => PHASES[one.phase].live) ??
    listed[0] ??
    null
  )
}
