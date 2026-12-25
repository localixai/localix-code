/**
 * What the person does to a chat with words: a prompt, a stop, a message sent again. A prompt goes
 * to the chat's queue in localixd (`outgoing.ts`), which sends it when its turn comes; one that will
 * go at once, as far as this client was told, is shown as sent already. Written after a stop, while
 * the queue stands or the turn still ends, it goes before what waits and lets the queue go on: the
 * person went on with the chat. It stops no turn for that: one that runs is another's. A cancel is the `session/cancel` notification and nothing else, and
 * the queue stands after it by localixd's word.
 */
import type { CoreIntent, PromptKey, SessionId, ViewId } from '@localix-code/contracts'

import { dropKept } from './kept-asks.ts'
import { reopen } from './opening.ts'
import { resend, send } from './outgoing.ts'
import { askAgain, stopped } from './queue-ask.ts'
import { busyNow, goesAtOnce, stopOver } from './queue.ts'
import type { Tx } from './tx.ts'
import { liveOf, log, setLive, tell } from './tx.ts'

export function onPrompt(
  tx: Tx,
  view: ViewId | null,
  {
    session,
    key,
    parts,
  }: Pick<Extract<CoreIntent, { type: 'prompt' }>, 'session' | 'key' | 'parts'>,
): void {
  const chat = tx.state.view.open[session]
  const live = liveOf(tx, session)
  if (!chat || !live) return log(tx, 'warn', `a prompt for ${session}, which is not open`)
  if (parts.length === 0) return log(tx, 'warn', 'an empty prompt was not sent')
  const busy = busyNow(tx, session)
  const resume = live.cancelled || chat.queueHeld !== null
  const ahead = goesAtOnce(tx, session, busy) || (resume && !busy)
  setLive(tx, session, () => ({ cancelled: false }))
  send(tx, session, { key, parts, view, resume, stop: live.cancelled, ahead })
  reopen(tx, session)
}

export function onCancel(tx: Tx, session: SessionId): void {
  if (!tx.state.view.open[session]) return
  // With no turn to stop (a subagent's question alone waits), what is written next waits its turn.
  const cancelled = busyNow(tx, session)
  // An answer held for a lost connection was to go on with what is stopped now.
  dropKept(tx, session)
  setLive(tx, session, () => ({ cancelled }))
  stopped(tx, session)
  tell(tx, 'session/cancel', { sessionId: session })
}

/**
 * The chat is open on a new connection: what the last one may have lost is said again, in its order.
 * A stop has no answer, so one said as the connection ended may never have come: it is told again
 * while the turn it was for goes on, before a prompt written after it (`resend`), else after all.
 * Only a page that follows what the chat held has that turn's end, had it come; with any other the
 * stop is let go, since the turn that runs may be a later one.
 */
export function sayAgain(tx: Tx, session: SessionId, follows: boolean): void {
  if (!follows) stopOver(tx, session)
  resend(tx, session)
  askAgain(tx, session)
  if (liveOf(tx, session)?.cancelled !== true) return
  if (busyNow(tx, session)) tell(tx, 'session/cancel', { sessionId: session })
  else stopOver(tx, session)
}

/** Retry: the message the chat's last notice holds, sent again under `key`; nothing while busy. */
export function onPromptRetry(tx: Tx, view: ViewId, session: SessionId, key: PromptKey): void {
  const last = tx.state.view.open[session]?.items.at(-1)
  const parts = last && 'retry' in last ? last.retry : null
  if (!parts || busyNow(tx, session)) return
  onPrompt(tx, view, { session, key, parts })
}
