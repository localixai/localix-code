/**
 * A chat resumed apart for a held prompt (`handover.ts`): its replayed updates are kept, not
 * folded into any view, until `replay_complete`; then folded on their own into items, rendered as
 * text into every part waiting for it, and each prompt whose last part that was goes. A refused
 * resume, or the daemon ending, puts in the parts why the chat could not be read.
 *
 * Once read, the chat is closed again (`session/close`) only when this core opened it for the
 * read alone: no view shows or opened it meanwhile, and it is idle (no turn running, none
 * waiting on a question). Closing an idle chat nobody here watches cancels no turn (S22).
 */
import { isKnownSessionUpdate } from '@localix-ai/localixd-sdk'

import type { CallError } from './link.ts'
import { describe, failedPrompt } from './errors.ts'
import { foldApart } from './fold.ts'
import type { UpdateKind } from './fold-types.ts'
import { EMPTY_CHAT, unread } from './handover.ts'
import { freshView } from './open.ts'
import { transmit } from './prompts.ts'
import type { Hole, Peek } from './state.ts'
import { without } from './state.ts'
import { transcriptText } from './transcript-text.ts'
import type { Tx } from './tx.ts'
import { call, liveOf, log, setLive } from './tx.ts'
import type { Obj } from './wire.ts'
import { child, knownTag, obj, sessionOf, str } from './wire.ts'
import type { SessionId } from '@localix-code/contracts'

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

function setPeek(tx: Tx, chat: SessionId, peek: Peek | null): void {
  const peeks = peek ? { ...tx.state.peeks, [chat]: peek } : without(tx.state.peeks, chat)
  tx.state = { ...tx.state, peeks }
}

/** Whether this core may close the chat it read: it opened it for the read alone, and it is idle. */
function closable(tx: Tx, chat: SessionId, peek: Peek): boolean {
  const row = tx.state.view.sessions.find((entry) => entry.id === chat)
  const shown = Object.values(tx.state.routes).some(
    (route) => 'session' in route && route.session === chat,
  )
  const idle = !peek.busy && (row?.turn ?? 'idle') === 'idle'
  return idle && !shown && !tx.state.view.open[chat] && !liveOf(tx, chat)
}

/** Read and answered: forgotten, and closed when it may be. */
function settle(tx: Tx, chat: SessionId, peek: Peek): void {
  if (!peek.replayed || !peek.answered) return setPeek(tx, chat, peek)
  setPeek(tx, chat, null)
  if (closable(tx, chat, peek))
    call(tx, 'session/close', { sessionId: chat }, { kind: 'unpeek', chat })
}

function replayed(tx: Tx, chat: SessionId, peek: Peek): void {
  const base = freshView(chat, { title: '', cwd: '', harness: null }, 'live')
  const items = tx.state.view.open[chat]?.items ?? foldApart(tx, base, peek.updates)
  const text = transcriptText(items) || EMPTY_CHAT
  for (const hole of peek.holes) fill(tx, hole, () => text)
  settle(tx, chat, { ...peek, holes: [], updates: [], replayed: true })
}

/** What an update of a chat being read does to the read, by its kind; others are kept. */
const PEEK_UPDATES: {
  readonly [K in UpdateKind]?: (tx: Tx, chat: SessionId, peek: Peek, update: Obj) => void
} = {
  replay_complete: (tx, chat, peek) => replayed(tx, chat, peek),
  state_update: (tx, chat, peek, update) =>
    setPeek(tx, chat, { ...peek, busy: str(update, 'state') !== 'idle' }),
}

/** A `session/update` of a chat being read, or false when it is no such chat's. */
export function onPeekUpdate(tx: Tx, params: unknown): boolean {
  const body = obj(params)
  const chat = sessionOf(body)
  const peek = chat && !tx.state.view.open[chat] ? tx.state.peeks[chat] : undefined
  const update = child(body, 'update')
  if (!chat || !peek || !update) return false
  const kind = knownTag(update, isKnownSessionUpdate, (known) => known.sessionUpdate)
  const handle = kind ? PEEK_UPDATES[kind] : undefined
  if (handle) handle(tx, chat, peek, update)
  else if (!peek.replayed) setPeek(tx, chat, { ...peek, updates: [...peek.updates, update] })
  return true
}

export function onPeekResult(tx: Tx, chat: SessionId): void {
  const peek = tx.state.peeks[chat]
  if (!peek) return
  const answered = { ...peek, answered: true }
  // The replay comes before the answer; none came when a view opened the chat meanwhile and took
  // its updates, so the parts are filled from that view.
  if (peek.replayed) settle(tx, chat, answered)
  else replayed(tx, chat, answered)
}

/** The chat could not be read: every part waiting for it says why, and its prompt goes. */
function failPeek(tx: Tx, chat: SessionId, reason: string): void {
  const peek = tx.state.peeks[chat]
  if (!peek) return
  log(tx, 'warn', `a chat handed to a prompt could not be read: ${reason}`)
  setPeek(tx, chat, null)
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
