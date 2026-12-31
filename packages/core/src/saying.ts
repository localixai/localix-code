/**
 * What localixd says aloud for a page (`voice/say`): its sound handed on as it comes, one text at a time, a new one in place of
 * the one before. The page that asked is told its end, unless it let it go itself.
 */
import type { ViewId, VoiceIntent } from '@localix-code/contracts'

import type { Answers } from './answers.ts'
import type { Tx } from './tx.ts'
import { call, log, post } from './tx.ts'
import type { VoiceTag } from './voice-types.ts'
import { obj, str } from './wire.ts'

/** The most localixd says at once. */
const LONGEST = 2000

/** Nothing is said any more. One localixd has not named yet is ended by the next, or as its name comes. */
function drop(tx: Tx): void {
  const voice = tx.state.saying?.voice ?? null
  tx.state = { ...tx.state, saying: null }
  if (voice !== null) call(tx, '_ai.localix/voice/cancel', { voice }, { kind: 'voiceCancel' })
}

export function hush(tx: Tx, id: string): void {
  if (tx.state.saying?.id === id) drop(tx)
}

/** A page that is gone hears nothing. */
export function hushPage(tx: Tx, page: ViewId): void {
  if (tx.state.saying?.page === page) drop(tx)
}

/** It is over: its page knows; `failed`, some of it was not said. */
function over(tx: Tx, failed = false): void {
  const { saying } = tx.state
  if (saying === null) return
  tx.state = { ...tx.state, saying: null }
  post(tx, saying.page, { type: 'voice', id: saying.id, said: { at: 'spoken', failed } })
}

/** The connection is gone, and what was said on it: the person is told of that as of the computer's going. */
export const hushAll = (tx: Tx): void => over(tx)

export function say(
  tx: Tx,
  page: ViewId,
  { id, text, speaker, language }: Extract<VoiceIntent, { type: 'voice.say' }>,
): void {
  // localixd ends the one before by itself.
  over(tx)
  tx.state = { ...tx.state, saying: { page, id, voice: null } }
  const words = text.slice(0, LONGEST)
  if (words.trim() === '' || !tx.state.conn.greeted) return over(tx)
  call(tx, '_ai.localix/voice/say', { text: words, speaker, language }, { kind: 'voiceSay', id })
}

export const SAY_ANSWERS: Pick<Answers, Extract<VoiceTag['kind'], 'voiceSay'>> = {
  voiceSay: {
    ok: (tx, { id }, result) => {
      const voice = str(obj(result), 'voice')
      const { saying } = tx.state
      if (saying?.id === id) tx.state = { ...tx.state, saying: { ...saying, voice } }
      // Let go before it had a name, with no other in its place.
      else if (saying === null && voice !== null)
        call(tx, '_ai.localix/voice/cancel', { voice }, { kind: 'voiceCancel' })
    },
    fail: (tx, { id }, error) => {
      log(tx, 'warn', `a text was not said: ${error.message}`)
      if (tx.state.saying?.id === id) over(tx, true)
    },
  },
}

/** Whether a notification is of what is being said. */
const isIts = (tx: Tx, params: unknown): boolean => {
  const voice = tx.state.saying?.voice ?? null
  return voice !== null && voice === str(obj(params), 'voice')
}

export function onSpoke(tx: Tx, params: unknown): void {
  const { saying } = tx.state
  const data = str(obj(params), 'data')
  if (saying === null || data === null || !isIts(tx, params)) return
  post(tx, saying.page, { type: 'voice', id: saying.id, said: { at: 'spoke', data } })
}

export function onSpoken(tx: Tx, params: unknown): void {
  if (isIts(tx, params)) over(tx, str(obj(params), 'why') !== null)
}
