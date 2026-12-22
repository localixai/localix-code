/**
 * A chat resumed apart for a held prompt (`handover.ts`): its newest turns come in the answer as
 * one page (`ai.localix/page`), folded on their own into items, not into any view, rendered as
 * text into every part waiting for it, and each prompt whose last part that was goes. A refused
 * resume, or the daemon ending, puts in the parts why the chat could not be read.
 *
 * Once read, the chat is closed again (`session/close`) only when this core opened it for the
 * read alone: no view shows or opened it meanwhile, and it is idle (its page ends with no turn
 * running or waiting on a question). Closing an idle chat nobody here watches cancels no turn
 * (S22).
 */
import type { SessionId } from '@localix-code/contracts'

import type { CallError } from './link.ts'
import { describe, failedPrompt } from './errors.ts'
import { foldApart } from './fold.ts'
import { EMPTY_CHAT, unread } from './handover.ts'
import { freshView } from './open.ts'
import { transmit } from './prompts.ts'
import type { Hole } from './state.ts'
import { without } from './state.ts'
import { transcriptText } from './transcript-text.ts'
import type { Tx } from './tx.ts'
import { call, liveOf, log, setLive } from './tx.ts'
import type { Obj } from './wire.ts'
import { child, metaOf, obj, sessionOf, str } from './wire.ts'

function fill(tx: Tx, hole: Hole, text: (label: string) => string): void {
  const held = liveOf(tx, hole.session)?.held
  const part = held?.parts[hole.index]
  if (!held || held.key !== hole.key || !part || !('source' in part)) {
    return log(tx, 'debug', `a chat read for a prompt no longer held (${hole.key})`)
  }
  const filled = { ...part, text: text(part.label) }
  const parts = held.parts.map((entry, index) => (index === hole.index ? filled : entry))
  if (held.waiting > 1) {
    return setLive(tx, hole.session, () => ({
      held: { ...held, parts, waiting: held.waiting - 1 },
    }))
  }
  setLive(tx, hole.session, () => ({ held: null }))
  transmit(tx, hole.session, hole.key, parts)
}

/** Whether this core may close the chat it read: it opened it for the read alone, and it is idle. */
function closable(tx: Tx, chat: SessionId, busy: boolean): boolean {
  const row = tx.state.view.sessions.find((entry) => entry.id === chat)
  const shown = Object.values(tx.state.routes).some(
    (route) => 'session' in route && route.session === chat,
  )
  const idle = !busy && (row?.turn ?? 'idle') === 'idle'
  return idle && !shown && !tx.state.view.open[chat] && !liveOf(tx, chat)
}

/** Whether the page's last turn state is a turn still under way. */
function busyAt(updates: readonly Obj[]): boolean {
  const states = updates.filter((update) => str(update, 'sessionUpdate') === 'state_update')
  const last = states.at(-1)
  return last !== undefined && str(last, 'state') !== 'idle'
}

/** The chat's page came: every part waiting for it is filled, and the chat closed when it may be. */
export function onPeekResult(tx: Tx, chat: SessionId, result: unknown): void {
  const peek = tx.state.peeks[chat]
  if (!peek) return
  tx.state = { ...tx.state, peeks: without(tx.state.peeks, chat) }
  const page = metaOf('ResumeSessionResponse', obj(result), 'ai.localix/page')
  // A subagent's own steps and state are not what the chat said, nor whether its turn runs.
  const updates = (page?.updates ?? []).flatMap((params): Obj[] => {
    const update = child(obj(params), 'update')
    return update && sessionOf(obj(params)) === chat ? [update] : []
  })
  const base = freshView(chat, { title: '', cwd: '', harness: null }, 'live')
  // A view that opened the chat meanwhile holds it already, and more of it.
  const items = tx.state.view.open[chat]?.items ?? foldApart(tx, base, updates)
  const text = transcriptText(items) || EMPTY_CHAT
  for (const hole of peek.holes) fill(tx, hole, () => text)
  if (closable(tx, chat, busyAt(updates)))
    call(tx, 'session/close', { sessionId: chat }, { kind: 'unpeek', chat })
}

/** The chat could not be read: every part waiting for it says why, and its prompt goes. */
function failPeek(tx: Tx, chat: SessionId, reason: string): void {
  const peek = tx.state.peeks[chat]
  if (!peek) return
  log(tx, 'warn', `a chat handed to a prompt could not be read: ${reason}`)
  tx.state = { ...tx.state, peeks: without(tx.state.peeks, chat) }
  for (const hole of peek.holes) fill(tx, hole, (label) => unread(label, reason))
}

export function onPeekFailed(tx: Tx, chat: SessionId, error: CallError): void {
  failPeek(tx, chat, describe(error))
}

/** Every chat still being read and held prompt aborted: the daemon ended before they went. */
export function dropHandovers(tx: Tx): void {
  if (Object.keys(tx.state.peeks).length > 0) tx.state = { ...tx.state, peeks: {} }
  const error: CallError = {
    code: -32603,
    message: 'localixd stopped before the message was sent.',
    data: null,
  }
  for (const session of Object.keys(tx.state.live) as SessionId[]) {
    const held = liveOf(tx, session)?.held
    if (!held) continue
    setLive(tx, session, () => ({ held: null, inFlight: false }))
    failedPrompt(tx, session, error, held.parts)
  }
}
