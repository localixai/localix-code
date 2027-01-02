/**
 * What a page asked localixd to bring for voice, a pack of languages or the voice for answers, until it is here: on its way from
 * the press on, and where it does not come, why. That is refused, goes with the connection before localixd has heard, or is
 * stopped in the middle, by another device or by a localixd that began anew. So a page that waits always hears how it ended.
 */
import type { VoiceIntent, VoiceMissing, VoiceStand, VoiceView } from '@localix-code/contracts'

import type { CallError } from './link.ts'
import { without } from './state.ts'
import type { Tx } from './tx.ts'
import { call, emit, log } from './tx.ts'
import type { Bring, Brings } from './voice-types.ts'

/** The voice for answers, which is no pack, among them. */
export const SPEECH = 'speech'

/** A right this device has not on that computer, or a person there who said no. */
const NOT_ALLOWED = -32_003

const failed = (why: VoiceMissing): Bring => ({ at: 'failed', why })

/** How one stands, by what localixd says of it and what was asked for here. */
function standOf(state: VoiceStand, size: number, asked: Bring | undefined): VoiceStand {
  // It is here or on its way, whatever was thought of it.
  if (asked === undefined || state.at === 'ready' || state.at === 'coming') return state
  if (asked.at === 'asked') return { at: 'coming', got: 0, size }
  return asked.at === 'heard' ? state : asked
}

/** What the pages are shown. */
function shows({ said, of }: Brings): VoiceView | null {
  if (said === null) return null
  const { packs, speech } = said
  return {
    ...said,
    packs: packs.map((pack) => ({ ...pack, state: standOf(pack.state, pack.size, of[pack.id]) })),
    speech: speech && { ...speech, state: standOf(speech.state, speech.size, of[SPEECH]) },
  }
}

function keeps(tx: Tx, change: Partial<Brings>): void {
  const brings = { ...tx.state.brings, ...change }
  tx.state = { ...tx.state, brings }
  emit(tx, { op: 'voice', voice: shows(brings) })
}

const stands = (tx: Tx, what: string, now: Bring): void =>
  keeps(tx, { of: { ...tx.state.brings.of, [what]: now } })

/** What becomes of one asked for, as localixd says how it stands: null, there is nothing more to tell of it. */
function next(asked: Bring, at: VoiceStand['at'] | undefined): Bring | null {
  if (at === undefined || at === 'ready') return null
  if (asked.at === 'heard' && at === 'absent') return failed('stopped')
  // It goes on after all: the connection went as it was asked for, and localixd had heard.
  return asked.at === 'failed' && at === 'coming' ? { at: 'heard' } : asked
}

/** What localixd says of voice; null, it cannot hear. */
export function told(tx: Tx, voice: VoiceView | null): void {
  const at = new Map((voice?.packs ?? []).map(({ id, state }) => [id, state.at] as const))
  if (voice?.speech) at.set(SPEECH, voice.speech.state.at)
  const of = Object.entries(tx.state.brings.of).flatMap(([what, asked]) => {
    const now = next(asked, at.get(what))
    return now === null ? [] : [[what, now] as const]
  })
  keeps(tx, { said: voice, of: Object.fromEntries(of) })
}

/** Asks for one: a pack, and which of its languages are spoken then, or the voice for answers. */
export function bring(tx: Tx, asked: Extract<VoiceIntent, { type: 'voice.add' }> | null): void {
  const what = asked?.pack ?? SPEECH
  if (!tx.state.conn.greeted) return stands(tx, what, failed('offline'))
  stands(tx, what, { at: 'asked' })
  if (asked === null)
    return call(tx, '_ai.localix/voice/speech', { on: true }, { kind: 'voiceBring', what })
  const [first, ...rest] = asked.languages
  if (first === undefined) return
  const languages: [string, ...string[]] = [first, ...rest]
  call(tx, '_ai.localix/voice/add', { pack: what, languages }, { kind: 'voiceBring', what })
}

/** localixd has heard of it, and says from now on how it stands. */
export const heard = (tx: Tx, what: string): void => stands(tx, what, { at: 'heard' })

/** A page of ours takes it away: that it is gone is no news. */
export const takenAway = (tx: Tx, what: string): void =>
  keeps(tx, { of: without(tx.state.brings.of, what) })

export function notBrought(tx: Tx, what: string, error: CallError): void {
  log(tx, 'warn', `voice: ${what} was refused: ${error.message} [${error.code}]`)
  stands(tx, what, failed(error.code === NOT_ALLOWED ? 'refused' : 'broken'))
}

/** The connection is gone, and with it what localixd may never have heard. What it had heard goes on there. */
export function bringsLost(tx: Tx): void {
  for (const [what, { at }] of Object.entries(tx.state.brings.of))
    if (at === 'asked') stands(tx, what, failed('offline'))
}
