/**
 * An agent's questions through a drop of the connection (TERM-160). The daemon asks them again as
 * the chat is resumed, under new ids, so until then their cards stand where they were, and an
 * answer given meanwhile is held. A question asked again takes its card's place, or gets the answer
 * held for it at once: only the very same one, of the same call and with the same choices. One not
 * asked again soon after its chat is back was answered elsewhere or its work ended, so it goes, and
 * an answer to it with it.
 */
import type { Answer, Ask, AskId, SessionId } from '@localix-code/contracts'

import { RESPONSES } from './ask-answers.ts'
import type { AskRef, KeptAsk } from './state.ts'
import { without } from './state.ts'
import { ANSWERED, setTurn, turnOf } from './turn.ts'
import type { Tx } from './tx.ts'
import { log, meta, own, reply } from './tx.ts'
import { askId } from '@localix-code/contracts'

/** How long after a chat is back its questions may take to be asked again. */
export const ASKED_AGAIN_MS = 3_000

/** How long an answer may have been on its way when the drop is known: a line gone dead with no close
 *  is found within it (`due.ts`, `UNHEARD_MS`, and the longest doubt). */
const TOLD_MS = 30_000

/** What makes a question the same one, its id apart. */
function sameness(ref: Pick<AskRef, 'session' | 'subagent' | 'elicitation'>, ask: Ask): string {
  const { id: _id, ...said } = ask
  return JSON.stringify([ref.session, ref.subagent, ref.elicitation, said])
}

const setKept = (tx: Tx, kept: Readonly<Record<AskId, KeptAsk>>): void => {
  tx.state = { ...tx.state, kept }
}

/** The connection ended and mends by itself: each question of an open chat is kept. */
export function keepAsks(tx: Tx): void {
  // What a chat was given to ask again ran on the connection that ended.
  const kept: Record<AskId, KeptAsk> = Object.fromEntries(
    Object.entries(tx.state.kept).map(([id, one]) => [id, { ...one, until: null }]),
  )
  for (const [key, ref] of Object.entries(tx.state.asks)) {
    const id = own(askId, key)
    const ask = ref.session && tx.state.view.open[ref.session]?.asks.find((each) => each.id === id)
    if (ref.session && ask)
      kept[id] = { session: ref.session, same: sameness(ref, ask), answer: null, until: null }
  }
  // One answered as the line was dead already is asked again, and had its answer.
  for (const told of tx.state.told) if (tx.now - told.at < TOLD_MS) kept[told.id] = told.kept
  tx.state = { ...tx.state, told: [] }
  setKept(tx, kept)
}

/** The person answers question `id`: the answer is remembered a while, in case the line is dead. */
export function rememberAnswer(tx: Tx, id: AskId, answer: Answer): void {
  const ref = tx.state.asks[id]
  const ask = ref?.session && tx.state.view.open[ref.session]?.asks.find((each) => each.id === id)
  if (!tx.state.conn.far || !ref?.session || !ask) return
  const kept = { session: ref.session, same: sameness(ref, ask), answer, until: null }
  const lately = tx.state.told.filter((told) => tx.now - told.at < TOLD_MS)
  tx.state = { ...tx.state, told: [...lately, { id, at: tx.now, kept }] }
}

/** Takes a kept question out of its chat; the turn that waited on it alone runs again. */
function drop(tx: Tx, id: AskId, { session }: KeptAsk): void {
  setKept(tx, without(tx.state.kept, id))
  const view = tx.state.view.open[session]
  if (!view?.asks.some((ask) => ask.id === id)) return
  const asks = view.asks.filter((ask) => ask.id !== id)
  meta(tx, session, { asks })
  const turn = turnOf(tx, session)
  if (turn && asks.length === 0) setTurn(tx, session, { ...turn, state: ANSWERED[turn.state] })
}

/**
 * A question came: whether it was answered already, while the connection was down. The kept card of
 * the same question goes, as this one's takes its place.
 */
export function answeredBefore(tx: Tx, ref: AskRef, ask: Ask): boolean {
  const same = sameness(ref, ask)
  const found = Object.entries(tx.state.kept).find(([, kept]) => kept.same === same)
  // Another question under an id the last connection used: the old one's card is not this one's.
  const taken = tx.state.kept[ask.id]
  if (taken && taken.same !== same) drop(tx, ask.id, taken)
  if (!found) return false
  const [key, kept] = found
  drop(tx, own(askId, key), kept)
  if (kept.answer === null) return false
  const respond = RESPONSES[ref.kind][kept.answer.kind] as (answer: Answer) => unknown
  reply(tx, ref.ask, respond(kept.answer))
  return true
}

/** The person answered a kept question: its card goes, the answer waits. Whether it was one. */
export function holdAnswer(tx: Tx, id: AskId, answer: Answer): boolean {
  const kept = tx.state.kept[id]
  if (!kept || kept.answer !== null) return false
  drop(tx, id, kept)
  setKept(tx, { ...tx.state.kept, [id]: { ...kept, answer } })
  return true
}

/** The chat is back: what is asked again comes now. */
export function awaitAsked(tx: Tx, session: SessionId): void {
  const until = tx.now + ASKED_AGAIN_MS
  const kept = Object.entries(tx.state.kept).map(([id, one]) => [
    id,
    one.session === session ? { ...one, until } : one,
  ])
  if (kept.length > 0) setKept(tx, Object.fromEntries(kept))
}

/** Lets go of what its chat, back long enough, was not asked again. */
export function dropLate(tx: Tx): void {
  for (const { session, until } of Object.values(tx.state.kept))
    if (until !== null && tx.now >= until) dropKept(tx, session)
}

/** Lets go of what was not asked again: of every chat, or of `session` alone. */
export function dropKept(tx: Tx, session: SessionId | null = null): void {
  const others = tx.state.told.filter(({ kept }) => session !== null && kept.session !== session)
  if (others.length < tx.state.told.length) tx.state = { ...tx.state, told: others }
  for (const [key, kept] of Object.entries(tx.state.kept)) {
    if (session !== null && kept.session !== session) continue
    if (kept.answer !== null) log(tx, 'info', 'an answer had no question to go to any more')
    drop(tx, own(askId, key), kept)
  }
}
