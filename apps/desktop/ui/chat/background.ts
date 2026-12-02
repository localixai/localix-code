//! What runs in the background of the chat's session, as rows over the composer: the session's
//! own background work as ACP's `state_update` tells it (a command left running, a watch or
//! another call that goes on, a detached subagent), and the subagents at work, or done with a
//! command of their own still running (their `work`). Each row says what it is as its call does;
//! a subagent opens its own work, a call the chain it is in. A state is a snapshot: the next one
//! replaces it, so work that ended leaves. No I/O.
import { isKnownBackgroundWork, type BackgroundWork } from '@localix-ai/localixd-sdk'
import { nth } from '../shared/nth'
import { groupActivity } from './activity'
import { phaseOf, taskOf, type Subs, type Sub } from './subagents'
import type { Entry, Tool } from './transcript'

/** A session's last state as the chat keeps it: its word for where it is, and its background. */
export interface Kept {
  readonly state: string | null
  readonly background: readonly BackgroundWork[]
}

/** Each session's last state, by its id. */
export type States = Readonly<Record<string, Kept | undefined>>

/** A `state_update` with its session's id, as the routing hands it on. */
export interface Snapshot {
  readonly sessionId?: unknown
  readonly state?: string
  readonly background?: readonly BackgroundWork[] | null
}

/** What the rows are made from: the session, its states, its subagents and their launching
 *  calls, its transcript, and whether its turn runs. */
export interface Facts {
  readonly session: string | null
  readonly states: States
  readonly subs: Subs
  readonly launches: ReadonlyMap<string, Tool>
  readonly entries: readonly Entry[]
  readonly busy: boolean
}

/** A row over the composer: a subagent, a command or a watch the session left running, or work
 *  of a kind the chat does not name. */
export type WorkRow =
  | { readonly key: string; readonly kind: 'subagent'; readonly label: string; readonly sub: string | null;
      readonly detail: string; readonly meta: string; readonly stoppable?: boolean }
  | { readonly key: string; readonly kind: 'command' | 'watch'; readonly label: string; readonly code: boolean;
      readonly detail: string; readonly detailCode: boolean; readonly meta: string; readonly chain: Entry['id'] | null }
  | { readonly key: string; readonly kind: 'other'; readonly label: string; readonly detail: string;
      readonly meta: string; readonly chain: null }

/** What a call was given that its row says, each field read for what it is. */
interface Input {
  readonly command?: unknown
  readonly description?: unknown
}

/** `states` with the snapshot `params` (a `state_update` with its session's id) says kept for its
 *  session; `states` itself when it says none. A state that lists no `background` says nothing
 *  of it (the agent did not report it, not that nothing runs): what was last known stays. */
export function keepState(states: States, params: Snapshot | null | undefined): States {
  if (typeof params?.sessionId !== 'string') return states
  const background = Array.isArray(params.background) ? params.background
    : states[params.sessionId]?.background || []
  return { ...states, [params.sessionId]: { state: params.state || null, background } }
}

const toolsOf = (entries: readonly Entry[]) => new Map((entries || [])
  .flatMap((entry): [string, Tool][] => entry.kind === 'tool' ? [[entry.tool.id, entry.tool]] : []))

const line = (text: unknown) => nth(String(text || '').trim().split('\n'), 0)
/** What a call was given, or nothing for no call. */
function inputOf(tool: Tool | undefined): Input {
  const raw = tool?.rawInput
  return typeof raw === 'object' && raw !== null ? raw : {}
}
/** A call's command, on one line. */
const commandOf = (tool: Tool | undefined) => line(inputOf(tool).command)
/** What a call is for, in words: its description, else a title that is not just its command or
 *  its tool's bare name. */
function wordsOf(tool: Tool | undefined): string {
  const said = line(inputOf(tool).description)
  if (said) return said
  const title = line(tool?.title)
  return title && title !== commandOf(tool) && !['Terminal', 'Bash', 'Monitor'].includes(title) ? title : ''
}

/** The chain call `id` is a step of, by its first call's id (what Activity opens). */
function chainOf(entries: readonly Entry[], id: string): Entry['id'] | null {
  const chain = groupActivity(entries).find((group) => group.kind === 'chain'
    && group.steps.some((step) => step.kind === 'tool' && step.tool.id === id))
  return chain?.id || null
}

/** How much of a subagent's own work runs on in the background: as its update said it, or its
 *  own session's state. */
const subWork = (sub: Sub, states: States) => (sub.work?.length ? sub.work : states?.[sub.id]?.background || []).length

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

/** The rows of session `session`'s background work, subagents first. */
export function workOf({ session, states, subs, launches, entries, busy }: Facts): WorkRow[] {
  const background = (session === null ? undefined : states?.[session])?.background || []
  const listed = new Set(background.flatMap((item) =>
    isKnownBackgroundWork(item) && item.type === 'subagent' ? [item.sessionId] : []))
  const rows: WorkRow[] = []
  for (const sub of Object.values(subs || {})) {
    const running = phaseOf(sub, launches.get(sub.id), busy) === 'running'
    const work = subWork(sub, states)
    if (!running && !work && !listed.has(sub.id)) continue
    listed.delete(sub.id)
    // Done with its turn while its own commands run on: what runs is counted beside what it was asked.
    rows.push({ key: `sub:${sub.id}`, kind: 'subagent', label: sub.name || sub.kind || 'Subagent', sub: sub.id,
      detail: taskOf(sub, launches.get(sub.id)), meta: !running && work ? plural(work, 'command') : '',
      stoppable: Boolean(sub.stoppable) })
  }
  for (const id of listed) rows.push({ key: `sub:${id}`, kind: 'subagent', label: 'Subagent', sub: null, detail: '', meta: '' })
  const tools = toolsOf(entries)
  for (const [at, item] of background.entries()) {
    if (isKnownBackgroundWork(item) && (item.type === 'terminal' || item.type === 'tool_call')) {
      const id = item.type === 'terminal' ? item.terminalId : item.toolCallId
      const tool = tools.get(id)
      // Named by what it is for, its command beside in the code font; a bare command is its name.
      const [words, command] = [wordsOf(tool), commandOf(tool)]
      rows.push({ key: `${item.type}:${id}`, kind: item.type === 'terminal' ? 'command' : 'watch',
        label: words || command || (item.type === 'terminal' ? 'Command' : 'Background call'),
        code: !words && Boolean(command), detail: words ? command : '', detailCode: Boolean(words && command),
        meta: '', chain: tool ? chainOf(entries, id) : null })
    } else if (item.type !== 'subagent') {
      rows.push({ key: `other:${at}`, kind: 'other', label: 'Background work', detail: '', meta: '', chain: null })
    }
  }
  return rows
}
