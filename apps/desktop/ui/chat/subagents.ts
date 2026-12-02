//! Subagents the agent runs in a session, in the two ways the daemon says them:
//! - as ACP's own: `subagent_update` makes one by its session id, with its title, its kind and its
//!   state; `session_message` carries what the chat's agent sent it (its task) and what it sent
//!   back (its report). Its own session's updates, which the daemon passes on under its id, are
//!   its steps (`own`).
//! - marked (`ai.localix/subagent` in an update's own `_meta`, read with `readMeta`): the update
//!   that launches one (`launch`, with its `name`) makes it, keyed by its launching tool call's
//!   id; an update it made (`parent`) goes to its own transcript; `background` and `report` are
//!   kept.
//! Nothing here knows a harness. No I/O: the session gives `read` and `write` of its `subs`.
import {
  isKnownStateUpdate,
  type BackgroundWork,
  type KnownSessionUpdate,
  type SessionMessage,
  type SubagentUpdate,
} from '@localix-ai/localixd-sdk'
import { markerOf } from './protocol'
import { createTranscript, tell, textOf, type Entry, type Tool, type Transcript } from './transcript'

/** Whether a subagent's last entry is a message of its own that `report` already says. */
function saidLast(entries: readonly Entry[], report: string): boolean {
  const last = entries.at(-1)
  const said = last?.kind === 'say' ? last.text.trim() : ''
  return said !== '' && report.includes(said)
}

/** A subagent as the chat keeps it. */
export interface Sub {
  readonly id: string
  readonly name: string | null
  readonly kind?: string | null
  /** Its own word for where it is, when the daemon says it: running, done, stopped, failed. */
  readonly state?: string | null
  readonly background: boolean
  /** Its own background work, as its last state listed it. */
  readonly work?: readonly BackgroundWork[]
  readonly stoppable?: boolean
  readonly parent: string | null
  readonly started: number
  readonly entries: readonly Entry[]
  readonly task?: string | null
  readonly report: string | null
}

export type Subs = Readonly<Record<string, Sub>>

/** The subagent that made `update`, or null for the session's own. */
export function parentOf(update: object | null | undefined): string | null {
  return markerOf(update)?.parent || null
}

/** A subagent's turn ended for this reason: what it reads as. */
const IDLE: Readonly<Record<string, string>> = {
  end_turn: 'done', cancelled: 'stopped', refusal: 'failed', max_tokens: 'done', max_turn_requests: 'done',
}

type Native = SubagentUpdate | SessionMessage

