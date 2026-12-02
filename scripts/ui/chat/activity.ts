//! A visible reply, plan, or turn boundary ends a run of calls; thoughts fill its timeline.
import { nth } from '../shared/nth'
import type { Entry, Tool } from './transcript'

type Id = Entry['id']

/** What grouping reads of an entry: its id, its kind, and a reply's or a thought's words. */
export interface Grouped {
  readonly id: Id
  readonly kind: string
  readonly text?: string
}

/** A run of calls, with the thoughts between them, keyed by its first call's id. */
export interface Chain<E> {
  readonly kind: 'chain'
  readonly id: Id
  readonly steps: readonly E[]
}

/** An entry as the conversation draws it: on its own, or a step of a chain. */
export type Group<E> = E | Chain<E>

/** How a call stands, as its row says it. */
export type ToolState = 'waiting' | 'working' | 'done' | 'failed' | 'stopped'

/** What a call's face reads of it. */
export type Call = Pick<Tool, 'kind' | 'title' | 'rawInput' | 'locations'>

/** A call's row: its words, its glyph, what it was about, and the file when that is all it was. */
export interface CallFace {
  readonly title: string
  readonly icon: string
  readonly subject: string
  readonly file: string | null
}

/** A chain's row: its words and glyph, how it stands, and how long and how far it went. */
export interface ChainFace {
  readonly title: string
  readonly subject: string
  readonly file: string | null
  readonly icon: string
  readonly state: ToolState
  readonly elapsed: number
  readonly live: boolean
  readonly progress: string | null
  readonly failed: number
}

/** What a call was given, each field read for what it is. */
interface Input {
  readonly file_path?: unknown
  readonly path?: unknown
  readonly notebook_path?: unknown
  readonly command?: unknown
  readonly description?: unknown
  readonly pattern?: unknown
  readonly url?: unknown
  readonly query?: unknown
}

const same = (a: readonly unknown[], b: readonly unknown[]) =>
  a.length === b.length && a.every((step, index) => step === b[index])
// No entry of the transcript is of the kind `chain`: one that is, is a group made here.
export const isChain = <E extends Grouped>(group: Group<E>): group is Chain<E> => group.kind === 'chain'
const words = (entry: Grouped) => entry.text ?? ''

/** The transcript's entries with each run of calls as one chain. A chain whose steps are the very
 *  entries of one in `previous` is that object again, so a streamed chunk elsewhere redraws none
 *  of the settled chains. */
export function groupActivity<E extends Grouped>(entries: readonly E[], previous: readonly Group<E>[] = []): Group<E>[] {
  const before = new Map(previous.filter(isChain).map((group) => [group.id, group]))
  const groups: Group<E>[] = []
  let run: E[] = []
  let firstCall: E | undefined
  function flush() {
    const prior = firstCall && before.get(firstCall.id)
    if (prior && same(prior.steps, run)) groups.push(prior)
    else if (firstCall) groups.push({ kind: 'chain', id: firstCall.id, steps: run })
    else groups.push(...run.filter((entry) => entry.kind === 'think'))
    firstCall = undefined
    run = []
  }
  for (const entry of entries) {
    if (entry.kind === 'tool') {
      firstCall ??= entry
      run.push(entry)
    } else if (entry.kind === 'think' || (entry.kind === 'say' && !words(entry).trim())) {
      if (words(entry).trim()) run.push(entry)
    } else {
      flush()
      groups.push(entry)
    }
  }
  flush()
  return groups
}

const status: Readonly<Record<string, ToolState | undefined>> = {
  completed: 'done', failed: 'failed', cancelled: 'stopped', denied: 'stopped',
}
export function toolState(tool: Pick<Tool, 'status'>, running: boolean, asking: boolean): ToolState {
  if (asking) return 'waiting'
  return status[String(tool.status)] || (running ? 'working' : 'stopped')
}

