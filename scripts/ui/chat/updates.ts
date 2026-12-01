//! Where each `session/update` goes. A session's state (`state_update`: the chat's own, or a
//! subagent's own session) is kept with its background work and may end a turn; a command's
//! terminal is kept by its id; the rest is for the open chat alone. An update under another
//! session's id is a subagent's own (its steps); an ACP subagent update or a message between
//! sessions is the subagents'; a marked update goes to the transcript of the subagent that made
//! it; what is left is the chat's: its transcript, its settings, its commands, its title, how full
//! its context is. No I/O.
import {
  isKnownSessionUpdate,
  isKnownStateUpdate,
  type AvailableCommand,
  type KnownStateUpdate,
  type SessionUpdate,
  type UsageUpdate,
} from '@localix-ai/localixd-sdk'
import { keepState } from './background'
import { optionsOf, type Option } from './protocol'
import type { Subagents } from './subagents'
import type { Terminals } from './terminals'
import { tell, type Transcript } from './transcript'
import type { createTurns } from './turns'

/** What the routing reads of the chat. */
interface Chat {
  readonly session: string | null
  readonly busy: boolean
  readonly states: Readonly<Record<string, unknown>>
}

/** What it changes in the chat. */
interface Change {
  states?: Record<string, unknown>
  options?: Option[]
  context?: UsageUpdate
  commands?: readonly AvailableCommand[]
  title?: string
}

interface Given {
  readonly read: () => Chat
  readonly patch: (change: Change) => void
  readonly transcript: Transcript
  readonly subagents: Subagents
  readonly terminals: Terminals
  readonly turns: ReturnType<typeof createTurns>
}

export function createUpdates({ read, patch, transcript, subagents, terminals, turns }: Given) {
  /** A session's state: kept, and a turn over (the chat's or a subagent's) leaves nothing being
   *  written. The chat's own turn it sent ends with it (`turns`); one the agent began on its own
   *  has no answer of ours to wait for, so its idle state settles the reply. */
  function stated(sessionId: string, state: KnownStateUpdate) {
    const chat = read()
    if (state.state === 'idle') {
      if (sessionId !== chat.session) subagents.settle(sessionId)
      else if (!chat.busy) transcript.settle()
    }
    turns.heard(sessionId, state)
    patch({ states: keepState(read().states, { sessionId, ...state }) })
  }
  /** One `session/update` of session `sessionId`. */
  return function update(sessionId: string, u: SessionUpdate) {
    // A kind or a state of the future, or of another agent, is let go.
    if (!isKnownSessionUpdate(u)) return
    if (u.sessionUpdate === 'state_update') return void (isKnownStateUpdate(u) && stated(sessionId, u))
    if (u.sessionUpdate === 'terminal_update' || u.sessionUpdate === 'terminal_output_chunk') return terminals.apply(u)
    const chat = read()
    if (!chat.session) return
    if (sessionId !== chat.session) return void subagents.own(sessionId, u)
    const said = subagents.native(u)
    if (said) return void (said.launched && transcript.began(said.launched))
    // What a subagent made goes to its own transcript (subagents.ts); the rest is the chat's.
    const owner = subagents.route(u)
    const into = owner ? subagents.transcriptOf(owner) : transcript
    if (tell(into, u)) return
    switch (u.sessionUpdate) {
      // The person's own message is in the transcript as they sent it; a chat opened again tells
      // it, as chunks or whole.
      case 'user_message_chunk': return void (chat.busy || owner || transcript.stream('you', u.content))
      case 'user_message':
        if (chat.busy || owner) return
        for (const block of u.content ?? []) transcript.stream('you', block)
        return
      case 'config_option_update': return patch({ options: optionsOf(u.configOptions) })
      case 'usage_update': return patch({ context: u })
      case 'available_commands_update': return patch({ commands: u.availableCommands })
      case 'session_info_update': return void (u.title && patch({ title: u.title }))
    }
  }
}
