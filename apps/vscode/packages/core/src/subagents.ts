/**
 * Subagents the agent runs in a session (`ai.localix/subagent` in an update's own `_meta`): the
 * update that launches one (`launch`, with its `name`) makes it, keyed by its launching tool
 * call's id; updates it made (`parent`) make items marked as its; a nested one's parent is the
 * subagent that made its launching call. Its phase follows the launching call (and any question
 * open on it or on one of its steps), its report is the marked update's text, else the launching
 * call's final text. Harnesses are opaque here: which updates are marked, the daemon decides.
 */
import type {
  Ask,
  Item,
  SubagentPhase,
  SubagentView,
  ToolBody,
  ToolItem,
  ToolStatus,
} from '@localix-acp/contracts'

import { markdownOf, markdownOfAll } from './content.ts'
import type { Ctx } from './fold-types.ts'
import type { Live, SubagentMark } from './state.ts'
import type { Tx } from './tx.ts'
import { setLive } from './tx.ts'
import type { Obj } from './wire.ts'
import { bool, child, meta, obj, str } from './wire.ts'

const MARK = 'ai.localix/subagent'

/** The subagent that made the update, by its own `_meta`; null for the session's own. */
export function subagentOf(update: Obj): string | null {
  return str(obj(meta(update, MARK)), 'parent')
}

/** The text a marked report carries: the marker's own string, else the update's content. */
function reportOf(marker: Obj, update: Obj): string | null {
  const said = str(marker, 'report')
  if (said !== null) return said
  if (!bool(marker, 'report')) return null
  const content = update['content']
  const text = Array.isArray(content) ? markdownOfAll(content) : markdownOf(content)
  return text.length > 0 ? text : null
}

function launched(prior: SubagentMark | undefined, marker: Obj, ctx: Ctx): SubagentMark {
  const launch = child(marker, 'launch')
  return {
    name: str(launch, 'name') ?? prior?.name ?? null,
    background: bool(marker, 'background') ?? prior?.background ?? false,
    parent: prior?.parent ?? ctx.subagent,
    report: prior?.report ?? null,
    startedAt: prior?.startedAt ?? ctx.at,
  }
}

/** The marks of one update kept: a launch, a report, whether it runs in the background. */
export function markSubagent(tx: Tx, ctx: Ctx, update: Obj): void {
  const marker = obj(meta(update, MARK))
  if (!marker) return
  const call = str(update, 'toolCallId')
  setLive(tx, ctx.session, (live) => {
    const marks = { ...live.marks }
    const launches =
      call !== null && (child(marker, 'launch') !== null || Object.hasOwn(marks, call))
    if (call !== null && launches) marks[call] = launched(marks[call], marker, ctx)
    const report = reportOf(marker, update)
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

function viewOf(id: string, mark: SubagentMark, { items, asks }: Seen): SubagentView {
  const call = items.find((item) => item.id === id)
  const tool = call && 'tool' in call ? call : null
  const steps = new Set(items.filter((item) => item.subagent === id).map((item) => item.id))
  const phase = tool ? PHASES[tool.status] : 'running'
  return {
    id,
    name: mark.name,
    phase: ASKABLE[phase] && waits(asks, id, steps) ? 'waiting' : phase,
    background: mark.background,
    parent: mark.parent,
    ...fromCall(tool, mark),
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