/** A kind of call's verb, glyph and unit. */
type Verb = readonly [verb: string, icon: string, unit: string]
const kinds: Readonly<Record<string, Verb | undefined>> = {
  read: ['Read', 'file', 'file'], edit: ['Edited', 'edit', 'file'],
  delete: ['Deleted', 'cross', 'file'], move: ['Moved', 'edit', 'file'],
  search: ['Searched', 'search', 'place'], execute: ['Ran', 'run', 'command'],
  fetch: ['Fetched', 'web', 'page'], think: ['Ran', 'tool', 'step'],
}
const kindOf = (tool: Pick<Tool, 'kind'>): Verb => kinds[String(tool.kind)] || ['Ran', 'tool', 'tool']

/** The call's own words when they are short and do not end in its subject ("Read src/b.ts"
 *  beside the file says it twice), else its kind's verb. */
function titleOf(tool: Call, subject: string, verb: string): string {
  const title = String(tool.title || '').trim()
  const parts = title.split(' ')
  const tail = nth(parts, parts.length - 1)
  const repeats = !!subject && (subject.endsWith(title) || (title.includes(' ') && tail.length > 1 && subject.endsWith(tail)))
  if (title && !repeats && title !== 'Terminal' && title.length < 48) return title
  return verbs[verb] || verb
}
const verbs: Readonly<Record<string, string | undefined>> = {
  Edited: 'Edit', Deleted: 'Delete', Moved: 'Move', Searched: 'Search', Ran: 'Run', Fetched: 'Fetch',
}

export function callFace(tool: Call): CallFace {
  const raw = tool.rawInput || {}
  const input: Input = typeof raw === 'object' ? raw : {}
  const path = tool.locations?.[0]?.path || input.file_path || input.path || input.notebook_path
  const command = typeof input.command === 'string' && input.command.trim() ? input.command : null
  // A pattern, an address or a query says more than the folder it was looked for in.
  const subject = String(command || input.pattern || input.url || input.query || path || '')
  const [verb, icon] = kindOf(tool)
  // The subject is a file when nothing else (a command, a pattern) named the call.
  const file = path && String(path) === subject ? subject : null
  // A command says what it is for in words when the agent gave them; its line follows, quiet.
  const said = command && typeof input.description === 'string' ? input.description.trim() : ''
  return { title: said || titleOf(tool, subject, verb), icon, subject, file }
}

export function summaryOf(tools: readonly Pick<Tool, 'kind'>[]): string {
  const counts = new Map<string, number>()
  for (const tool of tools) {
    const [verb, , unit] = kindOf(tool)
    const name = `${verb}|${unit}`
    counts.set(name, (counts.get(name) || 0) + 1)
  }
  // One sentence: only its first verb is capitalised.
  return [...counts].map(([name, count], at) => {
    const [verb = '', unit = ''] = name.split('|')
    return `${at ? verb.toLowerCase() : verb} ${count} ${unit}${count === 1 ? '' : 's'}`
  }).join(', ')
}

type ToolEntry = Extract<Entry, { kind: 'tool' }>

export function chainFace(steps: readonly Entry[], running: boolean, latest: boolean, askedIds: ReadonlySet<string>): ChainFace {
  const calls = steps.filter((step): step is ToolEntry => step.kind === 'tool').map((step) => step.tool)
  const states = calls.map((call) => toolState(call, running, askedIds.has(call.id)))
  const waiting = states.lastIndexOf('waiting')
  const working = states.lastIndexOf('working')
  const chosen = calls[waiting >= 0 ? waiting : working] || nth(calls, calls.length - 1)
  const single = calls.length === 1
  const live = waiting < 0 && (working >= 0 || latest)
  const face = callFace(chosen)
  return {
    title: live || waiting >= 0 || single ? face.title : summaryOf(calls),
    subject: live || waiting >= 0 || single ? face.subject : '',
    file: live || waiting >= 0 || single ? face.file : null,
    icon: single ? face.icon : 'list',
    state: waiting >= 0 ? 'waiting' : live ? 'working' :
      states.includes('failed') ? 'failed' : states.includes('stopped') ? 'stopped' : 'done',
    elapsed: calls.reduce((sum, call) => sum + (call.took || 0), 0),
    live,
    // At work, how far the chain has come; settled, how many of its steps failed.
    progress: live && calls.length > 1 ? `${states.filter((state) => state === 'done').length}/${calls.length}` : null,
    failed: states.filter((state) => state === 'failed').length,
  }
}
