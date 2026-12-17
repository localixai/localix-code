/**
 * What a tool call's line says: its glyph and verb by kind, what it is about (a path, a command,
 * a pattern), its state, and, for a chain, the one line that stands for all of it — the call at
 * work while one runs, a summary ("Read 3 files, ran 2 commands") once they are done.
 */
import type { ItemId, ToolItem, ToolKind, ToolStatus } from '@localix-code/contracts'

import type { IconName } from './icon-names.ts'
import { relativeTo } from './paths.ts'
import type { Step } from './rows.ts'
import { chainTools } from './rows.ts'
import { windowSubject, windowTitle } from './window-face.ts'

interface KindFace {
  /** The present verb, for a call at work or a single call: "Read", "Edit". */
  readonly verb: string
  /** The past verb, for a summary: "read", "edited". */
  readonly past: string
  /** What it counts: "file", "command". */
  readonly unit: string
  readonly icon: IconName
}

export const KIND_FACES: { readonly [K in ToolKind]: KindFace } = {
  read: { verb: 'Read', past: 'read', unit: 'file', icon: 'read' },
  edit: { verb: 'Edit', past: 'edited', unit: 'file', icon: 'edit' },
  delete: { verb: 'Delete', past: 'deleted', unit: 'file', icon: 'trash' },
  move: { verb: 'Move', past: 'moved', unit: 'file', icon: 'move' },
  search: { verb: 'Search', past: 'searched', unit: 'pattern', icon: 'search' },
  execute: { verb: 'Run', past: 'ran', unit: 'command', icon: 'terminal' },
  think: { verb: 'Think', past: 'thought', unit: 'time', icon: 'think' },
  fetch: { verb: 'Fetch', past: 'fetched', unit: 'page', icon: 'globe' },
  switch_mode: { verb: 'Switch mode', past: 'switched mode', unit: 'time', icon: 'split' },
  other: { verb: 'Run', past: 'ran', unit: 'tool', icon: 'tool' },
}

const STEP_STATES = ['working', 'waiting', 'done', 'failed', 'stopped'] as const
export type StepState = (typeof STEP_STATES)[number]

/** The states that open a line by themselves, so the person sees what went wrong. */
export const NEEDS_EYES: { readonly [S in StepState]: boolean } = {
  working: false,
  waiting: false,
  done: false,
  failed: true,
  stopped: false,
}

const BY_STATUS: { readonly [S in ToolStatus]: StepState } = {
  pending: 'working',
  running: 'working',
  paused: 'waiting',
  completed: 'done',
  failed: 'failed',
  cancelled: 'stopped',
}

/** A call's state; `asked` when a permission for it waits on the person. */
export function stepState(tool: ToolItem, asked: boolean): StepState {
  return asked ? 'waiting' : BY_STATUS[tool.status]
}

const SUBJECT_KEYS = ['command', 'file_path', 'path', 'pattern', 'query', 'url', 'description']

/** The first of the input's well-known keys, or a `window` action summary, when input is JSON. */
function inputSubject(input: string | null): string {
  const fromWindow = windowSubject(input)
  if (fromWindow !== null) return fromWindow
  if (!input) return ''
  try {
    const parsed: unknown = JSON.parse(input)
    if (typeof parsed !== 'object' || parsed === null) return ''
    const record = parsed as Record<string, unknown>
    const key = SUBJECT_KEYS.find((name) => typeof record[name] === 'string')
    return key ? String(record[key]) : ''
  } catch {
    // Input cut to a bound by the core is not whole JSON; the call is then named by its title.
    return ''
  }
}

/** What a call is about, on one line: its terminal's command, its first place, or its input. */
export function toolSubject(tool: ToolItem, cwd: string | null): string {
  for (const body of tool.body) if ('command' in body && body.command) return body.command
  const place = tool.locations[0]
  const subject = place ? relativeTo(place.path, cwd) : relativeTo(inputSubject(tool.input), cwd)
  return subject.split('\n')[0] ?? ''
}

/** The call's own words when short and not ending in its subject, else its kind's verb. */
export function toolTitle(tool: ToolItem, subject: string): string {
  const title = tool.title.trim()
  const fromWindow = windowTitle(title, tool.input)
  if (fromWindow !== null) return fromWindow
  // "Read src/a.ts" beside the subject src/a.ts says it twice: the verb is enough.
  const repeats = subject !== '' && title.endsWith(subject)
  if (title && !repeats && title.length <= 48) return title
  return KIND_FACES[tool.tool].verb
}

