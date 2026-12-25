/**
 * Prompts on their way to localixd. Every prompt goes to the chat's queue there
 * (`_ai.localix/queue/put`), which sends it at once when nothing is before it, so whether a turn
 * runs is localixd's to say and never guessed here. A prompt is kept until localixd has said it has
 * it: after a dropped connection it is put again under the same key, which adds nothing when it had
 * arrived. They go in the order they were written, one whose handed-over chat is still read
 * (`handover.ts`) holding those after it. One localixd does not take gives its words back to the
 * page it was written in; so does one of a chat that could not be opened, taken back first from a
 * localixd that may have it.
 */
import type { QueuePutParams } from '@localix-ai/localixd-sdk'
import type { PromptKey, PromptPart, SessionId, ViewId } from '@localix-code/contracts'

import { blocksOf } from './content.ts'
import { describe, failedPrompt, whyNotOpen } from './errors.ts'
import { askChat, filledNow } from './handover.ts'
import type { CallError } from './link.ts'
import { isOpen } from './opening.ts'
import { draftOf } from './queue-draft.ts'
import type { NotSent, Outgoing } from './queue-types.ts'
import { sentAhead, showQueue, tookPut } from './queue.ts'
import type { Tx } from './tx.ts'
import { call, liveOf, log, post, setLive, tell } from './tx.ts'
import { bool, obj, str } from './wire.ts'

/** A prompt to send, and how. */
export interface Going {
  readonly key: PromptKey
  readonly parts: readonly PromptPart[]
  readonly view: ViewId | null
  /** Before what waits, letting a queue that stands go on. */
  readonly resume: boolean
  /** A Stop was said just before it (`Outgoing.stop`). */
  readonly stop: boolean
  /** It will go at once, as far as this client was told: it is shown as sent already. */
  readonly ahead: boolean
}

/** The prompt's parts with each chat it hands over read, or asked for; how many are asked for. */
function filled(tx: Tx, session: SessionId, key: PromptKey, parts: readonly PromptPart[]) {
  const now = parts.map((part) => filledNow(tx, part))
  return {
    parts: parts.map((part, index) => now[index] ?? part),
    reads: now.filter((part) => part === null).length,
    ask: () =>
      parts.forEach((part, index) => now[index] ?? askChat(tx, { session, key, index }, part)),
  }
}

/**
 * Sends every prompt that is complete and not asked yet, up to the first that is not; each of
 * `stops` has the Stop said before it told again first.
 */
function flush(tx: Tx, session: SessionId, stops: ReadonlySet<PromptKey> = new Set()): void {
  if (!isOpen(tx, session)) return
  for (const each of liveOf(tx, session)?.outgoing ?? []) {
    if (each.reads > 0) return
    if (each.asked || each.back) continue
    const { key } = each
    if (stops.has(key)) tell(tx, 'session/cancel', { sessionId: session })
    const prompt = blocksOf(each.parts) as QueuePutParams['prompt']
    const goesOn = each.resume ? { resume: true } : {}
    const params = { sessionId: session, key, prompt, ...goesOn }
    call(tx, '_ai.localix/queue/put', params, { kind: 'put', session, key })
    change(tx, session, key, () => ({ asked: true, tried: true }))
  }
}

function change(
  tx: Tx,
  session: SessionId,
  key: PromptKey,
  made: (each: Outgoing) => Partial<Outgoing>,
): void {
  setLive(tx, session, (live) => ({
    outgoing: live.outgoing.map((each) => (each.key === key ? { ...each, ...made(each) } : each)),
  }))
}

/** Takes the prompt out of those on their way; null when it is none. */
function take(tx: Tx, session: SessionId, key: PromptKey): Outgoing | null {
  const found = liveOf(tx, session)?.outgoing.find((each) => each.key === key) ?? null
  setLive(tx, session, (live) => ({
    outgoing: live.outgoing.filter((each) => each !== found),
  }))
  return found
}

/** Sends a prompt, after those written before it. */
export function send(tx: Tx, session: SessionId, going: Going): void {
  const { key, parts, view, resume, stop, ahead } = going
  const read = filled(tx, session, key, parts)
  const fresh = { asked: false, tried: false, back: null }
  const each: Outgoing = { key, parts: read.parts, reads: read.reads, ...fresh, resume, stop, view }
  setLive(tx, session, (live) => ({ outgoing: [...live.outgoing, each] }))
  read.ask()
  if (ahead) sentAhead(tx, session, key)
  showQueue(tx, session)
  flush(tx, session)
}

