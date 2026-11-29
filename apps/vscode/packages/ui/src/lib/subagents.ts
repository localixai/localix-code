/**
 * A session's subagents and background work as the chat words them: the main transcript (the
 * items no subagent made), one subagent's own items, where a subagent stands under the ones that
 * launched it, each phase's mark and words, how many are at work, the step one is on, and each
 * piece of background work's words and the intent that stops it. Pure: every moment is passed in.
 */
import type {
  BackgroundKind,
  BackgroundWork,
  Intent,
  Item,
  SessionId,
  SessionView,
  SubagentPhase,
  SubagentView,
} from '@localix-acp/contracts'
import { itemId } from '@localix-acp/contracts'

import type { IconName } from './icon-names.ts'
import { duration } from './time.ts'

/** The session's subagents, in launch order. */
export const subagentsOf = (session: SessionView): readonly SubagentView[] => session.subagents

/** The work the agent keeps running after its turn. */
export const backgroundOf = (session: SessionView): readonly BackgroundWork[] => session.background

/** The session's own conversation: what no subagent made. */
export function mainItems(items: readonly Item[]): Item[] {
  return items.filter((item) => item.subagent === null)
}

/** One subagent's own items, in order. */
export function itemsOf(items: readonly Item[], subagent: string): Item[] {
  return items.filter((item) => item.subagent === subagent)
}

/** The subagent and the ones that launched it, the topmost first; empty when unknown. */
export function subagentPath(all: readonly SubagentView[], id: string): SubagentView[] {
  const byId = new Map(all.map((one) => [one.id, one]))
  const path: SubagentView[] = []
  for (let at = byId.get(id); at && !path.includes(at); at = byId.get(at.parent ?? '')) {
    path.unshift(at)
  }
  return path
}

/** What a subagent is called: its name, else its title. */
export const subagentName = (subagent: SubagentView): string =>
  subagent.name?.trim() || subagent.title.trim() || 'Subagent'

interface PhaseFace {
  readonly icon: IconName
  readonly words: string
  /** It is at work: it shimmers, its time counts, it can be stopped. */
  readonly live: boolean
  /** It waits on the person. */
  readonly waits: boolean
}

export const PHASES: { readonly [P in SubagentPhase]: PhaseFace } = {
  running: { icon: 'sparkle', words: 'Running', live: true, waits: false },
  waiting: { icon: 'shield', words: 'Waiting', live: true, waits: true },
  done: { icon: 'check', words: 'Done', live: false, waits: false },
  failed: { icon: 'cross', words: 'Failed', live: false, waits: false },
  stopped: { icon: 'stop', words: 'Stopped', live: false, waits: false },
}

/** How long it has worked, or worked: `12s`, `1m 05s`; empty when its start is unknown. */
export function subagentTime(subagent: SubagentView, now: number): string {
  if (subagent.startedAt === null) return ''
  const end = PHASES[subagent.phase].live ? now : (subagent.endedAt ?? now)
  return duration(end - subagent.startedAt)
}

/** The step it is on: its latest call at work, else its latest call; null before any. */
export function currentStep(items: readonly Item[], subagent: string): string | null {
  const calls = itemsOf(items, subagent).flatMap((item) => ('tool' in item ? [item] : []))
  const working = calls.findLast((call) => call.endedAt === null)
  return (working ?? calls.at(-1))?.title.trim() || null
}

/** How many are at work: `2 subagents running · 1 waiting`; empty when none is. */
export function liveText(all: readonly SubagentView[]): string {
  const live = all.filter((one) => PHASES[one.phase].live)
  const waiting = live.filter((one) => PHASES[one.phase].waits).length
  const running = live.length - waiting
  if (running + waiting === 0) return ''
  const head = `${running} ${running === 1 ? 'subagent' : 'subagents'} running`
  return waiting > 0 ? `${head} · ${waiting} waiting` : head
}

/** The subagent before or after `id` in launch order, for stepping through them. */
export function neighbour(all: readonly SubagentView[], id: string, step: -1 | 1): string | null {
  const at = all.findIndex((one) => one.id === id)
  return at < 0 ? null : (all[at + step]?.id ?? null)
}

interface BackgroundFace {
  readonly icon: IconName
  /** The intent that stops this work alone. */
  readonly stop: (work: BackgroundWork, session: SessionId) => Intent | null
}

/** A tool call's stop: the call that shows the work, else the work's own id. */
function cancelTool(work: BackgroundWork, session: SessionId): Intent | null {
  const tool = itemId(work.tool ?? work.id)
  return tool ? { type: 'tool.cancel', session, tool } : null
}

export const BACKGROUND: { readonly [K in BackgroundKind]: BackgroundFace } = {
  tool: { icon: 'tool', stop: cancelTool },
  terminal: {
    icon: 'terminal',
    stop: (work, session) => ({ type: 'terminal.cancel', session, terminal: work.id }),
  },
  subagent: { icon: 'sparkle', stop: cancelTool },
}

/** The intent that stops one piece of work; null when the harness does not let it. */
export function stopWork(work: BackgroundWork, session: SessionId): Intent | null {
  return work.stoppable ? BACKGROUND[work.kind].stop(work, session) : null
}

/** The folded strip's words: `3 running in background`. */
export const backgroundText = (count: number): string => `${count} running in background`
