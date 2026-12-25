/**
 * A chat resumed apart for a prompt on its way (`handover.ts`): its newest turns come in the answer as
 * one page (`ai.localix/page`), folded on their own into items, not into any view, rendered as
 * text into every part waiting for it, and each prompt whose last part that was goes
 * (`outgoing.ts`). A refused resume puts in the parts why the chat could not be read; when the
 * connection ends, the chat is asked for again with the prompt on the next.
 *
 * Once read, the chat is closed again (`session/close`) only when this core opened it for the
 * read alone: no view shows or opened it meanwhile, and it is idle (its page ends with no turn
 * running or waiting on a question, and nothing in its queue is about to begin one). Closing an idle
 * chat nobody here watches cancels no turn (S22).
 */
import type { SessionId } from '@localix-code/contracts'

import type { CallError } from './link.ts'
import { describe } from './errors.ts'
import { foldApart } from './fold.ts'
import { EMPTY_CHAT, unread } from './handover.ts'
import { freshView } from './open.ts'
import { onRead } from './outgoing.ts'
import { without } from './state.ts'
import { transcriptText } from './transcript-text.ts'
import type { Tx } from './tx.ts'
import { call, liveOf, log } from './tx.ts'
import type { Obj } from './wire.ts'
import { child, metaOf, obj, sessionOf, str } from './wire.ts'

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

/** Whether the chat's queue goes on by itself: its next turn begins with no word from anyone. */
function goesOn(result: unknown): boolean {
  const queue = metaOf('ResumeSessionResponse', obj(result), 'ai.localix/queue')
  return queue !== null && queue.held === undefined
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
  for (const hole of peek.holes) onRead(tx, hole, () => text)
  if (closable(tx, chat, busyAt(updates) || goesOn(result)))
    call(tx, 'session/close', { sessionId: chat }, { kind: 'unpeek', chat })
}

/** The chat could not be read: every part waiting for it says why, and its prompt goes. */
function failPeek(tx: Tx, chat: SessionId, reason: string): void {
  const peek = tx.state.peeks[chat]
  if (!peek) return
  log(tx, 'warn', `a chat handed to a prompt could not be read: ${reason}`)
  tx.state = { ...tx.state, peeks: without(tx.state.peeks, chat) }
  for (const hole of peek.holes) onRead(tx, hole, (label) => unread(label, reason))
}

export function onPeekFailed(tx: Tx, chat: SessionId, error: CallError): void {
  failPeek(tx, chat, describe(error))
}

/** Every chat being read is forgotten: the connection ended, and its prompt asks again. */
export function dropHandovers(tx: Tx): void {
  if (Object.keys(tx.state.peeks).length > 0) tx.state = { ...tx.state, peeks: {} }
}
