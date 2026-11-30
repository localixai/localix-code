//! Subagents the agent runs in a session, in the two ways the daemon says them:
//! - as ACP's own: `subagent_update` makes one by its session id, with its title, its kind and its
//!   state; `session_message` carries what the chat's agent sent it (its task) and what it sent
//!   back (its report). The chat advertises `subagents` for these. Its own session's updates, which
//!   the daemon passes on under its id, are its steps (`own`).
//! - marked (`ai.localix/subagent` in an update's own `_meta`): the update that launches one
//!   (`launch`, with its `name`) makes it, keyed by its launching tool call's id; an update it made
//!   (`parent`) goes to its own transcript; `background` and `report` are kept.
//! Nothing here knows a harness. No I/O: the session gives `read` and `write` of its `subs`.
import { createTranscript, textOf } from './transcript'

export const MARK = 'ai.localix/subagent'

const markerOf = (update) => {
  const marker = update?._meta?.[MARK]
  return marker && typeof marker === 'object' && !Array.isArray(marker) ? marker : null
}

/** The subagent that made `update`, or null for the session's own. */
export function parentOf(update) {
  const parent = markerOf(update)?.parent
  return typeof parent === 'string' && parent ? parent : null
}

function reportOf(marker, update) {
  if (typeof marker.report === 'string') return marker.report
  if (marker.report !== true) return null
  const text = textOf(update.content).trim()
  return text || null
}

export function createSubagents(read, write) {
  const books = new Map()
  const put = (id, change) => {
    const all = read()
    write({ ...all, [id]: { ...all[id], ...change } })
  }
  /** The transcript of subagent `id`'s own updates, made the first time it says something. */
  function transcriptOf(id) {
    let book = books.get(id)
    if (!book) {
      book = createTranscript(() => read()[id]?.entries || [], (entries) => put(id, { entries }))
      books.set(id, book)
    }
    return book
  }
  return {
    clear() { books.clear() },
    /** Keeps what `update` marks (a launch, a report, the background) and answers where its
     *  content goes: the transcript of the subagent that made it, or null for the chat's own. */
    route(update) {
      const marker = markerOf(update)
      const parent = parentOf(update)
      if (!marker) return null
      const call = typeof update.toolCallId === 'string' ? update.toolCallId : null
      const known = call !== null && Object.hasOwn(read(), call)
      const launch = marker.launch && typeof marker.launch === 'object' ? marker.launch : null
      if (call !== null && (launch || known)) {
        const prior = read()[call]
        put(call, {
          id: call,
          name: (typeof launch?.name === 'string' && launch.name) || prior?.name || null,
          background: typeof marker.background === 'boolean' ? marker.background : prior?.background ?? false,
          parent: prior ? prior.parent ?? null : parent,
          started: prior?.started ?? Date.now(),
          entries: prior?.entries || [],
          report: prior?.report ?? null,
        })
      }
      const report = reportOf(marker, update)
      const target = call !== null && (launch || known) ? call : parent
      if (report !== null && target !== null && read()[target]) put(target, { report })
      // The launching call is a step of whoever launched it (the chat, or a subagent above);
      // what a subagent made goes to its own transcript.
      return parent
    },
    transcriptOf,
    /** Subagent `id`'s turn ended: what it was writing is written. */
    settle(id) { books.get(id)?.settle() },
    /** What subagent `id`'s own session said (the daemon passes it on under the subagent's id):
     *  into its transcript; false when no subagent of the chat's has that id. */
    own(id, update) {
      if (!read()[id]) return false
      const into = transcriptOf(id)
      switch (update?.sessionUpdate) {
        case 'agent_message_chunk': into.stream('say', update.content); break
        case 'agent_thought_chunk': into.stream('think', update.content); break
        case 'tool_call':
        case 'tool_call_update': into.tool(update); break
        case 'plan': into.plan(update.entries); break
        case 'session_message': this.native(update); break
      }
      return true
    },
    /** Keeps what an ACP subagent update says; null for any other update. `launched` names a
     *  subagent heard of for the first time, for the chat to show where it began. */
    native(update) {
      if (update?.sessionUpdate === 'subagent_update') {
        const id = typeof update.sessionId === 'string' ? update.sessionId : null
        if (!id) return { launched: null }
        const prior = read()[id]
        const state = update.state || {}
        put(id, {
          id,
          name: update.title || prior?.name || null,
          kind: update.description || prior?.kind || null,
          state: state.state === 'idle' ? IDLE[state.stopReason] || 'done' : state.state || prior?.state || 'running',
          // `state.background` lists the subagent's own background work (a terminal it left
          // running), not that the subagent itself runs on: its state says that. It is kept as
          // its `work`, a snapshot the next state replaces.
          background: false,
          work: Array.isArray(state.background) ? state.background : prior?.work || [],
          // Patch semantics: an update without `capabilities` keeps what an earlier one offered.
          stoppable: 'capabilities' in update ? Boolean(update.capabilities?.cancel) : prior?.stoppable ?? false,
          parent: prior?.parent ?? null,
          started: prior?.started ?? Date.now(),
          entries: prior?.entries || [],
          task: prior?.task ?? null,
          report: prior?.report ?? null,
        })
        // Its turn over, what it was saying is said: no line of its work goes on being written.
        if (state.state === 'idle') books.get(id)?.settle()
        return { launched: prior ? null : id }
      }
      if (update?.sessionUpdate === 'session_message') {
        const text = textOf(update.content).trim()
        const to = read()[update.recipientSessionId]
        const from = read()[update.senderSessionId]
        const sub = to || from
        if (!sub || !text) return { launched: null }
        // Heard in the chat's session and again in the subagent's own: kept once.
        const key = `${sub.id}:${update.messageId}`
        if (update.messageId && sub.entries.some((entry) => entry.id === key)) return { launched: null }
        put(sub.id, to
          ? { task: sub.task ?? text, entries: [...sub.entries, { id: `${sub.id}:${update.messageId}`, kind: 'you', text }] }
          : { report: text, entries: [...sub.entries, { id: `${sub.id}:${update.messageId}`, kind: 'say', text }] })
        return { launched: null }
      }
      return null
    },
  }
}

