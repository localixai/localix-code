/**
 * Prompts: shown at once as the person sent them (echo `sent`), sent with their key as the
 * idempotency key, confirmed when the daemon echoes the key back. While a turn runs a prompt
 * waits in the session's queue and is sent when the turn ends; the person may take one out, or
 * send one now (the turn is stopped for it). A stop holds the queue until the person resumes it
 * or writes again.
 * A cancel is the `session/cancel` notification and nothing else.
 */
import type { PromptRequest } from '@localix-ai/localixd-sdk'
import type {
  CoreIntent,
  PromptKey,
  PromptPart,
  SessionId,
  TurnState,
} from '@localix-code/contracts'
import { itemId } from '@localix-code/contracts'

import type { CallError } from './link.ts'
import { blocksOf } from './content.ts'
import { askChat, filledNow } from './handover.ts'
import { failedPrompt } from './errors.ts'
import type { Tx } from './tx.ts'
import { call, liveOf, log, meta, own, put, setLive, tell } from './tx.ts'
import { obj, str } from './wire.ts'

/** Turn states during which a new prompt waits. */
const BUSY: { readonly [K in TurnState]: boolean } = { idle: false, running: true, waiting: true }

/** The prompt goes to the daemon, its parts complete. */
export function transmit(
  tx: Tx,
  session: SessionId,
  key: PromptKey,
  parts: readonly PromptPart[],
): void {
  const [first, ...rest] = blocksOf(parts)
  if (!first) return log(tx, 'warn', 'an empty prompt was not sent')
  const params: PromptRequest = {
    sessionId: session,
    prompt: [first, ...rest],
    idempotencyKey: key,
  }
  call(tx, 'session/prompt', params, { kind: 'prompt', session, key })
}

/**
 * The prompt shown at once and the turn taken; a chat it hands over (a `session` part) is read
 * first: from this core when that chat is open, else from the daemon, the prompt held meanwhile.
 */
function send(tx: Tx, session: SessionId, key: PromptKey, parts: readonly PromptPart[]): void {
  if (parts.length === 0) return log(tx, 'warn', 'an empty prompt was not sent')
  const now = parts.map((part) => filledNow(tx, part))
  put(tx, session, {
    kind: 'user',
    id: own(itemId, key),
    parts,
    at: tx.now,
    echo: 'sent',
    subagent: null,
  })
  setLive(tx, session, (live) => ({ inFlight: true, sent: [...live.sent, key] }))
  parts.forEach((part, index) => now[index] ?? askChat(tx, { session, key, index }, part))
  const waiting = now.filter((part) => part === null).length
  const held = parts.map((part, index) => now[index] ?? part)
  if (waiting > 0) return setLive(tx, session, () => ({ held: { key, parts: held, waiting } }))
  transmit(tx, session, key, held)
}

export function onPrompt(tx: Tx, intent: Extract<CoreIntent, { type: 'prompt' }>): void {
  const view = tx.state.view.open[intent.session]
  const live = liveOf(tx, intent.session)
  if (!view || !live) return log(tx, 'warn', `a prompt for ${intent.session}, which is not open`)
  if (live.inFlight || BUSY[view.turn.state]) {
    return meta(tx, intent.session, {
      queue: [...view.queue, { key: intent.key, parts: intent.parts }],
    })
  }
  // The person went on with the chat: a queue held by a stop waits behind this turn again.
  if (view.queueHeld) meta(tx, intent.session, { queueHeld: false })
  send(tx, intent.session, intent.key, intent.parts)
}

/** The first queued prompt sent, when the turn has ended and the person did not cancel it. */
export function sendNext(tx: Tx, session: SessionId): void {
  const view = tx.state.view.open[session]
  const [next, ...rest] = view?.queue ?? []
  if (!next) return
  meta(tx, session, { queue: rest, queueHeld: false })
  send(tx, session, next.key, next.parts)
}

/** Whether a prompt would wait now: one is in flight, or the turn runs or asks. */
function busyNow(tx: Tx, session: SessionId): boolean {
  const view = tx.state.view.open[session]
  return (liveOf(tx, session)?.inFlight ?? false) || (view ? BUSY[view.turn.state] : false)
}

/**
 * A queued prompt sent now: it goes first, and the running turn is stopped for it, a stop that
 * does not hold the queue. With no turn running it is sent at once.
 */
export function onQueueNow(tx: Tx, session: SessionId, key: PromptKey): void {
  const view = tx.state.view.open[session]
  const chosen = view?.queue.find((queued) => queued.key === key)
  if (!view || !chosen) return
  const rest = view.queue.filter((queued) => queued !== chosen)
  meta(tx, session, { queue: [chosen, ...rest], queueHeld: false })
  if (!busyNow(tx, session)) return sendNext(tx, session)
  setLive(tx, session, () => ({ rushing: true }))
  onCancel(tx, session)
}

/** The queue held by a stop goes on: its first prompt is sent when no turn runs. */
export function onQueueResume(tx: Tx, session: SessionId): void {
  if (!tx.state.view.open[session]) return
  meta(tx, session, { queueHeld: false })
  if (!busyNow(tx, session)) sendNext(tx, session)
}

export function onCancel(tx: Tx, session: SessionId): void {
  if (!tx.state.view.open[session]) return
  setLive(tx, session, () => ({ cancelled: true }))
  tell(tx, 'session/cancel', { sessionId: session })
}

export function onQueueRemove(tx: Tx, session: SessionId, key: PromptKey): void {
  const view = tx.state.view.open[session]
  if (!view) return
  const queue = view.queue.filter((queued) => queued.key !== key)
  meta(tx, session, { queue, queueHeld: view.queueHeld && queue.length > 0 })
}

/** The daemon took the prompt: its message id is mapped to the item shown, for the echo. */
export function onPromptResult(tx: Tx, session: SessionId, key: PromptKey, result: unknown): void {
  const messageId = str(obj(result), 'messageId')
  if (messageId === null) return
  const target = own(itemId, key)
  setLive(tx, session, (live) => ({ echoes: { ...live.echoes, [messageId]: target } }))
}

/** Retry: the message the chat's last notice holds, sent again under `key`; nothing while busy. */
export function onPromptRetry(tx: Tx, session: SessionId, key: PromptKey): void {
  const last = tx.state.view.open[session]?.items.at(-1)
  const parts = last && 'retry' in last ? last.retry : null
  if (!parts || busyNow(tx, session)) return
  onPrompt(tx, { type: 'prompt', session, key, parts })
}

/** The agent refused the prompt: a notice saying why, holding the message's parts for Retry. */
export function onPromptFailed(tx: Tx, session: SessionId, key: PromptKey, error: CallError): void {
  setLive(tx, session, (live) => ({
    inFlight: false,
    sent: live.sent.filter((entry) => entry !== key),
  }))
  const shown = own(itemId, key)
  const item = tx.state.view.open[session]?.items.find((one) => one.id === shown)
  const parts = item && 'parts' in item ? item.parts : null
  failedPrompt(tx, session, error, parts)
}
