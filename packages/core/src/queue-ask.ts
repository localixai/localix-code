/**
 * What a person asks of a chat's queue: a prompt taken out or sent now, the queue let go on. What
 * comes of it is told as the queue's change. An ask is kept until localixd answers it: one pressed
 * while the connection is down, or as it dies, is asked again on the next, where a prompt that went
 * meanwhile is left as it is, and nothing that made the queue stand meanwhile is let go of
 * (`stands`). The last word counts: a word to go on is taken back by a stop after it, and lets go of
 * a stop before it.
 */
import type { PromptKey, SessionId } from '@localix-code/contracts'

import { isOpen, reopen } from './opening.ts'
import type { QueueAsk } from './queue-types.ts'
import type { Tx } from './tx.ts'
import { call, liveOf, setLive } from './tx.ts'

/** Whether an ask lets the queue go on. */
const GOES_ON: { readonly [W in QueueAsk['what']]: boolean } = {
  remove: false,
  now: true,
  resume: true,
}

function send(tx: Tx, session: SessionId, ask: QueueAsk, again: boolean): void {
  const tag = { kind: 'queue', session, ask } as const
  const said = again ? { stands: ask.stands } : {}
  if (ask.what === 'resume')
    return call(tx, '_ai.localix/queue/resume', { sessionId: session, ...said }, tag)
  const params = { sessionId: session, key: ask.key }
  if (ask.what === 'remove') return call(tx, '_ai.localix/queue/remove', params, tag)
  call(tx, '_ai.localix/queue/now', { ...params, ...said }, tag)
}

type Asked =
  | { readonly what: 'remove' | 'now'; readonly key: PromptKey }
  | { readonly what: 'resume' }

function askQueue(tx: Tx, session: SessionId, asked: Asked): void {
  const live = liveOf(tx, session)
  if (!live) return
  const ask = { ...asked, stands: live.queue.stands }
  setLive(tx, session, () => ({
    asks: [...live.asks, ask],
    cancelled: live.cancelled && !GOES_ON[ask.what],
  }))
  if (isOpen(tx, session)) send(tx, session, ask, false)
  else reopen(tx, session)
}

/** Takes a prompt out of the queue. */
export const onQueueRemove = (tx: Tx, session: SessionId, key: PromptKey): void =>
  askQueue(tx, session, { what: 'remove', key })

/** Sends a queued prompt now: the running turn is stopped for it. */
export const onQueueNow = (tx: Tx, session: SessionId, key: PromptKey): void =>
  askQueue(tx, session, { what: 'now', key })

/** Lets a queue that stands go on. */
export const onQueueResume = (tx: Tx, session: SessionId): void =>
  askQueue(tx, session, { what: 'resume' })

/** localixd answered it, whatever it said. */
export function answered(tx: Tx, session: SessionId, ask: QueueAsk): void {
  setLive(tx, session, (live) => ({ asks: live.asks.filter((each) => each !== ask) }))
}

/** The person stopped the chat: a word to go on said before it, and not answered, is let go. */
export function stopped(tx: Tx, session: SessionId): void {
  setLive(tx, session, (live) => ({ asks: live.asks.filter((each) => !GOES_ON[each.what]) }))
}

/** The chat is open on a new connection: what was not answered is asked again. */
export function askAgain(tx: Tx, session: SessionId): void {
  for (const ask of liveOf(tx, session)?.asks ?? []) send(tx, session, ask, true)
}