export function createSubagents(read: () => Subs, write: (subs: Subs) => void) {
  const books = new Map<string, Transcript>()
  const put = (id: string, change: Partial<Sub>) => {
    const all = read()
    write({ ...all, [id]: { ...all[id], ...change } as Sub })
  }
  /** The transcript of subagent `id`'s own updates, made the first time it says something. */
  function transcriptOf(id: string): Transcript {
    let book = books.get(id)
    if (!book) {
      book = createTranscript(() => read()[id]?.entries || [], (entries) => put(id, { entries }))
      books.set(id, book)
    }
    return book
  }
  function started(update: SubagentUpdate) {
    const id = update.sessionId
    const prior = read()[id]
    const state = update.state && isKnownStateUpdate(update.state) ? update.state : null
    const said = state?.state === 'idle' ? IDLE[state.stopReason ?? ''] || 'done' : state?.state
    put(id, {
      id,
      name: update.title || prior?.name || null,
      kind: update.description || prior?.kind || null,
      state: said || prior?.state || 'running',
      // `state.background` lists the subagent's own background work (a terminal it left
      // running), not that the subagent itself runs on: its state says that. It is kept as
      // its `work`, a snapshot the next state replaces.
      background: false,
      work: Array.isArray(state?.background) ? state.background : prior?.work || [],
      // Patch semantics: an update without `capabilities` keeps what an earlier one offered.
      stoppable: 'capabilities' in update ? Boolean(update.capabilities?.cancel) : prior?.stoppable ?? false,
      parent: prior?.parent ?? null,
      started: prior?.started ?? Date.now(),
      entries: prior?.entries || [],
      task: prior?.task ?? null,
      report: prior?.report ?? null,
    })
    // Its turn over, what it was saying is said: no line of its work goes on being written.
    if (state?.state === 'idle') books.get(id)?.settle()
    return { launched: prior ? null : id }
  }
  function message(update: SessionMessage) {
    const text = textOf(update.content).trim()
    const to = read()[update.recipientSessionId ?? '']
    const sub = to || read()[update.senderSessionId ?? '']
    if (!sub || !text) return { launched: null }
    // Heard in the chat's session and again in the subagent's own: kept once.
    const key = `${sub.id}:${update.messageId}`
    if (update.messageId && sub.entries.some((entry) => entry.id === key)) return { launched: null }
    if (to) put(sub.id, { task: sub.task ?? text, entries: [...sub.entries, { id: key, kind: 'you', text }] })
    // An agent may send its last word both as its own message and as the report: written once.
    else if (saidLast(sub.entries, text)) put(sub.id, { report: text })
    else put(sub.id, { report: text, entries: [...sub.entries, { id: key, kind: 'say', text }] })
    return { launched: null }
  }
  /** Keeps what an ACP subagent update says; null for any other update. `launched` names a
   *  subagent heard of for the first time, for the chat to show where it began. */
  function native(update: KnownSessionUpdate | Native & { readonly sessionUpdate?: string }): { launched: string | null } | null {
    if (update.sessionUpdate === 'subagent_update') return started(update as SubagentUpdate)
    if (update.sessionUpdate === 'session_message') return message(update as SessionMessage)
    return null
  }
  return {
    clear() { books.clear() },
    /** Keeps what `update` marks (a launch, a report, the background) and answers where its
     *  content goes: the transcript of the subagent that made it, or null for the chat's own. */
    route(update: KnownSessionUpdate): string | null {
      const marker = markerOf(update)
      if (!marker) return null
      const parent = marker.parent || null
      const call = 'toolCallId' in update && typeof update.toolCallId === 'string' ? update.toolCallId : null
      const known = call !== null && Object.hasOwn(read(), call)
      const launch = marker.launch ?? null
      if (call !== null && (launch || known)) {
        const prior = read()[call]
        put(call, {
          id: call,
          name: launch?.name || prior?.name || null,
          background: marker.background ?? prior?.background ?? false,
          parent: prior ? prior.parent ?? null : parent,
          started: prior?.started ?? Date.now(),
          entries: prior?.entries || [],
          report: prior?.report ?? null,
        })
      }
      const target = call !== null && (launch || known) ? call : parent
      if (marker.report !== undefined && target !== null && read()[target]) put(target, { report: marker.report })
      // The launching call is a step of whoever launched it (the chat, or a subagent above);
      // what a subagent made goes to its own transcript.
      return parent
    },
    transcriptOf,
    /** Subagent `id`'s turn ended: what it was writing is written. */
    settle(id: string) { books.get(id)?.settle() },
    /** What subagent `id`'s own session said (the daemon passes it on under the subagent's id):
     *  into its transcript; false when no subagent of the chat's has that id. */
    own(id: string, update: KnownSessionUpdate): boolean {
      if (!read()[id]) return false
      if (update.sessionUpdate === 'session_message') native(update)
      else tell(transcriptOf(id), update)
      return true
    },
    native,
  }
}

export type Subagents = ReturnType<typeof createSubagents>

/** A subagent's state: its own, when the daemon says it (it may run on after the chat's turn),
 *  else its launching call's (`tool`), which has stopped with the chat's turn (`running` false)
 *  unless it runs in the background. */
export function phaseOf(sub: Sub | undefined, tool: Tool | undefined, running: boolean): string {
  // Its own word, when the daemon says it: a subagent outlives the turn that started it.
  if (sub?.state) return sub.state
  const own = tool?.status === 'completed' ? 'done' : tool?.status === 'failed' ? 'failed'
    : ['cancelled', 'denied'].includes(String(tool?.status)) ? 'stopped' : 'running'
  if (own === 'running' && !running && !sub?.background) return 'stopped'
  return own
}

/** What a subagent was asked, on one line: the task sent to it, else its launching call's words. */
export function taskOf(sub: Sub | undefined, tool: Tool | undefined): string {
  const input = (tool?.rawInput || {}) as Readonly<Record<string, unknown>>
  const said = sub?.task || input.description || input.prompt || input.task || ''
  // One line of words: Markdown's code marks are not drawn on a line this small.
  return String(said).trim().split('\n')[0]!.replace(/`+/g, '')
}

/** How many tool steps a subagent made so far. */
export const stepsOf = (sub: Sub | undefined): number =>
  (sub?.entries || []).filter((entry) => entry.kind === 'tool').length

/** The chain from the chat to `id`: each subagent above it, outermost first, then itself. */
export function trailOf(subs: Subs, id: string): Sub[] {
  const trail: Sub[] = []
  for (let at: string | null = id, guard = 0; at && subs[at] && guard < 16; at = subs[at]!.parent, guard++) {
    trail.unshift(subs[at]!)
  }
  return trail
}
