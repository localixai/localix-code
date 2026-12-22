/**
 * Subagents the agent runs in a session (`ai.localix/subagent` in an update's own `_meta`): the
 * update that launches one (`launch`, with its `name`) makes it, keyed by its launching tool
 * call's id; updates it made (`parent`) make items marked as its; a nested one's parent is the
 * subagent that made its launching call. Its phase follows the launching call (and any question
 * open on it or on one of its steps), its report is the one the marker says, else the launching
 * call's final text. Harnesses are opaque here: which updates are marked, the daemon decides.
 */
import type { SubagentMeta } from '@localix-ai/localixd-sdk'
import type {
  Ask,
  Item,
  SubagentPhase,
  SubagentView,
  ToolBody,
  ToolItem,
  ToolStatus,
} from '@localix-code/contracts'

import type { Ctx } from './fold-types.ts'
import type { ChildSession, Live, SubagentMark } from './state.ts'
import type { Tx } from './tx.ts'
import { liveOf, setLive } from './tx.ts'
import type { Obj } from './wire.ts'
import { metaOf, str } from './wire.ts'

/**
 * `ai.localix/subagent` of an update. Every update kind carries it, each read by the same decoder
 * in the SDK, so it is read as a `ToolCallUpdate`'s.
 */
export function subagentMark(update: Obj): SubagentMeta | null {
  return metaOf('ToolCallUpdate', update, 'ai.localix/subagent')
}

/** The subagent that made the update, by its own `_meta`; null for the session's own. */
export function subagentOf(update: Obj): string | null {
  return subagentMark(update)?.parent ?? null
}

function launched(prior: SubagentMark | undefined, marker: SubagentMeta, ctx: Ctx): SubagentMark {
  const base = prior ?? BLANK_MARK
  return {
    ...base,
    name: marker.launch?.name ?? base.name,
    background: marker.background ?? base.background,
    parent: base.parent ?? ctx.subagent,
    startedAt: base.startedAt ?? ctx.at,
  }
}

const BLANK_MARK: SubagentMark = {
  name: null,
  background: false,
  parent: null,
  report: null,
  startedAt: null,
  session: null,
}

/**
 * The marks of one update kept: a launch, a report, whether it runs in the background. Most
 * updates only name who made them, which marks nothing.
 */
export function markSubagent(tx: Tx, ctx: Ctx, update: Obj, marker: SubagentMeta): void {
  const call = str(update, 'toolCallId')
  const marked = liveOf(tx, ctx.session)?.marks ?? {}
  const launches = call !== null && (marker.launch !== undefined || Object.hasOwn(marked, call))
  const report = marker.report ?? null
  if (!launches && report === null) return
  setLive(tx, ctx.session, (live) => {
    const marks = { ...live.marks }
    if (call !== null && launches) marks[call] = launched(marks[call], marker, ctx)
    const target = call !== null && launches ? call : ctx.subagent
    const mark = target === null ? undefined : marks[target]
    if (target !== null && mark && report !== null) marks[target] = { ...mark, report }
    return { marks }
  })
}

const PHASES: { readonly [K in ToolStatus]: SubagentPhase } = {
  pending: 'running',
  running: 'running',
  paused: 'waiting',
  completed: 'done',
  failed: 'failed',
  cancelled: 'stopped',
}

/** The launching call's last text, what the subagent handed back when no update marked one. */
function finalText(body: readonly ToolBody[]): string | null {
  const texts = body.flatMap((entry) => ('markdown' in entry ? [entry.markdown] : []))
  return texts.at(-1) ?? null
}

/** Phases a question on the subagent or one of its steps turns into `waiting`. */
const ASKABLE: { readonly [K in SubagentPhase]: boolean } = {
  running: true,
  waiting: false,
  done: false,
  failed: false,
  stopped: false,
}

function waits(asks: readonly Ask[], id: string, steps: ReadonlySet<string>): boolean {
  return asks.some(
    (ask) => 'tool' in ask && ask.tool !== null && (ask.tool === id || steps.has(ask.tool)),
  )
}

interface Seen {
  readonly items: readonly Item[]
  readonly asks: readonly Ask[]
}

/** What the launching call says of the subagent: its title, its times, its final text. */
function fromCall(tool: ToolItem | null, mark: SubagentMark) {
  const endedAt = tool?.endedAt ?? null
  const final = tool && endedAt !== null ? finalText(tool.body) : null
  return {
    title: tool?.title || mark.name || '',
    startedAt: mark.startedAt ?? tool?.startedAt ?? null,
    endedAt,
    report: mark.report ?? final,
  }
}

/** A subagent that runs as its own session: its state is its own, not a launching call's. */
function fromSession(mark: SubagentMark, session: ChildSession) {
  return {
    phase: session.phase,
    title: session.title ?? mark.name ?? '',
    startedAt: mark.startedAt,
    endedAt: session.endedAt,
    report: mark.report,
    stop: session.cancel ? ('session' as const) : ('none' as const),
  }
}

function fromLaunch(id: string, mark: SubagentMark, items: readonly Item[]) {
  const call = items.find((item) => item.id === id)
  const tool = call && 'tool' in call ? call : null
  return {
    phase: tool ? PHASES[tool.status] : 'running',
    ...fromCall(tool, mark),
    stop: 'call' as const,
  }
}

function viewOf(id: string, mark: SubagentMark, { items, asks }: Seen): SubagentView {
  const steps = new Set(items.filter((item) => item.subagent === id).map((item) => item.id))
  const own = mark.session ? fromSession(mark, mark.session) : fromLaunch(id, mark, items)
  return {
    id,
    name: mark.name,
    background: mark.background,
    parent: mark.parent,
    ...own,
    phase: ASKABLE[own.phase] && waits(asks, id, steps) ? 'waiting' : own.phase,
  }
}

/** The session's subagents as the view shows them, from their marks and the items. */
export function subagentViews(
  live: Live,
  items: readonly Item[],
  asks: readonly Ask[],
): SubagentView[] {
  return Object.entries(live.marks).map(([id, mark]) => viewOf(id, mark, { items, asks }))
}