/** "read 3 files, ran 2 commands", in the order kinds first appear, the first word capitalised. */
export function summarize(tools: readonly ToolItem[]): string {
  const counts = new Map<string, { face: KindFace; count: number }>()
  for (const tool of tools) {
    const face = KIND_FACES[tool.tool]
    const key = `${face.past}|${face.unit}`
    const entry = counts.get(key)
    if (entry) entry.count++
    else counts.set(key, { face, count: 1 })
  }
  const words = [...counts.values()]
    .map(({ face, count }) => {
      if (face.unit === 'time') return count === 1 ? face.past : `${face.past} ${count} times`
      return `${face.past} ${count} ${face.unit}${count === 1 ? '' : 's'}`
    })
    .join(', ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

export interface ChainFace {
  readonly title: string
  readonly subject: string
  readonly icon: IconName
  readonly state: StepState
  /** A call is at work: the title shimmers and names it. */
  readonly live: boolean
  readonly elapsed: number
}

const SETTLED: readonly StepState[] = ['failed', 'stopped']

/** The state a finished chain shows: a failure first, then a stop, else done. */
function settledState(states: readonly StepState[]): StepState {
  return SETTLED.find((state) => states.includes(state)) ?? 'done'
}

/** The one line a chain shows for all its calls. */
export function chainFace(
  steps: readonly Step[],
  asked: ReadonlySet<ItemId>,
  cwd: string | null,
): ChainFace {
  const tools = chainTools(steps)
  const states = tools.map((tool) => stepState(tool, asked.has(tool.id)))
  const waiting = states.lastIndexOf('waiting')
  const working = states.lastIndexOf('working')
  const focus = tools[waiting >= 0 ? waiting : working] ?? tools.at(-1)
  const elapsed = tools.reduce((sum, tool) => sum + toolElapsed(tool), 0)
  if (!focus) return { title: '', subject: '', icon: 'tool', state: 'done', live: false, elapsed }
  const subject = toolSubject(focus, cwd)
  const named = waiting >= 0 || working >= 0 || tools.length === 1
  const live = waiting < 0 && working >= 0
  return {
    title: named ? toolTitle(focus, subject) : summarize(tools),
    subject: named ? (live ? (liveLine(focus) ?? subject) : subject) : '',
    icon: tools.length === 1 ? KIND_FACES[focus.tool].icon : 'list',
    state: waiting >= 0 ? 'waiting' : working >= 0 ? 'working' : settledState(states),
    live,
    // A sum of finished calls beside the call at work would read as that call's time.
    elapsed: live ? 0 : elapsed,
  }
}

// oxlint-disable-next-line no-control-regex
const ESCAPES = /\u001b(?:\[[0-9;?]*[@-~]|\][^\u0007]*\u0007|[@-Z\\-_])/g

/** The last line a running command printed, plain: what the line shows while it works. */
export function liveLine(tool: ToolItem): string | null {
  for (const body of tool.body) {
    if (!('output' in body) || body.output === '') continue
    const lines = body.output.replace(ESCAPES, '').split(/\r?\n|\r/)
    const last = lines.findLast((line) => line.trim() !== '')
    if (last) return last.trim()
  }
  return null
}

export interface ChainFacts {
  /** Calls that ended, any way. */
  readonly ended: number
  readonly total: number
  readonly failed: number
  /** Calls a permission waits on. */
  readonly waiting: number
}

/** The counts a chain's line says beside its words: progress, failures, waits. */
export function chainFacts(steps: readonly Step[], asked: ReadonlySet<ItemId>): ChainFacts {
  const states = chainTools(steps).map((tool) => stepState(tool, asked.has(tool.id)))
  const count = (state: StepState) => states.filter((one) => one === state).length
  const waiting = count('waiting')
  return {
    ended: states.length - count('working') - waiting,
    total: states.length,
    failed: count('failed'),
    waiting,
  }
}

/** How long a call took, when both ends are known. */
export function toolElapsed(tool: ToolItem): number {
  return tool.startedAt !== null && tool.endedAt !== null ? tool.endedAt - tool.startedAt : 0
}

/** Whether a call has anything to open: a body, places, or its raw input or output. */
export function hasDetail(tool: ToolItem): boolean {
  return tool.body.length > 0 || tool.locations.length > 0 || !!tool.input || !!tool.output
}
