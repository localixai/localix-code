/**
 * A session's subagents and background work as the chat words them: the main transcript (the
 * items no subagent made), one subagent's own items, where a subagent stands under the ones that
 * launched it, each phase's mark and words, the step one is on, and each
 * piece of background work's glyph and the intent that stops it. Pure: every moment is passed in.
 */
import type {
  BackgroundKind,
  BackgroundWork,
  Intent,
  Item,
  ItemId,
  SessionId,
  SubagentPhase,
  SubagentView,
} from '@localix-code/contracts'
import { itemId } from '@localix-code/contracts'

import type { IconName } from './icon-names.ts'
import { duration } from './time.ts'

/** The session's own conversation: what no subagent made. */
export function mainItems(items: readonly Item[]): Item[] {
  return items.filter((item) => item.subagent === null)
}

/**
 * The items `owner` shows (the chat when null, else a subagent's layer): its own, and for each
 * subagent of its that runs as its own session (no launching call among them) the first item of
 * that subagent's, where its card stands (`anchors`: that item's id → the subagent's).
 */
export function ownItems(
  items: readonly Item[],
  subagents: readonly SubagentView[],
  owner: string | null,
): { readonly items: Item[]; readonly anchors: ReadonlyMap<ItemId, string> } {
  const anchors = new Map<ItemId, string>()
  const mine = new Set(subagents.filter((one) => one.parent === owner).map((one) => one.id))
  if (mine.size === 0) return { items: items.filter((item) => item.subagent === owner), anchors }
  // One pass over a chat of thousands of items, run on every streamed word: which of the owner's
  // subagents a call among the items launched, and each one's first item.
  const launched = new Set<string>()
  const first = new Map<string, ItemId>()
  for (const item of items) {
    if (mine.has(item.id)) launched.add(item.id)
    const by = item.subagent
    if (by !== null && mine.has(by) && !first.has(by)) first.set(by, item.id)
  }
  for (const subagent of subagents) {
    const at = first.get(subagent.id)
    if (mine.has(subagent.id) && !launched.has(subagent.id) && at !== undefined) {
      anchors.set(at, subagent.id)
    }
  }
  return { items: items.filter((item) => item.subagent === owner || anchors.has(item.id)), anchors }
}

/** The items that are a subagent's own message to the person (a thought is not). */
const SAYS: { readonly [K in Item['kind']]?: true } = { text: true }

/**
 * The report to draw under a subagent's own items: none when it has none, or when its last item
 * is a message of its own that the report already says (an agent may send its last word both as
 * a message and as the report).
 */
export function reportOf(items: readonly Item[], subagent: SubagentView): string | null {
  const report = subagent.report
  if (!report) return null
  const last = items.findLast((item) => item.subagent === subagent.id)
  const said = last && SAYS[last.kind] && 'markdown' in last ? last.markdown.trim() : ''
  return said !== '' && report.includes(said) ? null : report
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

/**
 * The step it is on: its latest call at work, else its latest call; null before any. Looked for
 * from the end of the chat's items, as it is asked for on every streamed word.
 */
export function currentStep(items: readonly Item[], subagent: string): string | null {
  let latest: string | null = null
  for (let at = items.length - 1; at >= 0; at -= 1) {
    const item = items[at]
    if (item?.subagent !== subagent || !('tool' in item)) continue
    if (item.endedAt === null) return item.title.trim() || null
    latest ??= item.title
  }
  return latest?.trim() || null
}

/** The subagent before or after `id` in launch order, for stepping through them. */
export function neighbour(all: readonly SubagentView[], id: string, step: -1 | 1): string | null {
  const at = all.findIndex((one) => one.id === id)
  return at < 0 ? null : (all[at + step]?.id ?? null)
}

interface BackgroundFace {
  readonly icon: IconName
  /** What it is called where nothing names it. */
  readonly words: string
  /** It is a subagent: listed with the subagents, not as background work. */
  readonly agent: boolean
  /** The intent that stops this work alone. */
  readonly stop: (work: BackgroundWork, session: SessionId) => Intent | null
}

/** A tool call's stop: the call that shows the work, else the work's own id. */
function cancelTool(work: BackgroundWork, session: SessionId): Intent | null {
  const tool = itemId(work.tool ?? work.id)
  return tool ? { type: 'tool.cancel', session, tool } : null
}

export const BACKGROUND: { readonly [K in BackgroundKind]: BackgroundFace } = {
  tool: { icon: 'tool', words: 'Tool', agent: false, stop: cancelTool },
  terminal: {
    icon: 'terminal',
    words: 'Command',
    agent: false,
    stop: (work, session) => ({ type: 'terminal.cancel', session, terminal: work.id }),
  },
  subagent: { icon: 'sparkle', words: 'Subagent', agent: true, stop: cancelTool },
}

/** The intent that stops one piece of work; null when the harness does not let it. */
export function stopWork(work: BackgroundWork, session: SessionId): Intent | null {
  return work.stoppable ? BACKGROUND[work.kind].stop(work, session) : null
}