/** A subagent's turn ended for this reason: what it reads as. */
const IDLE = { end_turn: 'done', cancelled: 'stopped', refusal: 'failed', max_tokens: 'done', max_turn_requests: 'done' }

/** A subagent's state: its own, when the daemon says it (it may run on after the chat's turn),
 *  else its launching call's (`tool`), which has stopped with the chat's turn (`running` false)
 *  unless it runs in the background. */
export function phaseOf(sub, tool, running) {
  // Its own word, when the daemon says it: a subagent outlives the turn that started it.
  if (sub?.state) return sub.state
  const own = tool?.status === 'completed' ? 'done' : tool?.status === 'failed' ? 'failed'
    : ['cancelled', 'denied'].includes(tool?.status) ? 'stopped' : 'running'
  if (own === 'running' && !running && !sub?.background) return 'stopped'
  return own
}

/** What a subagent was asked, on one line: the task sent to it, else its launching call's words. */
export function taskOf(sub, tool) {
  const input = tool?.rawInput || {}
  const said = sub?.task || input.description || input.prompt || input.task || ''
  // One line of words: Markdown's code marks are not drawn on a line this small.
  return String(said).trim().split('\n')[0].replace(/`+/g, '')
}

/** How many tool steps a subagent made so far. */
export const stepsOf = (sub) => (sub?.entries || []).filter((entry) => entry.kind === 'tool').length

/** The chain from the chat to `id`: each subagent above it, outermost first, then itself. */
export function trailOf(subs, id) {
  const trail = []
  for (let at = id, guard = 0; at && subs[at] && guard < 16; at = subs[at].parent, guard++) trail.unshift(subs[at])
  return trail
}