/** A chat handed over in part `index` of the prompt `key` was read. */
export function onRead(
  tx: Tx,
  { session, key, index }: { session: SessionId; key: PromptKey; index: number },
  text: (label: string) => string,
): void {
  const each = liveOf(tx, session)?.outgoing.find((entry) => entry.key === key)
  const part = each?.parts[index]
  if (!each || !part || !('source' in part)) {
    return log(tx, 'debug', `a chat read for a prompt no longer on its way (${key})`)
  }
  const parts = each.parts.with(index, { ...part, text: text(part.label) })
  change(tx, session, key, () => ({ parts, reads: each.reads - 1 }))
  flush(tx, session)
  // A stop said while it was read is said after it: the last word counts.
  if (liveOf(tx, session)?.cancelled) tell(tx, 'session/cancel', { sessionId: session })
}

/**
 * The prompts whose Stop may never have come. What is said goes in order, so a prompt localixd has
 * (in its queue, or echoed) came after its Stop, and that one is not told again.
 */
function stopsLost(tx: Tx, session: SessionId): ReadonlySet<PromptKey> {
  const live = liveOf(tx, session)
  const has = (key: PromptKey) =>
    live?.heard.includes(key) || live?.queue.prompts.some((told) => told.key === key)
  const lost = live?.outgoing.filter(({ key, stop, back }) => stop && !back && !has(key)) ?? []
  return new Set(lost.map((each) => each.key))
}

/** The chat is open on a new connection: what localixd never said it had goes again. */
export function resend(tx: Tx, session: SessionId): void {
  for (const each of liveOf(tx, session)?.outgoing ?? []) {
    if (each.back) {
      takeBack(tx, session, each.key)
      continue
    }
    const read = filled(tx, session, each.key, each.parts)
    change(tx, session, each.key, () => ({ parts: read.parts, reads: read.reads, asked: false }))
    read.ask()
  }
  const stops = stopsLost(tx, session)
  flush(tx, session, stops)
  // A prompt still being read holds those after it, and no Stop.
  if (liveOf(tx, session)?.outgoing.some(({ key, asked }) => stops.has(key) && !asked))
    tell(tx, 'session/cancel', { sessionId: session })
}

/** localixd has the prompt, or had it before: `state` says where it stands. */
export function onPut(tx: Tx, session: SessionId, key: PromptKey, result: unknown): void {
  const each = take(tx, session, key)
  if (each) tookPut(tx, session, each, str(obj(result), 'state') ?? 'waiting')
}

/**
 * The prompt did not go: it is shown as sent no more, and its words go back into the field they were
 * written in, with why. One whose context cannot come back stays in the chat, with Retry.
 */
function returned(tx: Tx, session: SessionId, each: Outgoing, not: NotSent): void {
  const back = draftOf(each.parts)
  log(tx, 'warn', `The message was not sent: ${not.why} [${not.code}]`)
  if (!back || each.view === null) {
    setLive(tx, session, (live) => ({ sent: live.sent.filter((sent) => sent !== each.key) }))
    showQueue(tx, session)
    return failedPrompt(tx, session, not, each.parts)
  }
  showQueue(tx, session)
  const said = `The message was not sent: ${not.why}`
  post(tx, each.view, { type: 'insert', parts: back, into: session, back: { said } })
}

/** localixd did not take the prompt. */
export function onPutFailed(tx: Tx, session: SessionId, key: PromptKey, error: CallError): void {
  const each = take(tx, session, key)
  const why = str(obj(error.data), 'reason') ?? describe(error)
  if (each) returned(tx, session, each, { why, code: error.code })
}

/** Asks localixd for a prompt it may have; its answer says whether it went. */
function takeBack(tx: Tx, session: SessionId, key: PromptKey): void {
  const params = { sessionId: session, key }
  call(tx, '_ai.localix/queue/remove', params, { kind: 'back', session, key })
}

/** The chat was not opened: nothing would say here what became of a prompt sent to it. */
export function giveBack(tx: Tx, session: SessionId, error: CallError): void {
  const not = { why: whyNotOpen(error), code: error.code }
  for (const { key, tried } of liveOf(tx, session)?.outgoing ?? []) {
    if (tried) {
      change(tx, session, key, () => ({ back: not }))
      takeBack(tx, session, key)
      continue
    }
    const each = take(tx, session, key)
    if (each) returned(tx, session, each, not)
  }
}

/** localixd's word on a prompt taken back: it does not have it, or it went to the agent. */
export function onBack(tx: Tx, session: SessionId, key: PromptKey, result: unknown): void {
  const answer = obj(result)
  const state = str(answer, 'state')
  const went = bool(answer, 'removed') !== true && state !== null && state !== 'removed'
  if (went) return onPut(tx, session, key, result)
  const each = take(tx, session, key)
  if (each?.back) returned(tx, session, each, each.back)
}

/** localixd did not say: the words come back all the same, as they are in no queue shown here. */
export function onBackFailed(tx: Tx, session: SessionId, key: PromptKey, error: CallError): void {
  const each = take(tx, session, key)
  log(tx, 'warn', `a message was not taken back: ${describe(error)} [${error.code}]`)
  if (each?.back) returned(tx, session, each, each.back)
}
